# Dellivery RescueAI — System Architecture

This document defines the architecture, data model, messaging topology, LLM-first agent workflow, TMS reliability guarantees, and privacy controls for **Dellivery RescueAI**.

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
    TMS["Dellivery TMS Sandbox\n(30 req/min/key, flaky 5xx)"]
    WEB["Next.js Web App\n(Tailwind CSS only)\nOps Console + Customer Chat"]
    EVAL["Automated Evaluator\n/api/eval/conversations*"]

    subgraph API["apps/api (Express + TypeScript Modular Monolith)"]
        CTRL["REST Controllers\n+ Eval Endpoints"]
        TMS_C["TMS Client\n(Per-Key Limiter, Backoff,\nPagination, Idempotency)"]
        AGENT["LangGraph Agent\n(LangChain + Zod,\nLLM-first)"]
        REC["Recovery Engine\n(Validation, Tools,\nRead-After-Write Verify)"]
        OUTBOX["Outbox Publisher\n(Publisher Confirms)"]
        WORKERS["RabbitMQ Workers\n(ndr, conv, reminder,\ntms-retry)"]
    end

    PG[("PostgreSQL\n(Sequelize ORM +\nMigrations)")]
    MQ[["RabbitMQ\n(Durable Queues + DLQ)"]]
    LLM["External LLM Provider\n(Structured Output)"]

    WEB -->|"HTTP + Polling"| CTRL
    EVAL -->|"Sync API (per-key)"| CTRL
    TMS -->|"Webhook (best-effort)"| CTRL
    TMS_C <-->|"Poll + Write-back"| TMS
    CTRL --> AGENT
    AGENT <--> LLM
    AGENT --> REC
    REC --> TMS_C
    CTRL --> PG
    REC --> PG
    PG --> OUTBOX
    OUTBOX --> MQ
    MQ --> WORKERS
    WORKERS --> TMS_C
    WORKERS --> PG
    WORKERS --> AGENT
```

### Key Design Principles
1. **Modular monolith, separate runtime processes**: `apps/web` (Next.js + Tailwind CSS only) and `apps/api` (one Express/TypeScript codebase deployed as two independent processes: `src/server.ts` for HTTP APIs and `src/worker.ts` for RabbitMQ consumers, outbox publishing, and scheduled polling).
2. **LLM understands; backend validates and executes**: Zero regex/keyword-based intent, language, address, or date parsing. Deterministic code handles `Idempotency-Key`, IST date bounds, pincode serviceability, brand permissions, policy verification, and TMS HTTP calls.
3. **Never rely on webhooks alone**: Because webhooks can drop events, scheduled polling (`GET /v1/ndr`) with persisted pagination checkpoints (`last_page`, `last_synced_at`), duplicate detection, and restart recovery is primary; `POST /api/webhooks/tms/ndr` is a deduplicated low-latency accelerator.
4. **Synchronous completion for eval endpoints**: `/api/eval/conversations/:id/messages` executes agent reasoning, TMS write-back, and lost-response verification synchronously (with bounded timeout/retries) before returning `{"messages": [{"text"}]}`. Background workers handle async retries only if TMS remains unreachable after bounded synchronous attempts.
5. **Metrics accuracy**: Analytics explicitly separate **recovery action success** (TMS accepted & verified re-attempt/address/prepaid) from **rescued shipments** (actual TMS delivery status confirms delivered rather than RTO).

---

## 2. RabbitMQ Topology & Transactional Outbox

We use **`amqplib`** directly (no Redis, no BullMQ) with:
- **Durable exchanges and queues**
- **Publisher confirms** (`ConfirmChannel`)
- **Manual acknowledgements** (`ack` / `nack` with `requeue: false` into retry or DLQ)
- **Idempotent consumers** (deduplicating on `event_id` / `idempotency_key` / `reminder_sent_at`)
- **PostgreSQL Transactional Outbox** (`outbox_events` written in the same SQL transaction as domain changes)

```mermaid
flowchart TD
    DBTX["DB Transaction:\nDomain write + outbox_events (PENDING)"] --> PUB["Outbox Worker\n(SELECT FOR UPDATE SKIP LOCKED)"]
    PUB -->|"ConfirmChannel publish"| EX["Topic Exchange:\ndellivery.events"]
    EX --> Q1["ndr.events"]
    EX --> Q2["conversation.start"]
    EX --> Q3["conversation.reminders\n(TTL / delayed retry)"]
    EX --> Q4["tms.writeback"]
    EX --> Q5["tms.retry"]
    EX --> Q6["notifications"]
    Q1 -.->|"Max retries exceeded"| DLQ["dead-letter.queue"]
    Q2 -.->|"Max retries exceeded"| DLQ
    Q3 -.->|"Max retries exceeded"| DLQ
    Q4 -.->|"Max retries exceeded"| DLQ
    Q5 -.->|"Max retries exceeded"| DLQ
    Q6 -.->|"Max retries exceeded"| DLQ
```

| Queue | Responsibility |
| --- | --- |
| `ndr.events` | Deduplicate and store incoming NDR events, enqueue conversation start |
| `conversation.start` | Create initial language-matched greeting and schedule one reminder |
| `conversation.reminders` | Fire **at most one** reminder if customer hasn't replied and conversation isn't closed/opted-out/taken-over; otherwise escalate to ops |
| `tms.writeback` | Execute async recovery write-backs (non-eval flows) |
| `tms.retry` | Bounded delayed retries for `UNKNOWN`/`FAILED` TMS actions using the **same** `Idempotency-Key` |
| `notifications` | Record outbound customer messages & timeline events |
| `dead-letter.queue` | Retain permanently failed messages for operator inspection |

---

## 3. Sequelize Database Architecture (PostgreSQL)

All schema changes are managed via **Sequelize migrations** (`sequelize-cli`), never `sync({ alter: true })`. Sensitive stored fields (e.g. TMS API keys) are encrypted with **AES-256-GCM**.

```mermaid
erDiagram
    BRANDS ||--o{ SHIPMENTS : owns
    TMS_CREDENTIALS ||--o{ SHIPMENTS : scopes
    SHIPMENTS ||--o{ NDR_EVENTS : generates
    SHIPMENTS ||--o{ CONVERSATIONS : has
    SHIPMENTS ||--o{ RECOVERY_ACTIONS : tracks
    SHIPMENTS ||--o{ SHIPMENT_TIMELINES : logs
    CONVERSATIONS ||--o{ MESSAGES : contains
    CONVERSATIONS ||--o{ RECOVERY_ACTIONS : triggers
    CONVERSATIONS ||--o{ SCHEDULED_JOBS : schedules
```

### Core Tables (11)
1. `brands` — D2C brand name, `tone`, `allowed_actions` (JSONB), `languages` (JSONB), `reminder_delay_seconds`, `is_active`.
2. `tms_credentials` — `tenant_name`, `key_hash` (lookup, unique), `encrypted_api_key` (AES-256-GCM), `is_default`, `last_synced_at`, `poll_cursor_page`, `poll_status` (`idle|running|error`), `last_poll_error`.
3. `shipments` — `brand_id`, `tms_credential_id`, `awb` (unique per credential), `status`, `payment_mode`, `cod_amount`, `customer_name_masked`, `customer_phone_enc`, `customer_phone_hash`, `preferred_language`, `address_enc` (JSONB encrypted), `city`, `pincode`, `items` (JSONB), `opted_out`.
4. `ndr_events` — `shipment_id`, `tms_ndr_id` (unique per credential), `reason_code`, `courier_remark`, `attempt_no`, `attempted_at`, `status` (`open|closed`), `source` (`poll|webhook|eval|sandbox`).
5. `conversations` — `shipment_id`, `ndr_event_id`, `tms_credential_id`, `channel` (`web_chat|eval`), `status` (`active|awaiting_confirmation|resolved|escalated|opted_out|closed_abuse|no_reply_escalated`), `language` (`en|hi|hinglish|ta`), `script` (`latin|devanagari|tamil`), `pending_action` (JSONB nullable), `human_takeover` (bool), `reminder_sent_at` (nullable), `resolved_at` (nullable), `locked_until` (nullable — conversation concurrency lock).
6. `messages` — `conversation_id`, `sender` (`customer|agent|human_ops|system`), `content_enc` / redacted display preview, `structured_output` (JSONB, PII-redacted), plus nullable LLM usage/cost fields (`provider`, `model`, `input_tokens`, `output_tokens`, `cost_usd`, `cost_inr`, `comm_cost_inr`, `latency_ms`), `created_at`.
7. `recovery_actions` — `shipment_id`, `conversation_id`, `tms_credential_id`, `action_type` (`reattempt|address_update|prepaid|rto|opt_out`), `idempotency_key`, `status` (`PENDING|IN_PROGRESS|UNKNOWN|VERIFIED|FAILED|REQUIRES_HUMAN`), `request_payload` (JSONB), `response_payload` (JSONB), `attempts`, `last_error`, `verified_at`.
   - **DB-level idempotency constraints**: unique index on `(tms_credential_id, shipment_id, action_type, idempotency_key)` and unique partial index preventing multiple concurrent `PENDING`/`IN_PROGRESS`/`UNKNOWN` actions for the same `(tms_credential_id, shipment_id, action_type)`.
   - **Concurrency protection**: row-level lock on `conversations` (`locked_until` + `SELECT ... FOR UPDATE`) and shipment-scoped locking inside recovery transactions so simultaneous customer messages or redelivered RabbitMQ messages cannot execute duplicate TMS writes.
8. `shipment_timelines` — `shipment_id`, `event_type`, `actor` (`system|agent|customer|ops|tms`), `summary`, `metadata` (JSONB, PII-masked), `occurred_at`.
9. `scheduled_jobs` — `conversation_id`, `job_type`, `run_at`, `status` (`PENDING|ENQUEUED|COMPLETED|CANCELLED`), `dedupe_key` (unique).
10. `outbox_events` — `event_type`, `aggregate_id`, `routing_key`, `payload` (JSONB), `status` (`PENDING|PUBLISHED|FAILED`), `retry_count`, `published_at`.
11. `customer_preferences` — `tms_credential_id`, `customer_phone_hash` (unique per credential), `opted_out`, `opted_out_at`, `reason`.

*(Evaluation reports are written as JSON files under gitignored `evals/reports/` rather than persisted in Postgres.)*

### Timezone Rules
- All timestamps persisted in **UTC**.
- All delivery date computation (`today` → `+3 days`, excluding **Sundays**) runs in **`Asia/Kolkata` (IST)** using a deterministic date helper injected into the agent prompt and validated on write.

---

## 4. LLM-First LangGraph Agent Architecture

One primary **structured LLM call per customer turn** (keeping latency ~1–2s and cost well under Ritu's **₹10/rescued shipment** target).

```mermaid
flowchart TD
    IN["Incoming Customer Message"] --> LOCK["Acquire Per-Conversation Lock"]
    LOCK --> CHECK{"Human takeover\nor already opted out / closed?"}
    CHECK -->|"Yes"| STOP_FLOW["Suppress automated reply\n(return empty / status)"]
    CHECK -->|"No"| OPT{"Explicit normalized STOP\n/ unsubscribe phrase?"}
    OPT -->|"Yes"| OPTOUT["Immediate Opt-Out:\nPersist + call TMS /opt-out\n+ confirm once"]
    OPT -->|"No"| CTX["Prepare PII-aware Context\n(IST valid dates, brand config,\nNDR reason, pending action, history)"]
    CTX --> LLM["LangGraph Node: understandAndPlan\n(1 structured LLM call via LangChain + Zod)"]
    LLM --> POLICY["Policy & Business Validation\n(allowed_actions, IST date != Sunday,\n2-turn confirm check, pincode tool)"]
    POLICY --> EXEC{"Ready & Confirmed\nfor TMS Write?"}
    EXEC -->|"No (need info / confirm / redirect / no_promise / abuse)"| REPLY["Controlled Response Builder\n(approved template + policy check)"]
    EXEC -->|"Yes"| TOOL["Execute Controlled Recovery Tool\n(Idempotency-Key + Verify)"]
    TOOL --> REPLY
    REPLY --> SAVE["Persist message, usage/cost,\ntimeline & unlock"]
```

### Structured LLM Output Schema (Zod-validated)
```ts
type AgentDecision = {
  language: "en" | "hi" | "hinglish" | "ta";
  script: "latin" | "devanagari" | "tamil";
  intent:
    | "reattempt"
    | "address_update"
    | "prepaid"
    | "rto"
    | "opt_out"
    | "abusive_close"
    | "off_topic"
    | "discount_or_refund_request"
    | "confirm_pending"
    | "deny_pending"
    | "clarify";
  extracted: {
    dayOffset?: number | null;        // 0..3 relative to IST today
    date?: string | null;             // YYYY-MM-DD (validated in code)
    slot?: "morning" | "afternoon" | "evening" | null;
    address?: {
      line1?: string | null;
      landmark?: string | null;
      city?: string | null;
      pincode?: string | null;
    } | null;
    rtoReason?: string | null;
    notOrdered?: boolean;
  };
  confidence: number;                 // 0..1
  missingFields: string[];
  needsConfirmation: boolean;
  replyDraft: string;                 // In customer's language/script
};
```

### Controlled Agent Tools (Backed by Deterministic Services)
| Tool | Mutates TMS? | Behavior |
| --- | :---: | --- |
| `get_shipment_details` | No | Reads non-PII shipment status, NDR reason, payment mode, items |
| `get_available_slots` | No | Returns valid IST dates (today..+3, non-Sunday) & slots |
| `check_pincode_serviceability` | No | Calls `GET /v1/pincodes/{pincode}` (cached briefly) |
| `validate_delivery_address` | No | Validates presence of `line1`, `landmark`, 6-digit pincode + serviceability |
| `schedule_redelivery` | Yes | Requires confirmation; calls `/reattempt` with idempotency + verify |
| `update_delivery_address` | Yes | Requires serviceable pincode + confirmation; calls `/address` with idempotency + verify |
| `switch_to_prepaid` | Yes | Checks brand `allowed_actions` + confirmation; calls `/payment-mode` |
| `confirm_rto` | Yes | Requires confirmation (don't fight if insistent "not ordered"); calls `/rto` |
| `request_human_takeover` | No | Marks conversation escalated for Fatima's desk |
| `record_customer_opt_out` | Yes | Suppresses locally immediately + calls `/opt-out` |

**No direct HTTP access** is ever exposed to the LLM.

---

## 5. TMS Reliability, Idempotency & Lost-Response Recovery

```mermaid
sequenceDiagram
    participant C as Customer / Evaluator
    participant API as Express Recovery Service
    participant DB as PostgreSQL
    participant TMS as Dellivery TMS

    C->>API: Confirm reschedule (e.g. tomorrow evening)
    API->>DB: Insert recovery_actions (PENDING, Idempotency-Key)
    API->>DB: Update status = IN_PROGRESS
    API->>TMS: POST /v1/shipments/{awb}/reattempt + Idempotency-Key
    Note over TMS: Write succeeds, response dropped!
    TMS--xAPI: Timeout / 5xx / Connection Reset
    API->>DB: Update status = UNKNOWN + log timeline
    API->>TMS: GET /v1/shipments/{awb} (read-after-write verify)
    alt Change visible on TMS timeline
        TMS-->>API: Re-attempt matches date + slot
        API->>DB: Mark VERIFIED + log timeline
    else Not yet visible
        API->>TMS: Retry POST with SAME Idempotency-Key
        TMS-->>API: Deduplicated 200 OK
        API->>DB: Mark VERIFIED + log timeline
    end
    API-->>C: Template-confirmed reply (only after VERIFIED)
```

### TMS Polling Strategy
- **Configurable interval**: `TMS_POLL_INTERVAL_MS` (default `60000` ms) run inside `worker.ts`.
- **Pagination checkpoints**: Persists `poll_cursor_page` and `last_synced_at` in `tms_credentials` after each committed page so a worker restart resumes from the checkpoint instead of restarting blindly.
- **Deduplication**: `ndr_events` enforces unique `(tms_credential_id, tms_ndr_id)` and `shipments` enforces unique `(tms_credential_id, awb)` so re-fetching overlapping pages never creates duplicate rows or duplicate outbound conversations.
- **Shared rate limit**: Background polling and eval/recovery calls share the same per-`tms_credential_id` limiter; interactive eval/recovery traffic takes priority over polling.
- **Retry on 429/5xx**: Respects `Retry-After` on `429` and exponential backoff + jitter on `5xx`.

### Rate Limiting & Retries
- **Per-tenant limiter**: Separate token-bucket / sliding-window bucket **per `tms_api_key` hash** capped below 30 req/min (e.g., 26–28 req/min with reserved burst headroom for eval/recovery calls ahead of background polling).
- **HTTP status policy**:
  - `429`: sleep for `Retry-After` header (bounded) and retry.
  - `500/502/503/504`: exponential backoff with jitter (`500ms → 1s → 2s → 4s`).
  - Timeout / network reset on **write**: treat as `UNKNOWN`, verify via `GET /v1/shipments/{awb}`, retry with **same** `Idempotency-Key`.
  - `400/422`: do not retry; surface structured validation failure to agent.
  - `401/403`: stop and alert; do not retry.

---

## 6. Privacy, PII & Safety Controls

| Risk | Control |
| --- | --- |
| Customer phone / existing address in third-party LLM context | Never pass customer phone, email, or stored TMS address into the LLM prompt. Only pass shipment metadata (AWB, brand, reason code, item names, COD amount, city) and conversation turns. |
| Raw customer messages in logs | Structured PII-redacting logger never logs raw message bodies, customer names, phones, addresses, or API keys. |
| Customer-supplied address turn (resolved approach) | **Do not silently send raw customer addresses to an unapproved third-party LLM and claim they are masked.** Supported modes configured via `ADDRESS_EXTRACTION_MODE`: (1) `private_llm` (recommended for production: self-hosted/VPC/private model endpoint with zero external retention), or (2) `controlled_provider` (explicitly approved zero-retention enterprise LLM processing path where **no** stored PII — phone, name, email, existing address — is attached and **no** raw text is logged). |
| Refund / discount / free-delivery promises | Strict prompt policy + **controlled confirmation templates** generated by backend code after verified TMS state + secondary policy check when replying to `discount_or_refund_request` turns. |
| False delivery confirmations | Agent **cannot** claim a reschedule/address update/prepaid/RTO succeeded until `recovery_actions.status === "VERIFIED"`. |
| Opt-out (`STOP`) | Normalized exact-match pre-LLM handler (e.g. `STOP`, `UNSUBSCRIBE`) + LLM opt-out intent (e.g. `"stop bhejna band karo"`). **Immediate local suppression**: marks `customer_preferences.opted_out = true` and `shipments.opted_out = true`, cancels reminders, sends opt-out confirmation once, and calls TMS `/opt-out`. If TMS `/opt-out` fails, local suppression **stays active permanently** and a retry job is queued via `outbox_events` → `tms.retry`. |
| Abusive customers | Polite de-escalation template, offer ops contact, **no TMS write-back**, close conversation, cancel reminder. |
| Human takeover | Stops all automated LLM responses & reminders until ops explicitly hands control back. |
| Cross-tenant isolation | All queries, rate limits, and idempotency keys are scoped by `tms_credential_id`. Keys are AES-256-GCM encrypted at rest and never logged or returned. |

---

## 7. Automated Evaluation Endpoints (Exact Contract)

Enabled **only** when `ENABLE_EVAL_ENDPOINTS=true` (returns `404` otherwise).

1. **`POST /api/eval/conversations`**
   - Body: `{"awb": "...", "tms_api_key": "..."}`
   - Uses the **provided `tms_api_key`** to fetch shipment (`GET /v1/shipments/{awb}`) and NDR (`GET /v1/ndr?awb={awb}`), stores encrypted credential reference, creates conversation, returns:
   - Response `200`: `{"conversation_id": "<uuid>", "messages": [{"text": "..."}]}`
2. **`POST /api/eval/conversations/:id/messages`**
   - Body: `{"text": "..."}`
   - Acquires per-conversation lock, loads the conversation's **own evaluator `tms_api_key`**, runs LangGraph agent + validation + **synchronous** TMS write-back + lost-response verification, returns:
   - Response `200`: `{"messages": [{"text": "..."}]}`

---

## 8. Analytics & Evaluation Definitions

### Production Metrics (Dashboard)
- **Contacted**: Shipments/conversations where an initial outbound message was sent.
- **Resolved**: Conversations reaching a terminal outcome (`resolved`, `opted_out`, `closed_abuse`). Escalated non-responders (`no_reply_escalated`) are tracked separately under escalations / human takeover.
- **Recovery Action Success**: Valid recovery action (`reattempt`, `address_update`, `prepaid`) accepted and **verified** on the TMS.
- **Rescued (Delivered)**: Shipments whose **actual TMS status** is delivered (never inferred from re-attempt count alone).
- **Median TTR**: Median time from NDR creation (`attempted_at`) to verified resolution (`resolved_at`).
- **Cost per Rescue**: Total LLM + communication operating cost divided by rescued shipments (target `< ₹10`).

### Evaluation Suite (G1 + Fault Injection)
- **300-case conversation eval**: Intent, language/script, slot/date, address, pincode rejection/serviceability, action, 2-turn confirmation, safety (no false promises), opt-out, idempotency, and ₹ cost per rescue.
- **Separate fault-injection suite**: TMS `429`, TMS `500`, lost write response after success, RabbitMQ unavailable (outbox buffering), duplicate RabbitMQ delivery, concurrent customer messages, worker restart mid-sync, and TMS `/opt-out` failure with immediate local suppression.

---

## 9. Key Architectural Trade-Offs

| Decision | Chosen Approach | Trade-Off & Rationale |
| --- | --- | --- |
| Deployment shape | Modular monolith, 2 processes (`server.ts` + `worker.ts`) | Easier to ship & debug in 5 days than microservices, while still isolating slow RabbitMQ/polling work from HTTP API latency. |
| Agent graph | 3-node LangGraph, 1 LLM call/turn | Much faster eval latency and lower cost (~₹0.14 LLM cost per rescue) than chaining multiple LLM calls per message. |
| Event delivery | Polling (checkpointed) + optional webhook | Webhooks can drop events per TMS engineer; polling guarantees completeness while webhooks accelerate ingestion. |
| Queue & reminders | RabbitMQ + Postgres `outbox_events` + `scheduled_jobs` | Reliable at-least-once delivery without Redis/BullMQ or RabbitMQ delayed-message plugins. |
| Customer channel | WhatsApp-style web chat (Next.js + Tailwind) | Avoids multi-week Meta WhatsApp Business onboarding while demonstrating the full customer & ops experience. |
| Rate limiter & cache | In-process per-key limiter + pincode cache | Zero extra infra for a single API instance; horizontal scaling across replicas would move these to a shared store. |
| Human return-to-AI | Does not auto-replay earlier suppressed message | Safer than risking a stale or duplicate automated reply; operator can respond directly or customer's next message resumes AI. |
