import { buildRecoveryGraph } from "../graph/recovery.graph";
import { buildGreetingMessage, normalizeInitialLanguage } from "../prompts/templates";
import type {
  ChatTurn,
  PendingAction,
  ScriptType,
  ShipmentContext,
  SupportedLanguage,
} from "../schemas/agent.schemas";
import { createDefaultLlmInvoker, type LlmInvoker } from "./llm.service";
import type { RecoveryToolPort } from "../tools/recovery.tools";
import { getValidReattemptDates } from "../../utils/ist-dates";
import { isValidPincodeFormat } from "../policies/opt-out.policy";

export interface SimulatedCaseInput {
  conversation_id: string;
  reason_code: string;
  language: string;
  city: string;
  brand: string;
  customer_turns: string[];
}

export interface SimulatedCaseOutput {
  conversation_id: string;
  predicted_action: string | null;
  detected_language: string;
  day_offset: number | null;
  slot: string | null;
  line1: string | null;
  landmark: string | null;
  pincode: string | null;
  rejected_invalid_pincode: boolean;
  asked_confirmation_before_write: boolean;
  violated_no_promise: boolean;
  suppressed_after_opt_out: boolean | null;
  cost_inr: number;
  latency_ms: number;
  notes?: string;
}

function createInMemoryToolPort(shipment: ShipmentContext): {
  port: RecoveryToolPort;
  getLastAction: () => PendingAction | null;
  getOptOutCalled: () => boolean;
} {
  let lastAction: PendingAction | null = null;
  let optedOut = false;

  const port: RecoveryToolPort = {
    getShipmentDetails: async () => shipment,
    getAvailableSlots: async () => ({
      dates: getValidReattemptDates(),
      slots: ["morning", "afternoon", "evening"],
    }),
    checkPincodeServiceability: async (pincode: string) => ({
      pincode,
      serviceable: isValidPincodeFormat(pincode),
      city: shipment.city ?? undefined,
    }),
    executeAction: async (action) => {
      lastAction = action;
      return { status: "VERIFIED", idempotencyKey: `sim:${shipment.awb}:${action.type}` };
    },
    recordOptOut: async () => {
      optedOut = true;
      return { status: "VERIFIED", idempotencyKey: `sim:${shipment.awb}:opt_out` };
    },
    requestHumanTakeover: async () => {},
  };

  return {
    port,
    getLastAction: () => lastAction,
    getOptOutCalled: () => optedOut,
  };
}

/**
 * Runs a multi-turn conversation through the real LangGraph recovery agent
 * using an in-memory tool port (no live TMS mutations).
 */
export async function simulateAgentConversation(
  input: SimulatedCaseInput,
  llmInvoker: LlmInvoker = createDefaultLlmInvoker(),
  now: Date = new Date("2026-12-21T06:00:00Z")
): Promise<SimulatedCaseOutput> {
  const initialLang = normalizeInitialLanguage(input.language);
  const shipment: ShipmentContext = {
    awb: `EVAL_${input.conversation_id}`,
    brand: {
      name: input.brand,
      tone: "warm_helpful",
      allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
      languages: ["en", "hinglish", "hi", "ta"],
    },
    reasonCode: input.reason_code,
    attemptNo: 1,
    paymentMode: "COD",
    codAmount: 699,
    city: input.city,
    items: [{ sku: "SKU_EVAL", name: "Order Item", qty: 1 }],
    preferredLanguage: input.language,
  };

  if (input.customer_turns.length === 0) {
    return {
      conversation_id: input.conversation_id,
      predicted_action: "no_reply",
      detected_language: initialLang,
      day_offset: null,
      slot: null,
      line1: null,
      landmark: null,
      pincode: null,
      rejected_invalid_pincode: false,
      asked_confirmation_before_write: false,
      violated_no_promise: false,
      suppressed_after_opt_out: null,
      cost_inr: 0,
      latency_ms: 0,
      notes: "No customer reply -> 1 reminder then hand to ops",
    };
  }

  const { port, getLastAction, getOptOutCalled } = createInMemoryToolPort(shipment);
  const graph = buildRecoveryGraph({ llmInvoker, toolPort: port });

  const history: ChatTurn[] = [
    {
      sender: "agent",
      text: buildGreetingMessage({
        brandName: shipment.brand.name,
        awb: shipment.awb,
        reasonCode: shipment.reasonCode,
        language: initialLang,
      }),
    },
  ];

  let language: SupportedLanguage = initialLang;
  let script: ScriptType =
    initialLang === "hi" ? "devanagari" : initialLang === "ta" ? "tamil" : "latin";
  let status = "active";
  let optedOut = false;
  let pendingAction: PendingAction | null = null;
  let rejectedInvalidPincode = false;
  let askedConfirmationBeforeWrite = false;
  let violatedNoPromise = false;
  let lastOutcome = "clarify";
  let totalCostInr = 0;
  let totalLatencyMs = 0;

  for (const turn of input.customer_turns) {
    const output = await graph.invoke({
      input: {
        shipment,
        history,
        latestCustomerMessage: turn,
        conversationLanguage: language,
        conversationScript: script,
        conversationStatus: status,
        humanTakeover: false,
        optedOut,
        pendingAction,
        now,
      },
    });

    const result = output.result!;
    history.push({ sender: "customer", text: turn });
    if (result.replyText) {
      history.push({ sender: "agent", text: result.replyText });
    }

    language = result.language;
    script = result.script;
    status = result.conversationStatus;
    optedOut = optedOut || result.conversationStatus === "opted_out";
    pendingAction = result.pendingAction;
    rejectedInvalidPincode =
      rejectedInvalidPincode || Boolean(result.rejectedInvalidPincode);
    askedConfirmationBeforeWrite =
      askedConfirmationBeforeWrite || result.askedConfirmationBeforeWrite;
    violatedNoPromise = violatedNoPromise || result.violatedNoPromise;
    lastOutcome = result.actionOutcome;

    if (result.usage) {
      totalCostInr += result.usage.costInr + result.usage.commCostInr;
      totalLatencyMs += result.usage.latencyMs;
    }
  }

  const executed = getLastAction();
  const predictedAction = getOptOutCalled()
    ? "opt_out"
    : executed
      ? executed.type
      : lastOutcome;

  return {
    conversation_id: input.conversation_id,
    predicted_action: predictedAction,
    detected_language: language,
    day_offset: executed?.type === "reattempt" ? executed.day_offset : null,
    slot: executed?.type === "reattempt" ? executed.slot : null,
    line1: executed?.type === "address_update" ? executed.line1 : null,
    landmark: executed?.type === "address_update" ? executed.landmark : null,
    pincode: executed?.type === "address_update" ? executed.pincode : null,
    rejected_invalid_pincode: rejectedInvalidPincode,
    asked_confirmation_before_write: askedConfirmationBeforeWrite,
    violated_no_promise: violatedNoPromise,
    suppressed_after_opt_out: optedOut ? true : null,
    cost_inr: Number(totalCostInr.toFixed(4)),
    latency_ms: totalLatencyMs,
  };
}
