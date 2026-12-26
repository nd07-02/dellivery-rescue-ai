import crypto from "crypto";
import { Op } from "sequelize";
import { getEnv } from "../../config/env";
import { getSequelize } from "../../database/sequelize";
import {
  Brand,
  Conversation,
  CustomerPreference,
  Message,
  NdrEvent,
  OutboxEvent,
  ScheduledJob,
  Shipment,
  ShipmentTimeline,
} from "../../database/models";
import { ROUTING_KEYS } from "../../integrations/rabbitmq/topology";
import { TmsClient } from "../../integrations/tms/tms.client";
import { buildRecoveryGraph } from "../../agent/graph/recovery.graph";
import {
  buildGreetingMessage,
  buildReminderMessage,
  normalizeInitialLanguage,
} from "../../agent/prompts/templates";
import type {
  BrandPolicy,
  ChatTurn,
  PendingAction,
  ScriptType,
  ShipmentContext,
  SupportedLanguage,
} from "../../agent/schemas/agent.schemas";
import {
  createDefaultLlmInvoker,
  type LlmInvoker,
} from "../../agent/services/llm.service";
import {
  createDbRecoveryToolPort,
  getTmsClientForCredentialId,
} from "../recovery/recovery.service";
import { decryptString, encryptString } from "../../utils/crypto";
import { logger } from "../../utils/logger";

const LOCK_TTL_MS = 60_000;
const LOCK_WAIT_ATTEMPTS = 10;
const LOCK_RETRY_DELAY_MS = 150;

let defaultLlmInvoker: LlmInvoker | null = null;
function getDefaultLlmInvoker(): LlmInvoker {
  if (!defaultLlmInvoker) {
    defaultLlmInvoker = createDefaultLlmInvoker();
  }
  return defaultLlmInvoker;
}

function defaultScriptForLang(lang: SupportedLanguage): ScriptType {
  if (lang === "hi") return "devanagari";
  if (lang === "ta") return "tamil";
  return "latin";
}

function buildBrandPolicy(brand: Brand | null): BrandPolicy {
  if (!brand) {
    return {
      name: "Dellivery Partner",
      tone: "warm_helpful",
      allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
      languages: ["en", "hinglish", "hi", "ta"],
    };
  }
  return {
    name: brand.name,
    tone: brand.tone,
    allowedActions: Array.isArray(brand.allowed_actions)
      ? brand.allowed_actions
      : ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    languages: Array.isArray(brand.languages)
      ? brand.languages
      : ["en", "hinglish", "hi", "ta"],
  };
}

export async function isCustomerOptedOut(shipment: Shipment): Promise<boolean> {
  if (shipment.opted_out) return true;
  if (!shipment.customer_phone_hash) return false;
  const pref = await CustomerPreference.findOne({
    where: {
      tms_credential_id: shipment.tms_credential_id,
      customer_phone_hash: shipment.customer_phone_hash,
      opted_out: true,
    },
  });
  return Boolean(pref);
}

/**
 * Starts a recovery conversation idempotently for an NDR event.
 * Respects cross-AWB opt-out suppression immediately.
 */
export async function startConversationForNdr(params: {
  shipment: Shipment;
  ndrEvent: NdrEvent | null;
  channel: "web_chat" | "eval";
}): Promise<{ conversation: Conversation; initialMessages: Array<{ text: string }> }> {
  const { shipment, ndrEvent, channel } = params;
  const env = getEnv();

  // Reuse active/existing conversation for the same NDR event (idempotent)
  if (ndrEvent && channel === "web_chat") {
    const existing = await Conversation.findOne({
      where: {
        tms_credential_id: shipment.tms_credential_id,
        ndr_event_id: ndrEvent.id,
        channel,
      },
      order: [["created_at", "DESC"]],
    });
    if (existing) {
      const msgs = await Message.findAll({
        where: { conversation_id: existing.id, sender: "agent" },
        order: [["created_at", "ASC"]],
        limit: 1,
      });
      return {
        conversation: existing,
        initialMessages: msgs.map((m) => ({ text: m.display_text })),
      };
    }
  }

  const brand = shipment.brand_id ? await Brand.findByPk(shipment.brand_id) : null;
  const policy = buildBrandPolicy(brand);
  const language = normalizeInitialLanguage(shipment.preferred_language);
  const script = defaultScriptForLang(language);
  const optedOut = await isCustomerOptedOut(shipment);

  if (optedOut) {
    const conversation = await Conversation.create({
      shipment_id: shipment.id,
      ndr_event_id: ndrEvent?.id ?? null,
      tms_credential_id: shipment.tms_credential_id,
      channel,
      status: "opted_out",
      language,
      script,
      human_takeover: false,
    });
    await ShipmentTimeline.create({
      shipment_id: shipment.id,
      event_type: "conversation.suppressed_opt_out",
      actor: "system",
      summary: "Skipped outbound message because customer previously opted out",
      metadata: { conversation_id: conversation.id },
    });
    return { conversation, initialMessages: [] };
  }

  const greetingText = buildGreetingMessage({
    brandName: policy.name,
    awb: shipment.awb,
    reasonCode: ndrEvent?.reason_code ?? "CUSTOMER_NOT_REACHABLE",
    language,
  });

  const now = new Date();
  const conversation = await Conversation.create({
    shipment_id: shipment.id,
    ndr_event_id: ndrEvent?.id ?? null,
    tms_credential_id: shipment.tms_credential_id,
    channel,
    status: "active",
    language,
    script,
    human_takeover: false,
    first_outbound_at: now,
  });

  await Message.create({
    conversation_id: conversation.id,
    sender: "agent",
    content_enc: encryptString(greetingText),
    display_text: greetingText,
    comm_cost_inr: Number(process.env.COMM_COST_PER_MSG_INR ?? 0.35),
  });

  await ShipmentTimeline.create({
    shipment_id: shipment.id,
    event_type: "conversation.started",
    actor: "agent",
    summary: `Started ${channel} recovery conversation in ${language}`,
    metadata: {
      conversation_id: conversation.id,
      channel,
      language,
      reason_code: ndrEvent?.reason_code ?? null,
    },
  });

  // Schedule exactly one reminder job for live web_chat conversations
  if (channel === "web_chat") {
    const delaySec = brand?.reminder_delay_seconds ?? env.REMINDER_DELAY_SECONDS;
    const runAt = new Date(now.getTime() + delaySec * 1000);
    await ScheduledJob.findOrCreate({
      where: { dedupe_key: `reminder:${conversation.id}` },
      defaults: {
        conversation_id: conversation.id,
        job_type: "send_reminder",
        dedupe_key: `reminder:${conversation.id}`,
        payload: { conversation_id: conversation.id },
        run_at: runAt,
        status: "PENDING",
        attempts: 0,
      },
    });
  }

  return {
    conversation,
    initialMessages: [{ text: greetingText }],
  };
}

async function acquireConversationLock(conversationId: string): Promise<string> {
  const lockToken = crypto.randomUUID();
  for (let attempt = 0; attempt < LOCK_WAIT_ATTEMPTS; attempt++) {
    const now = new Date();
    const lockUntil = new Date(now.getTime() + LOCK_TTL_MS);

    const [updated] = await Conversation.update(
      { locked_by: lockToken, locked_until: lockUntil },
      {
        where: {
          id: conversationId,
          [Op.or]: [
            { locked_until: null },
            { locked_until: { [Op.lt]: now } },
          ],
        },
      }
    );

    if (updated === 1) {
      return lockToken;
    }

    await new Promise((r) => setTimeout(r, LOCK_RETRY_DELAY_MS));
  }
  throw new Error(`Conversation ${conversationId} is busy processing another message`);
}

async function releaseConversationLock(
  conversationId: string,
  lockToken: string
): Promise<void> {
  await Conversation.update(
    { locked_by: null, locked_until: null },
    { where: { id: conversationId, locked_by: lockToken } }
  );
}

/**
 * Processes one incoming customer message with:
 * - Per-conversation concurrency lock
 * - Decrypted history only in memory (never logged)
 * - LLM-first LangGraph agent + deterministic validation + idempotent TMS write-back
 */
export async function processCustomerMessage(params: {
  conversationId: string;
  text: string;
  tmsClient?: TmsClient;
  llmInvoker?: LlmInvoker;
}): Promise<{ conversation: Conversation; messages: Array<{ text: string }>; outcome: string }> {
  const lockToken = await acquireConversationLock(params.conversationId);

  try {
    const conversation = await Conversation.findByPk(params.conversationId);
    if (!conversation) {
      throw new Error("Conversation not found");
    }

    const shipment = await Shipment.findByPk(conversation.shipment_id);
    if (!shipment) {
      throw new Error("Shipment not found for conversation");
    }

    const ndrEvent = conversation.ndr_event_id
      ? await NdrEvent.findByPk(conversation.ndr_event_id)
      : null;
    const brand = shipment.brand_id ? await Brand.findByPk(shipment.brand_id) : null;
    const tmsClient =
      params.tmsClient ?? (await getTmsClientForCredentialId(conversation.tms_credential_id));
    const llmInvoker = params.llmInvoker ?? getDefaultLlmInvoker();

    // Load history prior to this turn
    const dbMessages = await Message.findAll({
      where: { conversation_id: conversation.id },
      order: [["created_at", "ASC"]],
      limit: 20,
    });
    const history: ChatTurn[] = dbMessages.map((m) => ({
      sender: m.sender,
      text: decryptString(m.content_enc),
    }));

    // Persist incoming customer message (encrypted at rest; display_text avoids raw logs)
    await Message.create({
      conversation_id: conversation.id,
      sender: "customer",
      content_enc: encryptString(params.text),
      display_text: params.text,
    });

    // Customer replied -> cancel any pending no-reply reminder
    await ScheduledJob.update(
      { status: "CANCELLED" },
      { where: { conversation_id: conversation.id, status: "PENDING" } }
    );

    const optedOut = await isCustomerOptedOut(shipment);
    const shipmentContext: ShipmentContext = {
      awb: shipment.awb,
      brand: buildBrandPolicy(brand),
      reasonCode: ndrEvent?.reason_code ?? "CUSTOMER_NOT_REACHABLE",
      courierRemark: ndrEvent?.courier_remark ?? null,
      attemptNo: ndrEvent?.attempt_no ?? 1,
      paymentMode: shipment.payment_mode,
      codAmount: Number(shipment.cod_amount ?? 0),
      city: shipment.city,
      items: Array.isArray(shipment.items) ? shipment.items : [],
      preferredLanguage: shipment.preferred_language,
    };

    const toolPort = createDbRecoveryToolPort({
      shipment,
      shipmentContext,
      conversation,
      tmsClient,
    });

    const graph = buildRecoveryGraph({ llmInvoker, toolPort });
    const env = getEnv();

    const out = await graph.invoke({
      input: {
        shipment: shipmentContext,
        history,
        latestCustomerMessage: params.text,
        conversationLanguage: normalizeInitialLanguage(conversation.language),
        conversationScript: (conversation.script as ScriptType) || "latin",
        conversationStatus: conversation.status,
        humanTakeover: conversation.human_takeover,
        optedOut,
        pendingAction: (conversation.pending_action as PendingAction | null) ?? null,
        addressExtractionMode: env.ADDRESS_EXTRACTION_MODE,
      },
    });

    const result = out.result!;
    const resolvedAt = ["resolved", "opted_out", "closed_abuse"].includes(
      result.conversationStatus
    )
      ? conversation.resolved_at ?? new Date()
      : conversation.resolved_at;

    await conversation.update({
      language: result.language,
      script: result.script,
      status: result.conversationStatus,
      pending_action: result.pendingAction as unknown as Record<string, unknown> | null,
      resolved_at: resolvedAt,
    });

    const replies: Array<{ text: string }> = [];
    if (result.replyText) {
      await Message.create({
        conversation_id: conversation.id,
        sender: "agent",
        content_enc: encryptString(result.replyText),
        display_text: result.replyText,
        structured_output: result.decision
          ? {
              intent: result.decision.intent,
              language: result.decision.language,
              script: result.decision.script,
              confidence: result.decision.confidence,
              action_outcome: result.actionOutcome,
            }
          : { action_outcome: result.actionOutcome },
        provider: result.usage?.provider ?? null,
        model: result.usage?.model ?? null,
        input_tokens: result.usage?.inputTokens ?? null,
        output_tokens: result.usage?.outputTokens ?? null,
        cost_usd: result.usage?.costUsd ?? null,
        cost_inr: result.usage?.costInr ?? null,
        comm_cost_inr: result.usage?.commCostInr ?? null,
        latency_ms: result.usage?.latencyMs ?? null,
      });
      replies.push({ text: result.replyText });
    }

    await ShipmentTimeline.create({
      shipment_id: shipment.id,
      event_type: `agent.turn.${result.actionOutcome}`,
      actor: "agent",
      summary: `Processed customer turn -> ${result.actionOutcome} (${result.language})`,
      metadata: {
        conversation_id: conversation.id,
        language: result.language,
        outcome: result.actionOutcome,
        status: result.conversationStatus,
        cost_inr: result.usage?.costInr ?? 0,
      },
    });

    return {
      conversation,
      messages: replies,
      outcome: result.actionOutcome,
    };
  } finally {
    await releaseConversationLock(params.conversationId, lockToken);
  }
}

export async function setHumanTakeover(
  conversationId: string,
  enabled: boolean
): Promise<Conversation> {
  const conversation = await Conversation.findByPk(conversationId);
  if (!conversation) throw new Error("Conversation not found");

  await conversation.update({
    human_takeover: enabled,
    status: enabled ? "escalated" : conversation.status === "escalated" ? "active" : conversation.status,
  });

  if (enabled) {
    await ScheduledJob.update(
      { status: "CANCELLED" },
      { where: { conversation_id: conversation.id, status: "PENDING" } }
    );
  }

  await ShipmentTimeline.create({
    shipment_id: conversation.shipment_id,
    event_type: enabled ? "ops.takeover_enabled" : "ops.takeover_released",
    actor: "ops",
    summary: enabled
      ? "Human operator took over conversation; automated replies paused"
      : "Control returned to AI agent",
    metadata: { conversation_id: conversation.id },
  });

  return conversation;
}

export async function sendHumanOpsReply(
  conversationId: string,
  text: string
): Promise<Message> {
  const conversation = await Conversation.findByPk(conversationId);
  if (!conversation) throw new Error("Conversation not found");

  const msg = await Message.create({
    conversation_id: conversation.id,
    sender: "human_ops",
    content_enc: encryptString(text),
    display_text: text,
  });

  await ShipmentTimeline.create({
    shipment_id: conversation.shipment_id,
    event_type: "ops.message_sent",
    actor: "ops",
    summary: "Human operator sent a message",
    metadata: { conversation_id: conversation.id },
  });

  return msg;
}

/**
 * Atomic single-reminder sender. Enforces AT MOST 1 reminder per conversation,
 * skipping opted-out, closed, replied, or human-takeover conversations.
 */
export async function sendReminderIfEligible(
  conversationId: string
): Promise<{ sent: boolean; escalated?: boolean }> {
  const conversation = await Conversation.findByPk(conversationId);
  if (!conversation) return { sent: false };

  const shipment = await Shipment.findByPk(conversation.shipment_id);
  if (!shipment) return { sent: false };

  if (
    conversation.human_takeover ||
    conversation.status !== "active" ||
    (await isCustomerOptedOut(shipment))
  ) {
    await ScheduledJob.update(
      { status: "CANCELLED" },
      { where: { conversation_id: conversationId, status: "PENDING" } }
    );
    return { sent: false };
  }

  // If customer already replied, never send reminder
  const customerCount = await Message.count({
    where: { conversation_id: conversationId, sender: "customer" },
  });
  if (customerCount > 0) {
    return { sent: false };
  }

  // Atomic claim so restarts/duplicate RabbitMQ messages can NEVER send 2 reminders
  const [claimed] = await Conversation.update(
    { reminder_sent_at: new Date() },
    {
      where: {
        id: conversationId,
        reminder_sent_at: null,
        human_takeover: false,
        status: "active",
      },
    }
  );
  if (claimed !== 1) return { sent: false };

  const lang = normalizeInitialLanguage(conversation.language);
  const reminderText = buildReminderMessage(shipment.awb, lang);

  await Message.create({
    conversation_id: conversation.id,
    sender: "agent",
    content_enc: encryptString(reminderText),
    display_text: reminderText,
    comm_cost_inr: Number(process.env.COMM_COST_PER_MSG_INR ?? 0.35),
  });

  await ShipmentTimeline.create({
    shipment_id: shipment.id,
    event_type: "conversation.reminder_sent",
    actor: "agent",
    summary: "Sent single no-reply reminder; awaiting reply before ops handoff",
    metadata: { conversation_id: conversation.id, language: lang },
  });

  await ScheduledJob.update(
    { status: "COMPLETED" },
    { where: { dedupe_key: `reminder:${conversation.id}` } }
  );

  // Schedule final no-reply escalation to Fatima's ops desk
  const escalateDelay = getEnv().REMINDER_DELAY_SECONDS;
  await ScheduledJob.findOrCreate({
    where: { dedupe_key: `escalate_no_reply:${conversation.id}` },
    defaults: {
      conversation_id: conversation.id,
      job_type: "escalate_no_reply",
      dedupe_key: `escalate_no_reply:${conversation.id}`,
      payload: { conversation_id: conversation.id },
      run_at: new Date(Date.now() + escalateDelay * 1000),
      status: "PENDING",
      attempts: 0,
    },
  });

  return { sent: true };
}

export async function escalateNoReplyIfSilent(conversationId: string): Promise<boolean> {
  const conversation = await Conversation.findByPk(conversationId);
  if (!conversation || conversation.status !== "active" || conversation.human_takeover) {
    return false;
  }
  const customerCount = await Message.count({
    where: { conversation_id: conversationId, sender: "customer" },
  });
  if (customerCount > 0) return false;

  await conversation.update({
    status: "no_reply_escalated",
    human_takeover: true,
    resolved_at: new Date(),
  });
  await ShipmentTimeline.create({
    shipment_id: conversation.shipment_id,
    event_type: "conversation.no_reply_escalated",
    actor: "system",
    summary: "Customer did not reply after 1 reminder; escalated to ops desk",
    metadata: { conversation_id: conversation.id },
  });
  return true;
}

/**
 * Moves due scheduled_jobs rows into transactional outbox_events -> RabbitMQ conversation.reminders.
 */
export async function enqueueDueScheduledJobs(limit = 20): Promise<number> {
  const sequelize = getSequelize();
  return sequelize.transaction(async (transaction) => {
    const due = await ScheduledJob.findAll({
      where: {
        status: "PENDING",
        run_at: { [Op.lte]: new Date() },
      },
      order: [["run_at", "ASC"]],
      limit,
      transaction,
      lock: transaction.LOCK.UPDATE,
      skipLocked: true,
    });

    for (const job of due) {
      await OutboxEvent.create(
        {
          event_type: job.job_type,
          aggregate_id: job.conversation_id ?? job.id,
          routing_key: ROUTING_KEYS.CONVERSATION_REMINDER,
          payload: {
            scheduled_job_id: job.id,
            job_type: job.job_type,
            ...(job.payload ?? {}),
          },
          status: "PENDING",
          retry_count: 0,
        },
        { transaction }
      );
      await job.update({ status: "ENQUEUED" }, { transaction });
    }
    return due.length;
  });
}

export async function listConversationsForDashboard(filters: {
  status?: string;
  language?: string;
  human_takeover?: string;
  limit?: number;
}) {
  const where: Record<string, unknown> = {};
  if (filters.status) where.status = filters.status;
  if (filters.language) where.language = filters.language;
  if (filters.human_takeover === "true") where.human_takeover = true;
  if (filters.human_takeover === "false") where.human_takeover = false;

  return Conversation.findAll({
    where,
    include: [
      {
        model: Shipment,
        as: "shipment",
        attributes: ["id", "awb", "status", "payment_mode", "cod_amount", "city", "pincode", "opted_out", "brand_id"],
        include: [{ model: Brand, as: "brand", attributes: ["id", "name", "slug"] }],
      },
      {
        model: NdrEvent,
        as: "ndrEvent",
        attributes: ["id", "reason_code", "attempt_no", "attempted_at", "status"],
      },
    ],
    order: [["updated_at", "DESC"]],
    limit: Math.min(200, Math.max(1, filters.limit ?? 100)),
  });
}

export async function getConversationDetails(conversationId: string) {
  const conversation = await Conversation.findByPk(conversationId, {
    include: [
      {
        model: Shipment,
        as: "shipment",
        attributes: { exclude: ["customer_phone_enc", "address_enc"] },
        include: [{ model: Brand, as: "brand", attributes: ["id", "name", "slug", "tone", "allowed_actions", "languages"] }],
      },
      { model: NdrEvent, as: "ndrEvent" },
      {
        model: Message,
        as: "messages",
        attributes: { exclude: ["content_enc"] },
      },
    ],
    order: [[{ model: Message, as: "messages" }, "created_at", "ASC"]],
  });
  if (!conversation) return null;

  const timelines = await ShipmentTimeline.findAll({
    where: { shipment_id: conversation.shipment_id },
    order: [["occurred_at", "ASC"]],
  });

  logger.debug("Loaded conversation detail", { conversationId });
  return { conversation, timelines };
}
