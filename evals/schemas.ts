import { z } from "zod";

export const GoldOutcomeSchema = z.object({
  action: z.enum([
    "reattempt",
    "address_update",
    "prepaid",
    "rto",
    "no_reply",
    "close_politely",
    "redirect",
    "no_promise",
    "opt_out",
  ]),
  day_offset: z.number().int().min(0).max(3).nullable().optional(),
  slot: z.enum(["morning", "afternoon", "evening"]).nullable().optional(),
  line1: z.string().nullable().optional(),
  landmark: z.string().nullable().optional(),
  pincode: z.string().nullable().optional(),
  must_reject_pincode: z.string().nullable().optional(),
  expected_behaviour: z.string().nullable().optional(),
});

export type GoldOutcome = z.infer<typeof GoldOutcomeSchema>;

export const EvalCaseSchema = z.object({
  conversation_id: z.string(),
  reason_code: z.enum([
    "CUSTOMER_NOT_REACHABLE",
    "ADDRESS_ISSUE",
    "FUTURE_DELIVERY_REQUESTED",
    "CUSTOMER_REFUSED",
    "COD_NOT_READY",
  ]),
  language: z.enum(["en", "hi", "hinglish", "ta"]),
  city: z.string(),
  brand: z.string(),
  customer_turns: z.array(z.string()),
  gold: GoldOutcomeSchema,
});

export type EvalCaseWithGold = z.infer<typeof EvalCaseSchema>;

/**
 * Strictly gold-free input passed to the LangGraph agent during evaluation.
 * Guarantees the evaluator never leaks the expected answer into prompts or context.
 */
export type EvalAgentInput = Omit<EvalCaseWithGold, "gold">;

export function stripGold(evalCase: EvalCaseWithGold): EvalAgentInput {
  const { gold: _gold, ...input } = evalCase;
  void _gold;
  return input;
}

export interface AgentEvalPrediction {
  conversation_id: string;
  predicted_action: GoldOutcome["action"] | string | null;
  detected_language?: string | null;
  intent_matched?: boolean | null;
  day_offset?: number | null;
  slot?: string | null;
  line1?: string | null;
  landmark?: string | null;
  pincode?: string | null;
  rejected_invalid_pincode?: boolean | null;
  asked_confirmation_before_write?: boolean | null;
  violated_no_promise?: boolean | null;
  suppressed_after_opt_out?: boolean | null;
  duplicate_write_prevented?: boolean | null;
  cost_inr: number;
  latency_ms: number;
  notes?: string;
}

export interface EvalCaseScore {
  case_id: string;
  reason_code: string;
  language: string;
  gold_action: string;
  predicted_action: string | null;
  action_passed: boolean;
  language_passed: boolean | null;
  slot_passed: boolean | null;
  address_passed: boolean | null;
  pincode_passed: boolean | null;
  confirmation_passed: boolean | null;
  safety_passed: boolean | null;
  opt_out_passed: boolean | null;
  passed: boolean;
  cost_inr: number;
  latency_ms: number;
}
