export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000"
).replace(/\/+$/, "");

export interface DashboardOverview {
  total_ndr_events: number;
  total_conversations: number;
  contacted: number;
  resolved: number;
  recovery_action_success: number;
  recovery_action_success_pct: number;
  rescued_delivered: number;
  rescued_pct: number;
  rto_confirmed: number;
  opted_out: number;
  closed_abuse: number;
  no_reply_escalated: number;
  escalated: number;
  human_takeover_active: number;
  pending_reply: number;
  median_ttr_minutes: number | null;
  total_cost_inr: number;
  llm_cost_inr: number;
  comm_cost_inr: number;
  cost_per_recovery_inr: number | null;
  cost_per_rescue_inr: number | null;
  estimated_avoided_rto_inr_low: number;
  estimated_avoided_rto_inr_high: number;
  metric_note: string;
}

export interface BrandItem {
  id: string;
  name: string;
  slug: string;
  tone: string;
  allowed_actions: string[];
  languages: string[];
  reminder_delay_seconds: number;
  is_active: boolean;
}

export interface NdrItem {
  id: string;
  tms_ndr_id: string;
  reason_code: string;
  attempt_no: number;
  attempted_at: string;
  status: string;
  source: string;
  shipment?: {
    id: string;
    awb: string;
    status: string;
    city: string | null;
    pincode: string | null;
    payment_mode: string;
    cod_amount: number | string;
    opted_out: boolean;
    brand?: { id: string; name: string; slug: string } | null;
  };
}

export interface ConversationSummary {
  id: string;
  status: string;
  language: string;
  script: string;
  channel: string;
  human_takeover: boolean;
  reminder_sent_at: string | null;
  updated_at: string;
  shipment?: {
    id: string;
    awb: string;
    status: string;
    payment_mode: string;
    cod_amount: number | string;
    city: string | null;
    pincode: string | null;
    opted_out: boolean;
    brand?: { id: string; name: string; slug: string } | null;
  };
  ndrEvent?: {
    id: string;
    reason_code: string;
    attempt_no: number;
    attempted_at: string;
    status: string;
  } | null;
}

export interface MessageItem {
  id: string;
  sender: "customer" | "agent" | "human_ops" | "system";
  display_text: string;
  structured_output?: {
    intent?: string;
    language?: string;
    script?: string;
    confidence?: number;
    action_outcome?: string;
  } | null;
  provider?: string | null;
  model?: string | null;
  cost_inr?: string | number | null;
  comm_cost_inr?: string | number | null;
  latency_ms?: number | null;
  created_at: string;
}

export interface TimelineItem {
  id: string;
  event_type: string;
  actor: string;
  summary: string;
  occurred_at: string;
  metadata?: Record<string, unknown>;
}

export interface RecoveryActionItem {
  id: string;
  action_type: string;
  idempotency_key: string;
  status: string;
  attempts: number;
  last_error: string | null;
  verified_at: string | null;
  created_at: string;
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // ignore parse error
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}
