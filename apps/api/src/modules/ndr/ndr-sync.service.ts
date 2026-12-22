import { Transaction } from "sequelize";
import { getSequelize } from "../../database/sequelize";
import {
  Brand,
  NdrEvent,
  OutboxEvent,
  Shipment,
  ShipmentTimeline,
  TmsCredential,
} from "../../database/models";
import { TmsClient } from "../../integrations/tms/tms.client";
import type { TmsNdrEvent } from "../../integrations/tms/tms.types";
import { ROUTING_KEYS } from "../../integrations/rabbitmq/topology";
import { decryptString, encryptString, hashSensitive } from "../../utils/crypto";
import { logger } from "../../utils/logger";

export interface SyncResult {
  credentialId: string;
  pagesFetched: number;
  eventsSeen: number;
  eventsCreated: number;
  eventsDeduplicated: number;
  finalCursorPage: number;
}

/**
 * Ensures a TmsCredential row exists for an API key (storing only SHA-256 hash + AES-256-GCM ciphertext).
 */
export async function upsertTmsCredential(params: {
  tenantName: string;
  apiKey: string;
  isDefault?: boolean;
}): Promise<TmsCredential> {
  const keyHash = hashSensitive(params.apiKey);
  const encryptedApiKey = encryptString(params.apiKey);

  const existing = await TmsCredential.findOne({ where: { key_hash: keyHash } });
  if (existing) {
    if (params.isDefault && !existing.is_default) {
      await existing.update({ is_default: true });
    }
    return existing;
  }

  return TmsCredential.create({
    tenant_name: params.tenantName,
    key_hash: keyHash,
    encrypted_api_key: encryptedApiKey,
    is_default: Boolean(params.isDefault),
    poll_cursor_page: 1,
    poll_status: "idle",
  });
}

function maskCustomerName(name: string | null | undefined): string | null {
  if (!name) return null;
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return null;
  const first = parts[0];
  return `${first[0] ?? ""}***`;
}

/**
 * Persists a single NDR event idempotently inside a PostgreSQL transaction,
 * along with its shipment, timeline entry, and transactional outbox event.
 */
export async function ingestNdrEvent(
  credentialId: string,
  raw: TmsNdrEvent,
  source: "poll" | "webhook" | "eval" | "sandbox"
): Promise<{ created: boolean; shipment: Shipment; ndrEvent: NdrEvent }> {
  const sequelize = getSequelize();

  return sequelize.transaction(async (transaction: Transaction) => {
    // 1. Resolve brand if seeded
    let brandId: string | null = null;
    if (raw.brand && raw.brand !== "Unknown") {
      const brand = await Brand.findOne({
        where: { name: raw.brand },
        transaction,
      });
      brandId = brand?.id ?? null;
    }

    // 2. Upsert shipment scoped to tenant credential (unique on tms_credential_id + awb)
    const phoneHash = raw.customer?.phone ? hashSensitive(raw.customer.phone) : null;
    const phoneEnc = raw.customer?.phone ? encryptString(raw.customer.phone) : null;
    const addressEnc = raw.address ? encryptString(JSON.stringify(raw.address)) : null;

    let shipment = await Shipment.findOne({
      where: { tms_credential_id: credentialId, awb: raw.awb },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!shipment) {
      shipment = await Shipment.create(
        {
          brand_id: brandId,
          tms_credential_id: credentialId,
          awb: raw.awb,
          status: raw.status === "closed" ? "closed" : "ndr_open",
          payment_mode: raw.payment_mode ?? "COD",
          cod_amount: raw.cod_amount ?? 0,
          customer_name_masked: maskCustomerName(raw.customer?.name),
          customer_phone_enc: phoneEnc,
          customer_phone_hash: phoneHash,
          preferred_language: raw.customer?.preferred_language ?? null,
          address_enc: addressEnc,
          city: raw.address?.city ?? null,
          pincode: raw.address?.pincode ?? null,
          items: raw.items ?? [],
          opted_out: false,
        },
        { transaction }
      );
    }

    // 3. Deduplicate NDR event on (tms_credential_id, tms_ndr_id)
    const existingNdr = await NdrEvent.findOne({
      where: { tms_credential_id: credentialId, tms_ndr_id: raw.ndr_id },
      transaction,
    });

    if (existingNdr) {
      return { created: false, shipment, ndrEvent: existingNdr };
    }

    const ndrEvent = await NdrEvent.create(
      {
        shipment_id: shipment.id,
        tms_credential_id: credentialId,
        tms_ndr_id: raw.ndr_id,
        reason_code: raw.reason_code,
        courier_remark: raw.courier_remark ?? null,
        attempt_no: raw.attempt_no ?? 1,
        attempted_at: new Date(raw.attempted_at),
        status: raw.status === "closed" ? "closed" : "open",
        source,
        raw_metadata: {
          brand: raw.brand,
          payment_mode: raw.payment_mode,
          cod_amount: raw.cod_amount,
          city: raw.address?.city ?? null,
          pincode: raw.address?.pincode ?? null,
          preferred_language: raw.customer?.preferred_language ?? null,
        },
      },
      { transaction }
    );

    // 4. Record timeline event (PII-free)
    await ShipmentTimeline.create(
      {
        shipment_id: shipment.id,
        event_type: "ndr.received",
        actor: "tms",
        summary: `NDR received (${raw.reason_code}, attempt ${raw.attempt_no ?? 1}) via ${source}`,
        metadata: {
          ndr_id: raw.ndr_id,
          reason_code: raw.reason_code,
          attempt_no: raw.attempt_no ?? 1,
          source,
        },
        occurred_at: new Date(raw.attempted_at),
      },
      { transaction }
    );

    // 5. Write transactional outbox event for RabbitMQ publishing (poll/webhook/sandbox)
    if (source !== "eval") {
      await OutboxEvent.create(
        {
          event_type: "ndr.created",
          aggregate_id: ndrEvent.id,
          routing_key: ROUTING_KEYS.NDR_CREATED,
          payload: {
            ndr_event_id: ndrEvent.id,
            shipment_id: shipment.id,
            tms_credential_id: credentialId,
            awb: raw.awb,
            reason_code: raw.reason_code,
            source,
          },
          status: "PENDING",
          retry_count: 0,
        },
        { transaction }
      );
    }

    return { created: true, shipment, ndrEvent };
  });
}

/**
 * Checkpointed, paginated NDR poller.
 * Saves poll_cursor_page after every committed page so worker restarts resume cleanly.
 */
export async function syncNdrEventsForCredential(
  credential: TmsCredential,
  options: {
    perPage?: number;
    maxPages?: number;
    resetCursor?: boolean;
    tmsClient?: TmsClient;
  } = {}
): Promise<SyncResult> {
  const perPage = options.perPage ?? 50;
  const maxPages = options.maxPages ?? 50;
  const client =
    options.tmsClient ??
    new TmsClient({
      apiKey: decryptString(credential.encrypted_api_key),
    });

  let page: number | null = options.resetCursor ? 1 : credential.poll_cursor_page || 1;
  let pagesFetched = 0;
  let eventsSeen = 0;
  let eventsCreated = 0;
  let eventsDeduplicated = 0;

  await credential.update({ poll_status: "running", last_poll_error: null });

  try {
    while (page !== null && pagesFetched < maxPages) {
      const response = await client.getNdrPage({
        status: "open",
        page,
        perPage,
        priority: "normal",
      });

      pagesFetched += 1;
      eventsSeen += response.data.length;

      for (const item of response.data) {
        const result = await ingestNdrEvent(credential.id, item, "poll");
        if (result.created) eventsCreated += 1;
        else eventsDeduplicated += 1;
      }

      const nextPage = response.next_page ?? null;
      await credential.update({
        poll_cursor_page: nextPage ?? 1,
        last_synced_at: nextPage === null ? new Date() : credential.last_synced_at,
      });

      logger.info("Synced NDR page", {
        credentialId: credential.id,
        page,
        count: response.data.length,
        created: eventsCreated,
        deduplicated: eventsDeduplicated,
        nextPage,
      });

      page = nextPage;
    }

    await credential.update({
      poll_status: "idle",
      last_synced_at: new Date(),
      last_poll_error: null,
    });

    return {
      credentialId: credential.id,
      pagesFetched,
      eventsSeen,
      eventsCreated,
      eventsDeduplicated,
      finalCursorPage: credential.poll_cursor_page,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await credential.update({
      poll_status: "error",
      last_poll_error: message,
    });
    throw err;
  }
}
