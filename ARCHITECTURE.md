# Dellivery RescueAI — System Architecture

> Full architecture reference mirrored at repository root for submission visibility (see also [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).

This document defines the architecture, data model, messaging topology, LLM-first agent workflow, TMS reliability guarantees, privacy controls, and trade-offs for **Dellivery RescueAI**.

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
3. **Never rely on webhooks alone**: Scheduled polling (`GET /v1/ndr`) with persisted pagination checkpoints (`poll_cursor_page`, `last_synced_at`), duplicate detection, and restart recovery is primary; `POST /api/webhooks/tms/ndr` is a deduplicated low-latency accelerator.
4. **Synchronous completion for eval endpoints**: `/api/eval/conversations/:id/messages` executes agent reasoning, TMS write-back, and lost-response verification synchronously before returning `{"messages": [{"text"}]}`.
5. **Metrics accuracy**: Analytics explicitly separate **recovery action success** (TMS accepted & verified re-attempt/address/prepaid) from **rescued shipments** (actual TMS delivery status confirms delivered rather than RTO).

---

## 2. RabbitMQ Topology & Transactional Outbox

We use **`amqplib`** directly (no Redis, no BullMQ) with durable exchanges/queues, publisher confirms (`ConfirmChannel`), manual acknowledgements, DLQ (`dead-letter.queue`), idempotent consumers, and a PostgreSQL transactional outbox (`outbox_events`).

```mermaid
flowchart TD
    DBTX["DB Transaction:\nDomain write + outbox_events (PENDING)"] --> PUB["Outbox Worker\n(SELECT FOR UPDATE SKIP LOCKED)"]
    PUB -->|"ConfirmChannel publish"| EX["Topic Exchange:\ndellivery.events"]
    EX --> Q1["ndr.events"]
    EX --> Q2["conversation.start"]
    EX --> Q3["conversation.reminders"]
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

---

## 3. Sequelize Database Architecture (PostgreSQL, 11 Tables)

All schema changes use **Sequelize migrations** (one file per table), never `sync({ alter: true })`. Sensitive stored fields are encrypted with **AES-256-GCM**.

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

1. `brands` — D2C brand config (`tone`, `allowed_actions`, `languages`, `reminder_delay_seconds`, `is_active`).
2. `tms_credentials` — Encrypted tenant API keys (`key_hash`, `encrypted_api_key`, polling checkpoints).
3. `shipments` — Scoped by `(tms_credential_id, awb)` unique index, encrypted phone/address, `opted_out`, `delivered_at`, `rto_confirmed_at`.
4. `ndr_events` — Deduplicated by `(tms_credential_id, tms_ndr_id)`, reason code, attempt count, source.
5. `conversations` — Language/script, status, `pending_action`, `human_takeover`, `reminder_sent_at`, concurrency lock (`locked_until`, `locked_by`).
6. `messages` — Encrypted history + nullable LLM token/cost fields (`provider`, `model`, `input_tokens`, `output_tokens`, `cost_usd`, `cost_inr`, `comm_cost_inr`, `latency_ms`).
7. `recovery_actions` — Unique `(tms_credential_id, shipment_id, action_type, idempotency_key)` + partial unique index `recovery_actions_inflight_unique` blocking concurrent `PENDING`/`IN_PROGRESS`/`UNKNOWN` writes.
8. `shipment_timelines` — Complete chronological audit trail (PII-free).
9. `scheduled_jobs` — Crash-safe delayed reminders (`dedupe_key` unique, `run_at <= NOW()`).
10. `outbox_events` — Reliable RabbitMQ publishing (`FOR UPDATE SKIP LOCKED`).
11. `customer_preferences` — Cross-AWB opt-out suppression (`tms_credential_id`, `customer_phone_hash`).

---

## 4. LLM-First LangGraph Agent & Idempotent Write-Back

Compact 3-node graph (`guardPreLlm → understandAndPlan → validateAndExecute`) running **1 structured LLM call per turn** with strict nullable Zod schemas (`AgentDecisionSchema`).

- **Lost-response recovery**: Persist `Idempotency-Key` → call TMS → on timeout/`5xx` mark `UNKNOWN` → call `GET /v1/shipments/{awb}` to verify → retry with **same** `Idempotency-Key` only if not visible → queue `tms.retry` via outbox if still unresolved.
- **Immediate `STOP` suppression**: Local + cross-AWB opt-out commits *before* calling TMS `/opt-out` and stays active even if TMS is down.
- **Privacy**: Phone numbers and existing stored addresses are excluded from LLM prompts; logs redact sensitive keys; customer-typed new addresses use configured `ADDRESS_EXTRACTION_MODE` (`private_llm` recommended for production, `controlled_provider` for zero-retention enterprise providers).

---

## 5. Key Architectural Trade-Offs

| Decision | Chosen Approach | Trade-Off & Rationale |
| --- | --- | --- |
| Deployment shape | Modular monolith, 2 processes (`server.ts` + `worker.ts`) | Easier to ship & debug in 5 days than microservices, while still isolating slow RabbitMQ/polling work from HTTP API latency. |
| Agent graph | 3-node LangGraph, 1 LLM call/turn | Much faster eval latency and lower cost (~₹0.14 LLM cost per rescue) than chaining multiple LLM calls per message. |
| Event delivery | Polling (checkpointed) + optional webhook | Webhooks can drop events per TMS engineer; polling guarantees completeness while webhooks accelerate ingestion. |
| Queue & reminders | RabbitMQ + Postgres `outbox_events` + `scheduled_jobs` | Reliable at-least-once delivery without Redis/BullMQ or RabbitMQ delayed-message plugins. |
| Customer channel | WhatsApp-style web chat (Next.js + Tailwind) | Avoids multi-week Meta WhatsApp Business onboarding while demonstrating the full customer & ops experience. |
| Rate limiter & cache | In-process per-key limiter + pincode cache | Zero extra infra for a single API instance; horizontal scaling across replicas would move these to a shared store. |
| Human return-to-AI | Does not auto-replay earlier suppressed message | Safer than risking a stale or duplicate automated reply; operator can respond directly or customer's next message resumes AI. |

---

## 6. Metrics & Evaluation Definitions

- **Contacted**: Shipments/conversations where an initial outbound message was sent.
- **Resolved**: Conversations reaching a terminal outcome (`resolved`, `opted_out`, `closed_abuse`). Escalated non-responders (`no_reply_escalated`) are tracked separately under escalations / human takeover.
- **Recovery Action Success**: Valid recovery action (`reattempt`, `address_update`, `prepaid`) accepted and **verified** on the TMS.
- **Rescued (Delivered)**: Shipments whose **actual TMS status** is delivered (never inferred from re-attempt count alone).
- **Median TTR**: Median time from NDR creation (`attempted_at`) to verified resolution (`resolved_at`).
- **Cost per Rescue**: Total LLM + communication operating cost divided by rescued shipments (target `< ₹10`).
