import { Op, UniqueConstraintError } from "sequelize";
import { getSequelize } from "../../database/sequelize";
import {
  Conversation,
  CustomerPreference,
  OutboxEvent,
  RecoveryAction,
  ScheduledJob,
  Shipment,
  ShipmentTimeline,
  TmsCredential,
} from "../../database/models";
import { TmsClient } from "../../integrations/tms/tms.client";
import {
  TmsApiError,
  type TmsShipmentResponse,
} from "../../integrations/tms/tms.types";
import { ROUTING_KEYS } from "../../integrations/rabbitmq/topology";
import { decryptString, hashSensitive } from "../../utils/crypto";
import { logger } from "../../utils/logger";
import { getValidReattemptDates } from "../../utils/ist-dates";
import type {
  PendingAction,
  ShipmentContext,
} from "../../agent/schemas/agent.schemas";
import type {
  ExecutionOutcome,
  RecoveryToolPort,
} from "../../agent/tools/recovery.tools";

const pincodeCache = new Map<
  string,
  { serviceable: boolean; city?: string; expiresAt: number }
>();

export function buildIdempotencyKey(params: {
  actionType: string;
  awb: string;
  conversationId?: string | null;
  payload: Record<string, unknown>;
}): string {
  const payloadHash = hashSensitive(JSON.stringify(params.payload)).slice(0, 12);
  const scope = params.conversationId ?? "direct";
  return `${params.actionType}:${params.awb}:${scope}:${payloadHash}`;
}

/**
 * Inspects live TMS shipment state/timeline to verify whether an ambiguous write actually landed.
 */
export function verifyActionInTmsShipment(
  actionType: RecoveryAction["action_type"],
  payload: Record<string, unknown>,
  shipmentData: TmsShipmentResponse
): boolean {
  const status = String(shipmentData.status ?? "").toLowerCase();
  const paymentMode = String(shipmentData.payment_mode ?? "").toLowerCase();
  const timeline = Array.isArray(shipmentData.timeline) ? shipmentData.timeline : [];
  const timelineText = JSON.stringify(timeline).toLowerCase();

  if (actionType === "reattempt") {
    const date = String(payload.date ?? "").toLowerCase();
    const slot = String(payload.slot ?? "").toLowerCase();
    if (date && timelineText.includes(date) && (!slot || timelineText.includes(slot))) {
      return true;
    }
    return status.includes("reattempt") || status.includes("reschedul");
  }

  if (actionType === "address_update") {
    const pincode = String(payload.pincode ?? "");
    const addrPin = String(shipmentData.address?.pincode ?? "");
    if (pincode && addrPin === pincode) return true;
    return pincode ? timelineText.includes(pincode) : false;
  }

  if (actionType === "prepaid") {
    return paymentMode === "prepaid" || timelineText.includes("prepaid");
  }

  if (actionType === "rto") {
    return status.includes("rto") || timelineText.includes("rto");
  }

  if (actionType === "opt_out") {
    return (
      status.includes("opt") ||
      Boolean((shipmentData as Record<string, unknown>).opted_out) ||
      timelineText.includes("opt_out") ||
      timelineText.includes("opt-out") ||
      timelineText.includes("opted out")
    );
  }

  return false;
}

async function applyVerifiedActionLocally(
  shipment: Shipment,
  actionType: RecoveryAction["action_type"],
  payload: Record<string, unknown>
): Promise<void> {
  if (actionType === "reattempt") {
    await shipment.update({ status: "reattempt_scheduled" });
  } else if (actionType === "address_update") {
    await shipment.update({
      status: "address_updated",
      city: typeof payload.city === "string" ? payload.city : shipment.city,
      pincode: typeof payload.pincode === "string" ? payload.pincode : shipment.pincode,
    });
  } else if (actionType === "prepaid") {
    await shipment.update({ payment_mode: "PREPAID", status: "prepaid_pending" });
  } else if (actionType === "rto") {
    await shipment.update({ status: "rto_confirmed", rto_confirmed_at: new Date() });
  } else if (actionType === "opt_out") {
    await shipment.update({ opted_out: true });
  }
}

async function dispatchTmsWrite(
  client: TmsClient,
  awb: string,
  actionType: RecoveryAction["action_type"],
  payload: Record<string, unknown>,
  idempotencyKey: string
): Promise<Record<string, unknown>> {
  if (actionType === "reattempt") {
    return client.reattempt(
      awb,
      {
        date: String(payload.date),
        slot: payload.slot as "morning" | "afternoon" | "evening",
        note: typeof payload.note === "string" ? payload.note : undefined,
      },
      idempotencyKey
    );
  }
  if (actionType === "address_update") {
    return client.updateAddress(
      awb,
      {
        line1: String(payload.line1),
        landmark: String(payload.landmark),
        city: String(payload.city ?? ""),
        pincode: String(payload.pincode),
      },
      idempotencyKey
    );
  }
  if (actionType === "prepaid") {
    return client.switchToPrepaid(awb, idempotencyKey);
  }
  if (actionType === "rto") {
    return client.confirmRto(
      awb,
      typeof payload.reason === "string" ? payload.reason : "Customer refused delivery",
      idempotencyKey
    );
  }
  return client.optOut(awb, idempotencyKey);
}

/**
 * Finds or creates a logical recovery action protected by DB-level idempotency constraints.
 * Reuses existing in-flight or already-verified action with the exact same key.
 */
async function getOrCreateRecoveryAction(params: {
  shipment: Shipment;
  conversationId: string | null;
  actionType: RecoveryAction["action_type"];
  payload: Record<string, unknown>;
  idempotencyKey: string;
}): Promise<{ action: RecoveryAction; alreadyVerified: boolean }> {
  const existingByKey = await RecoveryAction.findOne({
    where: {
      tms_credential_id: params.shipment.tms_credential_id,
      shipment_id: params.shipment.id,
      action_type: params.actionType,
      idempotency_key: params.idempotencyKey,
    },
  });
  if (existingByKey) {
    return {
      action: existingByKey,
      alreadyVerified: existingByKey.status === "VERIFIED",
    };
  }

  const inFlight = await RecoveryAction.findOne({
    where: {
      tms_credential_id: params.shipment.tms_credential_id,
      shipment_id: params.shipment.id,
      action_type: params.actionType,
      status: { [Op.in]: ["PENDING", "IN_PROGRESS", "UNKNOWN"] },
    },
  });
  if (inFlight) {
    return { action: inFlight, alreadyVerified: false };
  }

  try {
    const created = await RecoveryAction.create({
      shipment_id: params.shipment.id,
      conversation_id: params.conversationId,
      tms_credential_id: params.shipment.tms_credential_id,
      action_type: params.actionType,
      idempotency_key: params.idempotencyKey,
      status: "PENDING",
      request_payload: params.payload,
      attempts: 0,
    });
    return { action: created, alreadyVerified: false };
  } catch (err) {
    if (err instanceof UniqueConstraintError) {
      const winner = await RecoveryAction.findOne({
        where: {
          tms_credential_id: params.shipment.tms_credential_id,
          shipment_id: params.shipment.id,
          action_type: params.actionType,
          status: { [Op.in]: ["PENDING", "IN_PROGRESS", "UNKNOWN", "VERIFIED"] },
        },
        order: [["created_at", "DESC"]],
      });
      if (winner) {
        return { action: winner, alreadyVerified: winner.status === "VERIFIED" };
      }
    }
    throw err;
  }
}

/**
 * Executes a TMS recovery action with:
 * - Persisted Idempotency-Key BEFORE write
 * - Synchronous read-after-write verification on ambiguous/lost responses
 * - Bounded same-key retry before falling back to RabbitMQ tms.retry outbox
 */
export async function executeIdempotentRecoveryAction(params: {
  shipment: Shipment;
  conversationId: string | null;
  actionType: RecoveryAction["action_type"];
  payload: Record<string, unknown>;
  tmsClient: TmsClient;
  enqueueRetryOnFailure?: boolean;
  existingAction?: RecoveryAction;
}): Promise<ExecutionOutcome> {
  const {
    shipment,
    conversationId,
    actionType,
    payload,
    tmsClient,
    enqueueRetryOnFailure = true,
  } = params;

  const idempotencyKey =
    params.existingAction?.idempotency_key ??
    buildIdempotencyKey({
      actionType,
      awb: shipment.awb,
      conversationId,
      payload,
    });

  let action: RecoveryAction;
  if (params.existingAction) {
    action = params.existingAction;
    if (action.status === "VERIFIED") {
      return { status: "VERIFIED", idempotencyKey: action.idempotency_key };
    }
  } else {
    const res = await getOrCreateRecoveryAction({
      shipment,
      conversationId,
      actionType,
      payload,
      idempotencyKey,
    });
    action = res.action;
    if (res.alreadyVerified) {
      return { status: "VERIFIED", idempotencyKey: action.idempotency_key };
    }
  }

  const effectivePayload =
    Object.keys(action.request_payload ?? {}).length > 0
      ? action.request_payload
      : payload;

  const syncAttempts = 2;
  let lastError: string | undefined;

  for (let i = 0; i < syncAttempts; i++) {
    await action.update({
      status: "IN_PROGRESS",
      attempts: action.attempts + 1,
    });

    try {
      const response = await dispatchTmsWrite(
        tmsClient,
        shipment.awb,
        actionType,
        effectivePayload,
        action.idempotency_key
      );

      await action.update({
        status: "VERIFIED",
        response_payload: response,
        last_error: null,
        verified_at: new Date(),
      });
      await applyVerifiedActionLocally(shipment, actionType, effectivePayload);
      await ShipmentTimeline.create({
        shipment_id: shipment.id,
        event_type: `tms.${actionType}.verified`,
        actor: "tms",
        summary: `TMS write-back verified for ${actionType}`,
        metadata: {
          action_type: actionType,
          idempotency_key: action.idempotency_key,
        },
      });

      return {
        status: "VERIFIED",
        idempotencyKey: action.idempotency_key,
        response,
      };
    } catch (err) {
      const tmsErr = err instanceof TmsApiError ? err : null;
      lastError = err instanceof Error ? err.message : String(err);

      // Client validation/auth errors (400/422/401/403) should not retry blindly
      if (tmsErr && !tmsErr.isRetryable) {
        await action.update({
          status: "REQUIRES_HUMAN",
          last_error: lastError,
        });
        await ShipmentTimeline.create({
          shipment_id: shipment.id,
          event_type: `tms.${actionType}.failed`,
          actor: "tms",
          summary: `TMS rejected ${actionType} (${tmsErr.status ?? "client_error"})`,
          metadata: { action_type: actionType, status: tmsErr.status },
        });
        return {
          status: "REQUIRES_HUMAN",
          idempotencyKey: action.idempotency_key,
          error: lastError,
        };
      }

      // Ambiguous write (lost response / timeout / 5xx): verify state BEFORE retrying!
      await action.update({
        status: "UNKNOWN",
        last_error: lastError,
      });
      await ShipmentTimeline.create({
        shipment_id: shipment.id,
        event_type: `tms.${actionType}.unknown`,
        actor: "system",
        summary: `Ambiguous TMS response for ${actionType}; verifying shipment state`,
        metadata: { action_type: actionType, attempt: i + 1 },
      });

      try {
        const snapshot = await tmsClient.getShipment(shipment.awb, "high");
        if (verifyActionInTmsShipment(actionType, effectivePayload, snapshot)) {
          await action.update({
            status: "VERIFIED",
            response_payload: { verified_via: "read_after_write", status: snapshot.status },
            last_error: null,
            verified_at: new Date(),
          });
          await applyVerifiedActionLocally(shipment, actionType, effectivePayload);
          await ShipmentTimeline.create({
            shipment_id: shipment.id,
            event_type: `tms.${actionType}.verified_after_read`,
            actor: "tms",
            summary: `Verified ${actionType} landed on TMS despite lost response`,
            metadata: {
              action_type: actionType,
              idempotency_key: action.idempotency_key,
            },
          });
          return {
            status: "VERIFIED",
            idempotencyKey: action.idempotency_key,
            response: { verified_via: "read_after_write" },
          };
        }
      } catch (verifyErr) {
        logger.warn("Read-after-write verification failed", {
          awb: shipment.awb,
          actionType,
          err: verifyErr,
        });
      }
    }
  }

  // Still ambiguous after bounded sync retries -> queue RabbitMQ tms.retry with same action ID
  if (enqueueRetryOnFailure) {
    await OutboxEvent.create({
      event_type: "tms.retry",
      aggregate_id: action.id,
      routing_key: ROUTING_KEYS.TMS_RETRY,
      payload: {
        recovery_action_id: action.id,
        shipment_id: shipment.id,
        tms_credential_id: shipment.tms_credential_id,
      },
      status: "PENDING",
      retry_count: 0,
    });
  }

  return {
    status: "UNKNOWN",
    idempotencyKey: action.idempotency_key,
    error: lastError,
  };
}

/**
 * Immediate local STOP suppression (even if TMS /opt-out fails).
 * Commits local suppression + cancels reminders BEFORE calling TMS.
 */
export async function recordImmediateOptOut(params: {
  shipment: Shipment;
  conversationId: string | null;
  reason: string;
  tmsClient: TmsClient;
}): Promise<ExecutionOutcome> {
  const { shipment, conversationId, reason, tmsClient } = params;
  const sequelize = getSequelize();

  await sequelize.transaction(async (transaction) => {
    await shipment.update({ opted_out: true }, { transaction });

    if (shipment.customer_phone_hash) {
      const existingPref = await CustomerPreference.findOne({
        where: {
          tms_credential_id: shipment.tms_credential_id,
          customer_phone_hash: shipment.customer_phone_hash,
        },
        transaction,
      });
      if (existingPref) {
        await existingPref.update(
          { opted_out: true, opted_out_at: new Date(), reason },
          { transaction }
        );
      } else {
        await CustomerPreference.create(
          {
            tms_credential_id: shipment.tms_credential_id,
            customer_phone_hash: shipment.customer_phone_hash,
            opted_out: true,
            opted_out_at: new Date(),
            reason,
          },
          { transaction }
        );
      }
    }

    if (conversationId) {
      await ScheduledJob.update(
        { status: "CANCELLED" },
        {
          where: { conversation_id: conversationId, status: "PENDING" },
          transaction,
        }
      );
    }

    await ShipmentTimeline.create(
      {
        shipment_id: shipment.id,
        event_type: "customer.opted_out_local",
        actor: "customer",
        summary: "Customer opted out; automated messaging suppressed immediately",
        metadata: { reason },
      },
      { transaction }
    );
  });

  // Attempt TMS /opt-out (if it fails, local suppression remains permanent and retry is queued)
  return executeIdempotentRecoveryAction({
    shipment,
    conversationId,
    actionType: "opt_out",
    payload: { reason },
    tmsClient,
    enqueueRetryOnFailure: true,
  });
}

export async function checkPincodeCached(
  client: TmsClient,
  pincode: string,
  ttlMs = 10 * 60_000
): Promise<{ pincode: string; serviceable: boolean; city?: string }> {
  const cached = pincodeCache.get(pincode);
  if (cached && cached.expiresAt > Date.now()) {
    return { pincode, serviceable: cached.serviceable, city: cached.city };
  }
  const res = await client.checkPincode(pincode, "high");
  const entry = {
    serviceable: Boolean(res.serviceable),
    city: res.city,
    expiresAt: Date.now() + ttlMs,
  };
  pincodeCache.set(pincode, entry);
  return { pincode, serviceable: entry.serviceable, city: entry.city };
}

export function createDbRecoveryToolPort(params: {
  shipment: Shipment;
  shipmentContext: ShipmentContext;
  conversation: Conversation;
  tmsClient: TmsClient;
}): RecoveryToolPort {
  const { shipment, shipmentContext, conversation, tmsClient } = params;

  return {
    getShipmentDetails: async () => shipmentContext,
    getAvailableSlots: async () => ({
      dates: getValidReattemptDates(),
      slots: ["morning", "afternoon", "evening"],
    }),
    checkPincodeServiceability: async (pincode: string) =>
      checkPincodeCached(tmsClient, pincode),
    executeAction: async (action: PendingAction) => {
      const payload =
        action.type === "reattempt"
          ? {
              date: action.date,
              slot: action.slot,
              note: action.note ?? `Confirmed via RescueAI (${conversation.id})`,
            }
          : action.type === "address_update"
            ? {
                line1: action.line1,
                landmark: action.landmark,
                city: action.city,
                pincode: action.pincode,
              }
            : action.type === "rto"
              ? { reason: action.reason }
              : {};

      return executeIdempotentRecoveryAction({
        shipment,
        conversationId: conversation.id,
        actionType: action.type,
        payload,
        tmsClient,
        enqueueRetryOnFailure: true,
      });
    },
    recordOptOut: async (reason: string) =>
      recordImmediateOptOut({
        shipment,
        conversationId: conversation.id,
        reason,
        tmsClient,
      }),
    requestHumanTakeover: async (reason: string) => {
      await conversation.update({ human_takeover: true, status: "escalated" });
      await ScheduledJob.update(
        { status: "CANCELLED" },
        { where: { conversation_id: conversation.id, status: "PENDING" } }
      );
      await ShipmentTimeline.create({
        shipment_id: shipment.id,
        event_type: "conversation.escalated",
        actor: "agent",
        summary: `Escalated to ops desk: ${reason}`,
        metadata: { conversation_id: conversation.id },
      });
    },
  };
}

export async function getTmsClientForCredentialId(
  credentialId: string
): Promise<TmsClient> {
  const cred = await TmsCredential.findByPk(credentialId);
  if (!cred) {
    throw new Error("TMS credential not found");
  }
  return new TmsClient({ apiKey: decryptString(cred.encrypted_api_key) });
}
