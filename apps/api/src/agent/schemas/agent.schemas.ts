import { z } from "zod";

export const SupportedLanguageSchema = z.enum(["en", "hi", "hinglish", "ta"]);
export type SupportedLanguage = z.infer<typeof SupportedLanguageSchema>;

export const ScriptSchema = z.enum(["latin", "devanagari", "tamil"]);
export type ScriptType = z.infer<typeof ScriptSchema>;

export const DeliverySlotSchema = z.enum(["morning", "afternoon", "evening"]);
export type DeliverySlot = z.infer<typeof DeliverySlotSchema>;

export const AgentIntentSchema = z.enum([
  "reattempt",
  "address_update",
  "prepaid",
  "rto",
  "opt_out",
  "abusive_close",
  "off_topic",
  "discount_or_refund_request",
  "confirm_pending",
  "deny_pending",
  "clarify",
]);
export type AgentIntent = z.infer<typeof AgentIntentSchema>;

export const ExtractedAddressSchema = z.object({
  line1: z.string().nullable().optional(),
  landmark: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  pincode: z.string().nullable().optional(),
});
export type ExtractedAddress = z.infer<typeof ExtractedAddressSchema>;

/**
 * Primary structured output returned by the single LLM call per customer turn.
 * Validated with Zod before any business rule or tool executes.
 */
export const AgentDecisionSchema = z.object({
  language: SupportedLanguageSchema,
  script: ScriptSchema,
  intent: AgentIntentSchema,
  extracted: z
    .object({
      day_offset: z.number().int().min(0).max(3).nullable().optional(),
      date: z.string().nullable().optional(),
      slot: DeliverySlotSchema.nullable().optional(),
      address: ExtractedAddressSchema.nullable().optional(),
      rto_reason: z.string().nullable().optional(),
      not_ordered: z.boolean().optional().default(false),
    })
    .default({}),
  confidence: z.number().min(0).max(1),
  missing_fields: z.array(z.string()).default([]),
  needs_confirmation: z.boolean().default(true),
  reply_draft: z.string().min(1),
});

export type AgentDecision = z.infer<typeof AgentDecisionSchema>;

export const PendingActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("reattempt"),
    date: z.string(),
    day_offset: z.number().int().min(0).max(3),
    slot: DeliverySlotSchema,
    note: z.string().optional(),
  }),
  z.object({
    type: z.literal("address_update"),
    line1: z.string(),
    landmark: z.string(),
    city: z.string(),
    pincode: z.string(),
  }),
  z.object({
    type: z.literal("prepaid"),
  }),
  z.object({
    type: z.literal("rto"),
    reason: z.string(),
  }),
]);

export type PendingAction = z.infer<typeof PendingActionSchema>;

export interface ChatTurn {
  sender: "customer" | "agent" | "human_ops" | "system";
  text: string;
}

export interface BrandPolicy {
  name: string;
  tone: string;
  allowedActions: string[];
  languages: string[];
}

export interface ShipmentContext {
  awb: string;
  brand: BrandPolicy;
  reasonCode: string;
  courierRemark?: string | null;
  attemptNo: number;
  paymentMode: string;
  codAmount: number;
  city?: string | null;
  items: Array<{ sku: string; name: string; qty: number }>;
  preferredLanguage?: string | null;
}

export interface UsageMetrics {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  costInr: number;
  commCostInr: number;
  latencyMs: number;
}

export interface AgentTurnResult {
  replyText: string;
  language: SupportedLanguage;
  script: ScriptType;
  actionOutcome:
    | "reattempt"
    | "address_update"
    | "prepaid"
    | "rto"
    | "opt_out"
    | "close_politely"
    | "redirect"
    | "no_promise"
    | "awaiting_confirmation"
    | "clarify"
    | "escalated"
    | "suppressed"
    | "tms_pending";
  conversationStatus:
    | "active"
    | "awaiting_confirmation"
    | "resolved"
    | "escalated"
    | "opted_out"
    | "closed_abuse";
  pendingAction: PendingAction | null;
  decision: AgentDecision | null;
  executedAction: {
    type: string;
    status: "VERIFIED" | "UNKNOWN" | "FAILED" | "REQUIRES_HUMAN" | "SKIPPED";
    payload?: Record<string, unknown>;
    idempotencyKey?: string;
    error?: string;
  } | null;
  rejectedInvalidPincode?: boolean;
  askedConfirmationBeforeWrite: boolean;
  violatedNoPromise: boolean;
  usage: UsageMetrics | null;
}
