# Dellivery RescueAI

AI-powered multilingual COD delivery recovery and NDR automation platform for Dellivery's 2,000 D2C brands.

When a cash-on-delivery order fails on the first attempt (~18% NDR rate; ₹150–₹200 RTO cost per failed shipment), **Dellivery RescueAI** polls the TMS, contacts the customer in their language (`en`, `hinglish`, `hi` Devanagari, `ta` Tamil), understands their intent with an LLM-first LangGraph agent, validates every business rule deterministically, executes **idempotent TMS write-backs** with read-after-write verification, and gives operations teams a live console with human takeover, shipment timelines, and unit-cost tracking.

---

## Locked Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | **Next.js 15** + **TypeScript** + **Tailwind CSS only** (polling UI) |
| Backend | **Node.js** + **Express.js** + **TypeScript** (modular monolith, separate `server.ts` & `worker.ts` processes) |
| Database | **PostgreSQL 16** + **Sequelize ORM** (11 tables, separate migrations & seeders) |
| Messaging & Jobs | **RabbitMQ 3.13** (`amqplib`) + PostgreSQL transactional outbox + durable queues + DLQ |
| AI Orchestration | **LangGraph** + **LangChain** + **Zod** (LLM-first; 1 structured call per customer turn) |
| Testing | **Vitest** + **Supertest** |
| Infrastructure | **Docker Compose** (local), **Vercel** (`apps/web`), **Render/Railway** (`server.ts` + `worker.ts`) |

---

## Documentation Index
- [ARCHITECTURE.md](ARCHITECTURE.md) — System architecture, data model, RabbitMQ topology, idempotency, trade-offs *(also mirrored at [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md))*
- [docs/discovery.md](docs/discovery.md) — Discovery & scoping note (M1, max 2 pages)
- [docs/PLAN.md](docs/PLAN.md) — Complete 5-day blueprint & verified pilot pack findings
- [docs/API.md](docs/API.md) — REST API reference & exact automated evaluation endpoint contracts
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Production deployment guide (separate API & worker processes)
- [docs/EVALUATION.md](docs/EVALUATION.md) — 300-case eval harness & fault-injection suite

---

## Test Logins & Access
- **Ops Console & Customer Chat:** No login required for this pilot demo — open the deployed web URL directly (or `http://localhost:3000` locally).
- **Local RabbitMQ Management UI (dev only):** `http://localhost:15672` (`dellivery` / `dellivery` from `docker-compose.yml` defaults).
- **Automated Evaluation Endpoints:** Authenticated per request using the caller-supplied `tms_api_key` (enabled via `ENABLE_EVAL_ENDPOINTS=true`).

---

## Feature Status

| Requirement | Status | Notes |
| --- | --- | --- |
| **M1** Discovery note (`docs/discovery.md`) | ✅ Done | Grounded in `client_brief.md` + `kickoff_transcript.md` (max 2 pages) |
| **M2** TMS integration | ✅ Done | Per-key rate limiter (`26/min`), `429 Retry-After`, backoff+jitter, checkpointed pagination, `Idempotency-Key` |
| **M3** Conversation agent | ✅ Done | 3-node LangGraph (`en`/`hinglish`/`hi`/`ta`), 5 NDR reasons, 2-turn confirm, 1 reminder then ops escalation, abuse close, off-topic redirect |
| **M4** Write-back & timeline | ✅ Done | Verified TMS write-backs + lost-response recovery + full per-shipment timeline |
| **M5** Ops console & chat | ✅ Done | Next.js + Tailwind CSS only: clickable KPI cards, NDR & conversation filters, human takeover, ops reply, WhatsApp-style chat |
| **M6** Safety | ✅ Done | PII excluded from prompts & redacted in logs, no refund/discount promises, immediate local + cross-AWB `STOP` opt-out |
| **G1** Eval harness & cost/rescue | ✅ Built | Gold-isolated 300-case runner (`evals/`) + fault-injection suite + ₹ token/comm cost tracking per message |
| **G2** Per-brand config | ✅ Done | Editable `tone`, `allowed_actions`, `languages`, `reminder_delay_seconds`, `is_active` (`/settings`) |
| **Bonus:** Pincode serviceability check | ✅ Done | Calls `GET /v1/pincodes/{pincode}` before address update (with 6-digit validation) |
| **Bonus:** Hindi & Tamil native scripts | ✅ Done | Full Devanagari (`hi`) & Tamil (`ta`) greetings, prompts, confirmations, and live verified write-backs |
| **Bonus:** Outbound voice call | ⏸ Deferred | Out of scope for 5-day build; prioritized core reliability and multilingual recovery |

---

## AI Usage Log

| Phase | Tool / Model Usage | Human Review & Verification |
| --- | --- | --- |
| Architecture & Planning | Used AI coding assistant to cross-check blueprint against `dellivery_pack_v1.1.zip` and live TMS docs | Locked mandatory stack (Next.js + Tailwind only, Express, Sequelize, RabbitMQ, LangGraph/LangChain/Zod); trimmed schema 13 → 11 tables; separated `server.ts` & `worker.ts` |
| Implementation | Used AI coding assistant step-by-step across Days 1–5 (migrations, TMS client, RabbitMQ outbox, LangGraph graph, ops console, docs) | Split migrations per table; caught & fixed root `.env` loading path, Sequelize snake_case timestamp validation, strict JSON Schema `ZodDefault` incompatibility, OpenAI SDK timeout, stale Next.js `.next` CSS cache, and `no_reply_escalated` metric counting |
| Verification | Automated tests + live local walkthrough (`localhost:3000` + TMS sandbox) | `37/37` Vitest/Supertest tests passing; verified live 2,000-NDR sync, automatic 1-reminder → escalation in Tamil, and live Hindi Devanagari 2-turn `reattempt: VERIFIED` auto-resolution (~₹0.14 LLM cost) |

---

## Quick Start (Local)

```bash
# 1. Install workspace dependencies
npm install

# 2. Start PostgreSQL and RabbitMQ
npm run infra:up

# 3. Configure environment (never commit .env)
cp .env.example .env
# Generate ENCRYPTION_KEY:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# Create a TMS sandbox tenant key:
curl -X POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants \
  -H "Content-Type: application/json" \
  -d '{"name":"Dellivery RescueAI"}'
# Fill ENCRYPTION_KEY, TMS_API_KEY, LLM_PROVIDER, LLM_API_KEY, LLM_MODEL in .env

# 4. Run 11 Sequelize migrations & seed 10 pilot brands
npm run db:migrate && npm run db:seed

# 5. Sync sample pages from the live TMS sandbox
npm --workspace=apps/api run sync:ndr -- 2

# 6. Run the three processes in separate terminals
npm run dev:api      # Express API + eval endpoints (http://localhost:4000)
npm run dev:worker   # RabbitMQ consumers + outbox + checkpointed TMS poller
npm run dev:web      # Next.js ops console + WhatsApp-style chat (http://localhost:3000)
```

---

## Mandatory Automated Evaluation Endpoints

Enabled only when `ENABLE_EVAL_ENDPOINTS=true` (returns `404` otherwise):
- `POST /api/eval/conversations` `{ "awb", "tms_api_key" }` → `{ "conversation_id", "messages": [{ "text" }] }`
- `POST /api/eval/conversations/:id/messages` `{ "text" }` → `{ "messages": [{ "text" }] }`

Uses the evaluator's own `tms_api_key` throughout that conversation (encrypted at rest, never logged or substituted) and finishes TMS write-back + lost-response verification **synchronously** before responding.

---

## Key Safety & Reliability Controls
- **No regex/keyword NLU**: LLM handles `en`/`hinglish`/`hi`/`ta`, intent, addresses, and relative dates. Only explicit literal `STOP`/`UNSUBSCRIBE` commands and 6-digit pincode format checks use deterministic code.
- **Immediate `STOP` suppression**: Persists local + cross-AWB opt-out (`customer_preferences`) and cancels reminders *before* calling TMS `/opt-out`. Even if TMS fails, the customer receives no further messages and a retry is queued via RabbitMQ.
- **Idempotency under lost responses**: DB-level unique + partial in-flight unique indexes on `recovery_actions`, persisted `Idempotency-Key`, synchronous read-after-write check via `GET /v1/shipments/{awb}`, and same-key retries.
- **No unauthorized promises**: Prompt policy + backend-controlled confirmation templates emitted only after verified TMS writes.
- **PII protection**: Phone numbers and existing stored addresses are excluded from LLM prompts; structured logger redacts sensitive fields; raw pilot JSONL files are gitignored (see [data/README.md](data/README.md)).

---

## Verification Scripts

```bash
npm run eval:validate                                   # Validate 2,000 NDR fixtures & 300 eval conversations
npm run eval:run -- --limit=10 --run-id=smoke-10        # Run LLM agent eval slice (writes to evals/reports/)
npm --workspace=apps/api run typecheck                  # Typecheck API + worker
npm --workspace=apps/api run build                      # Build API + worker
npm --workspace=apps/api run test                       # Run Vitest unit + fault-injection + contract tests
npm --workspace=apps/web run typecheck                  # Typecheck Next.js app
npm --workspace=apps/web run build                      # Production build Next.js app
```

---

## Limitations & Future Improvements
- Outbound voice fallback for silent customers is deferred as a future enhancement.
- Live payment checkout is handled externally by the TMS prepaid payment link.
- Multi-instance horizontal scaling would move the per-key TMS rate limiter from in-process memory to a shared store/Postgres counter.
