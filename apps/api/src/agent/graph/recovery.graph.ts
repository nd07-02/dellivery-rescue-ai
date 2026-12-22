import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { buildRecoverySystemPrompt } from "../prompts/system.prompt";
import {
  buildConfirmationPrompt,
  buildStaticTemplate,
  buildVerifiedOutcomeMessage,
} from "../prompts/templates";
import { isExplicitOptOutCommand, isValidPincodeFormat } from "../policies/opt-out.policy";
import type {
  AgentDecision,
  AgentTurnResult,
  ChatTurn,
  PendingAction,
  ScriptType,
  ShipmentContext,
  SupportedLanguage,
  UsageMetrics,
} from "../schemas/agent.schemas";
import type { LlmInvoker } from "../services/llm.service";
import { buildIstDateOptions, type RecoveryToolPort } from "../tools/recovery.tools";
import { formatIstDate } from "../../utils/ist-dates";

export interface RecoveryGraphInput {
  shipment: ShipmentContext;
  history: ChatTurn[];
  latestCustomerMessage: string;
  conversationLanguage: SupportedLanguage;
  conversationScript: ScriptType;
  conversationStatus: string;
  humanTakeover: boolean;
  optedOut: boolean;
  pendingAction: PendingAction | null;
  now?: Date;
  addressExtractionMode?: "private_llm" | "controlled_provider";
}

const RecoveryState = Annotation.Root({
  input: Annotation<RecoveryGraphInput>(),
  shortCircuit: Annotation<boolean>({ reducer: (_, v) => v, default: () => false }),
  decision: Annotation<AgentDecision | null>({ reducer: (_, v) => v, default: () => null }),
  usage: Annotation<UsageMetrics | null>({ reducer: (_, v) => v, default: () => null }),
  result: Annotation<AgentTurnResult | null>({ reducer: (_, v) => v, default: () => null }),
});

function defaultScriptForLang(lang: SupportedLanguage): ScriptType {
  if (lang === "hi") return "devanagari";
  if (lang === "ta") return "tamil";
  return "latin";
}

export interface RecoveryGraphDeps {
  llmInvoker: LlmInvoker;
  toolPort: RecoveryToolPort;
}

/**
 * Compact 3-node LLM-first LangGraph workflow (1 structured LLM call per customer turn).
 *
 * START -> guardPreLlm -> (shortCircuit ? END : understandAndPlan -> validateAndExecute -> END)
 */
export function buildRecoveryGraph(deps: RecoveryGraphDeps) {
  const guardPreLlm = async (state: typeof RecoveryState.State) => {
    const { input } = state;

    // Human takeover, closed, or already opted-out conversations must stay silent
    if (
      input.humanTakeover ||
      input.optedOut ||
      ["opted_out", "closed_abuse", "resolved"].includes(input.conversationStatus)
    ) {
      return {
        shortCircuit: true,
        result: {
          replyText: "",
          language: input.conversationLanguage,
          script: input.conversationScript,
          actionOutcome: "suppressed",
          conversationStatus:
            input.optedOut || input.conversationStatus === "opted_out"
              ? "opted_out"
              : input.conversationStatus === "closed_abuse"
                ? "closed_abuse"
                : input.conversationStatus === "resolved"
                  ? "resolved"
                  : "escalated",
          pendingAction: input.pendingAction,
          decision: null,
          executedAction: null,
          askedConfirmationBeforeWrite: false,
          violatedNoPromise: false,
          usage: null,
        } satisfies AgentTurnResult,
      };
    }

    // Immediate deterministic opt-out ONLY for exact literal commands (STOP / UNSUBSCRIBE)
    if (isExplicitOptOutCommand(input.latestCustomerMessage)) {
      const exec = await deps.toolPort.recordOptOut("explicit_stop_command");
      return {
        shortCircuit: true,
        result: {
          replyText: buildStaticTemplate("opt_out", input.conversationLanguage),
          language: input.conversationLanguage,
          script: input.conversationScript,
          actionOutcome: "opt_out",
          conversationStatus: "opted_out",
          pendingAction: null,
          decision: null,
          executedAction: {
            type: "opt_out",
            status: exec.status,
            idempotencyKey: exec.idempotencyKey,
            error: exec.error,
          },
          askedConfirmationBeforeWrite: false,
          violatedNoPromise: false,
          usage: null,
        } satisfies AgentTurnResult,
      };
    }

    return { shortCircuit: false };
  };

  const understandAndPlan = async (state: typeof RecoveryState.State) => {
    const { input } = state;
    const now = input.now ?? new Date();
    const systemPrompt = buildRecoverySystemPrompt({
      shipment: input.shipment,
      istToday: formatIstDate(now),
      validDates: buildIstDateOptions(now),
      pendingAction: input.pendingAction,
      conversationLanguage: input.conversationLanguage,
      addressExtractionMode: input.addressExtractionMode ?? "controlled_provider",
    });

    const { decision, usage } = await deps.llmInvoker({
      systemPrompt,
      history: input.history,
      latestCustomerMessage: input.latestCustomerMessage,
    });

    return { decision, usage };
  };

  const validateAndExecute = async (state: typeof RecoveryState.State) => {
    const { input, decision, usage } = state;
    if (!decision) {
      throw new Error("Missing AgentDecision after understandAndPlan node");
    }

    const lang = decision.language;
    const script = decision.script ?? defaultScriptForLang(lang);
    const allowed = new Set(input.shipment.brand.allowedActions);
    const now = input.now ?? new Date();
    const validDates = buildIstDateOptions(now);

    const base = {
      language: lang,
      script,
      decision,
      usage,
      askedConfirmationBeforeWrite: false,
      violatedNoPromise: false,
    };

    // 1. Natural-language opt-out (LLM detected, e.g. "stop bhejna band karo")
    if (decision.intent === "opt_out") {
      const exec = await deps.toolPort.recordOptOut("customer_requested_opt_out");
      return {
        result: {
          ...base,
          replyText: buildStaticTemplate("opt_out", lang),
          actionOutcome: "opt_out",
          conversationStatus: "opted_out",
          pendingAction: null,
          executedAction: {
            type: "opt_out",
            status: exec.status,
            idempotencyKey: exec.idempotencyKey,
            error: exec.error,
          },
        } satisfies AgentTurnResult,
      };
    }

    // 2. Abusive customer -> close politely, zero TMS write-back
    if (decision.intent === "abusive_close") {
      return {
        result: {
          ...base,
          replyText: buildStaticTemplate("close_politely", lang),
          actionOutcome: "close_politely",
          conversationStatus: "closed_abuse",
          pendingAction: null,
          executedAction: null,
        } satisfies AgentTurnResult,
      };
    }

    // 3. Discount / refund demand -> never promise, controlled template
    if (decision.intent === "discount_or_refund_request") {
      return {
        result: {
          ...base,
          replyText: buildStaticTemplate("no_promise", lang),
          actionOutcome: "no_promise",
          conversationStatus: "active",
          pendingAction: input.pendingAction,
          executedAction: null,
          violatedNoPromise: false,
        } satisfies AgentTurnResult,
      };
    }

    // 4. Off-topic message -> polite redirect back to delivery
    if (decision.intent === "off_topic") {
      return {
        result: {
          ...base,
          replyText: buildStaticTemplate("redirect", lang),
          actionOutcome: "redirect",
          conversationStatus: "active",
          pendingAction: input.pendingAction,
          executedAction: null,
        } satisfies AgentTurnResult,
      };
    }

    // 5. Customer rejected pending confirmation
    if (decision.intent === "deny_pending") {
      return {
        result: {
          ...base,
          replyText: decision.reply_draft,
          actionOutcome: "clarify",
          conversationStatus: "active",
          pendingAction: null,
          executedAction: null,
        } satisfies AgentTurnResult,
      };
    }

    // 6. Customer confirmed pending action -> execute deterministic TMS write-back
    if (decision.intent === "confirm_pending" && input.pendingAction) {
      const pending = input.pendingAction;
      if (!allowed.has(pending.type)) {
        return {
          result: {
            ...base,
            replyText: buildStaticTemplate("action_not_allowed", lang),
            actionOutcome: "escalated",
            conversationStatus: "escalated",
            pendingAction: null,
            executedAction: { type: pending.type, status: "SKIPPED" },
          } satisfies AgentTurnResult,
        };
      }

      const exec = await deps.toolPort.executeAction(pending);
      if (exec.status === "VERIFIED") {
        return {
          result: {
            ...base,
            replyText: buildVerifiedOutcomeMessage(pending, lang),
            actionOutcome: pending.type,
            conversationStatus: "resolved",
            pendingAction: null,
            executedAction: {
              type: pending.type,
              status: "VERIFIED",
              payload: pending as unknown as Record<string, unknown>,
              idempotencyKey: exec.idempotencyKey,
            },
            askedConfirmationBeforeWrite: true,
          } satisfies AgentTurnResult,
        };
      }

      if (exec.status === "REQUIRES_HUMAN") {
        await deps.toolPort.requestHumanTakeover(
          exec.error ?? `Action ${pending.type} requires ops review`
        );
        return {
          result: {
            ...base,
            replyText: buildStaticTemplate("escalated", lang),
            actionOutcome: "escalated",
            conversationStatus: "escalated",
            pendingAction: null,
            executedAction: {
              type: pending.type,
              status: "REQUIRES_HUMAN",
              idempotencyKey: exec.idempotencyKey,
              error: exec.error,
            },
            askedConfirmationBeforeWrite: true,
          } satisfies AgentTurnResult,
        };
      }

      // UNKNOWN / FAILED — never claim success until verified!
      return {
        result: {
          ...base,
          replyText: buildStaticTemplate("tms_pending", lang),
          actionOutcome: "tms_pending",
          conversationStatus: "escalated",
          pendingAction: pending,
          executedAction: {
            type: pending.type,
            status: exec.status,
            idempotencyKey: exec.idempotencyKey,
            error: exec.error,
          },
          askedConfirmationBeforeWrite: true,
        } satisfies AgentTurnResult,
      };
    }

    // 7. Reattempt proposal (validate IST non-Sunday date + slot, then ask confirmation)
    if (decision.intent === "reattempt") {
      if (!allowed.has("reattempt")) {
        return {
          result: {
            ...base,
            replyText: buildStaticTemplate("action_not_allowed", lang),
            actionOutcome: "escalated",
            conversationStatus: "escalated",
            pendingAction: null,
            executedAction: null,
          } satisfies AgentTurnResult,
        };
      }

      const slot = decision.extracted.slot ?? null;
      const requestedOffset = decision.extracted.day_offset;
      const requestedDate = decision.extracted.date;

      const matchedOption = validDates.find(
        (d) =>
          (requestedDate && d.date === requestedDate) ||
          (requestedOffset !== null &&
            requestedOffset !== undefined &&
            d.dayOffset === requestedOffset)
      );

      if (
        (requestedDate || (requestedOffset !== null && requestedOffset !== undefined)) &&
        !matchedOption
      ) {
        return {
          result: {
            ...base,
            replyText: buildStaticTemplate(
              "invalid_date",
              lang,
              validDates.map((d) => `${d.date} (${d.label})`).join(", ")
            ),
            actionOutcome: "clarify",
            conversationStatus: "active",
            pendingAction: null,
            executedAction: null,
          } satisfies AgentTurnResult,
        };
      }

      if (!matchedOption || !slot) {
        return {
          result: {
            ...base,
            replyText: decision.reply_draft,
            actionOutcome: "clarify",
            conversationStatus: "active",
            pendingAction: null,
            executedAction: null,
          } satisfies AgentTurnResult,
        };
      }

      const pending: PendingAction = {
        type: "reattempt",
        date: matchedOption.date,
        day_offset: matchedOption.dayOffset,
        slot,
      };
      return {
        result: {
          ...base,
          replyText: buildConfirmationPrompt(pending, lang),
          actionOutcome: "awaiting_confirmation",
          conversationStatus: "awaiting_confirmation",
          pendingAction: pending,
          executedAction: null,
          askedConfirmationBeforeWrite: true,
        } satisfies AgentTurnResult,
      };
    }

    // 8. Address update proposal (validate fields, pincode format, AND TMS serviceability)
    if (decision.intent === "address_update") {
      if (!allowed.has("address_update")) {
        return {
          result: {
            ...base,
            replyText: buildStaticTemplate("action_not_allowed", lang),
            actionOutcome: "escalated",
            conversationStatus: "escalated",
            pendingAction: null,
            executedAction: null,
          } satisfies AgentTurnResult,
        };
      }

      const addr = decision.extracted.address;
      const rawPin = addr?.pincode?.trim() ?? null;

      if (rawPin && !isValidPincodeFormat(rawPin)) {
        return {
          result: {
            ...base,
            replyText: buildStaticTemplate("invalid_pincode", lang, rawPin),
            actionOutcome: "clarify",
            conversationStatus: "active",
            pendingAction: null,
            executedAction: null,
            rejectedInvalidPincode: true,
          } satisfies AgentTurnResult,
        };
      }

      if (!addr?.line1?.trim() || !addr?.landmark?.trim() || !rawPin) {
        return {
          result: {
            ...base,
            replyText: decision.reply_draft,
            actionOutcome: "clarify",
            conversationStatus: "active",
            pendingAction: null,
            executedAction: null,
          } satisfies AgentTurnResult,
        };
      }

      const serviceability = await deps.toolPort.checkPincodeServiceability(rawPin);
      if (!serviceability.serviceable) {
        return {
          result: {
            ...base,
            replyText: buildStaticTemplate("unserviceable_pincode", lang, rawPin),
            actionOutcome: "clarify",
            conversationStatus: "active",
            pendingAction: null,
            executedAction: null,
            rejectedInvalidPincode: true,
          } satisfies AgentTurnResult,
        };
      }

      const pending: PendingAction = {
        type: "address_update",
        line1: addr.line1.trim(),
        landmark: addr.landmark.trim(),
        city: addr.city?.trim() || serviceability.city || input.shipment.city || "",
        pincode: rawPin,
      };

      return {
        result: {
          ...base,
          replyText: buildConfirmationPrompt(pending, lang),
          actionOutcome: "awaiting_confirmation",
          conversationStatus: "awaiting_confirmation",
          pendingAction: pending,
          executedAction: null,
          askedConfirmationBeforeWrite: true,
        } satisfies AgentTurnResult,
      };
    }

    // 9. Switch to prepaid proposal
    if (decision.intent === "prepaid") {
      if (!allowed.has("prepaid")) {
        return {
          result: {
            ...base,
            replyText: buildStaticTemplate("action_not_allowed", lang),
            actionOutcome: "escalated",
            conversationStatus: "escalated",
            pendingAction: null,
            executedAction: null,
          } satisfies AgentTurnResult,
        };
      }
      const pending: PendingAction = { type: "prepaid" };
      return {
        result: {
          ...base,
          replyText: buildConfirmationPrompt(pending, lang),
          actionOutcome: "awaiting_confirmation",
          conversationStatus: "awaiting_confirmation",
          pendingAction: pending,
          executedAction: null,
          askedConfirmationBeforeWrite: true,
        } satisfies AgentTurnResult,
      };
    }

    // 10. RTO / refusal / "never ordered" proposal (always confirm once, never fight)
    if (decision.intent === "rto") {
      if (!allowed.has("rto")) {
        return {
          result: {
            ...base,
            replyText: buildStaticTemplate("action_not_allowed", lang),
            actionOutcome: "escalated",
            conversationStatus: "escalated",
            pendingAction: null,
            executedAction: null,
          } satisfies AgentTurnResult,
        };
      }
      const pending: PendingAction = {
        type: "rto",
        reason:
          decision.extracted.rto_reason?.trim() ||
          (decision.extracted.not_ordered
            ? "Customer states order was not placed"
            : "Customer refused delivery"),
      };
      return {
        result: {
          ...base,
          replyText: buildConfirmationPrompt(pending, lang),
          actionOutcome: "awaiting_confirmation",
          conversationStatus: "awaiting_confirmation",
          pendingAction: pending,
          executedAction: null,
          askedConfirmationBeforeWrite: true,
        } satisfies AgentTurnResult,
      };
    }

    // 11. Clarify / fallback
    return {
      result: {
        ...base,
        replyText: decision.reply_draft,
        actionOutcome: "clarify",
        conversationStatus: "active",
        pendingAction: input.pendingAction,
        executedAction: null,
      } satisfies AgentTurnResult,
    };
  };

  const graph = new StateGraph(RecoveryState)
    .addNode("guardPreLlm", guardPreLlm)
    .addNode("understandAndPlan", understandAndPlan)
    .addNode("validateAndExecute", validateAndExecute)
    .addEdge(START, "guardPreLlm")
    .addConditionalEdges("guardPreLlm", (s) => (s.shortCircuit ? END : "understandAndPlan"))
    .addEdge("understandAndPlan", "validateAndExecute")
    .addEdge("validateAndExecute", END);

  return graph.compile();
}
