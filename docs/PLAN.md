# Dellivery RescueAI — Final Project Plan

> Reference blueprint grounded in the **locked technology stack**, the live **TMS sandbox docs**, and the **pilot pack (`dellivery_pack_v1.1.zip`)**.

## 1. Product Summary

**Dellivery RescueAI** is a production-style NDR (Non-Delivery Report) recovery platform for Dellivery's 40-person Gurugram NDR desk serving 2,000 D2C brands (~18% first-attempt COD failure rate; ₹150–₹200 RTO cost per failed order).

It polls (and optionally receives webhooks for) NDR events from the TMS, contacts customers in their language (`en`, `hi`, `hinglish`, `ta`, including Devanagari and Tamil scripts), understands their reply using an LLM-first LangGraph agent, validates actions deterministically, executes **idempotent** TMS write-backs with read-after-write verification, and gives ops teams a live console with human takeover, shipment timelines, and unit-economics metrics.

### Pilot Targets (from `client_brief.md` & `kickoff_transcript.md`)
- Contact every NDR customer within **30 minutes** of failed attempt (current manual desk reaches ~35%).
- 4-week pilot goals: RTO rate **31% → <24%**, re-attempt success **>70%**, median time to resolve **<2 hours**.
- Unit cost target: **< ₹10 per rescued shipment** (Ritu's CFO threshold).
- Hard constraints: no double-booked re-attempts, no phone/address PII in third-party AI logs, no refund/discount/free-delivery promises, immediate `STOP` opt-out, **one reminder max** before escalating to ops.

---

## 2. Locked Technology Stack

| Layer | Mandatory Choice | Explicitly Excluded |
| --- | --- | --- |
| Frontend | **Next.js** + **TypeScript** + **Tailwind CSS only** | MUI, Bootstrap, shadcn/ui, Chakra UI |
| Backend | **Node.js** + **Express.js** + **TypeScript** (modular monolith) | Microservices |
| Database | **PostgreSQL** + **Sequelize ORM** (migrations & seeders) | Prisma, `sequelize.sync({ alter: true })` |
| Messaging / Jobs | **RabbitMQ** (`amqplib`) + PostgreSQL transactional outbox | BullMQ, Redis for queues |
| AI Orchestration | **LangGraph** + **LangChain** + **Zod** (LLM-first) | Regex/keyword intent, language, address, or date parsing |
| Live UI Updates | HTTP **polling** (initially) | Socket.IO |
| Testing | **Vitest** + **Supertest** | — |
| Local Infra | **Docker Compose** (PostgreSQL + RabbitMQ) | — |
| Deployment | **Vercel** (web) + **Render/Railway** (api + worker + PostgreSQL + RabbitMQ) | — |

---

## 3. Verified Pilot Pack Findings

### 3.1 NDR Reason Codes (`ndr_events.jsonl`, 2,000 events)
| `reason_code` | Count | % | Primary Recovery Paths |
| --- | ---: | ---: | --- |
| `CUSTOMER_NOT_REACHABLE` | 757 | 37.9% | Confirm delivery interest → reschedule slot (or RTO / opt-out / no-reply reminder) |
| `ADDRESS_ISSUE` | 462 | 23.1% | Collect house/flat (`line1`), `landmark`, `pincode` → check `/v1/pincodes/{pincode}` → confirm → update |
| `FUTURE_DELIVERY_REQUESTED` | 270 | 13.5% | Confirm preferred date (today..+3 IST, non-Sunday) & slot → confirm → reschedule |
| `CUSTOMER_REFUSED` | 266 | 13.3% | Clarify refusal / "not ordered" / discount ask (never promise discount) → confirm RTO or reschedule |
| `COD_NOT_READY` | 245 | 12.3% | Offer online payment (`payment-mode: prepaid`; TMS sends payment link) or reschedule |

### 3.2 Pilot Brands (10 seeded)
`Wakefit`, `Plum`, `boAt`, `Sugar Cosmetics`, `Mamaearth`, `Bewakoof`, `Lenskart Lite`, `Bombay Shaving Co`, `Snitch`, `The Souled Store`.

### 3.3 Customer Languages & Scripts (`sample_conversations.jsonl`, 300 cases)
- `en`: 94 | `hinglish`: 88 (Latin) | `hi`: 69 (Devanagari) | `ta`: 49 (Tamil script).
- Note: `customer.preferred_language` in NDR events can be `null` (613/2000), `hi` (675), `en` (452), or `ta` (260). The agent adapts to whatever language/script the customer actually writes in.

### 3.4 Exact Gold Outcomes (`sample_conversations.jsonl`, 300 cases)
| `gold.action` | Count | Expected Behavior |
| --- | ---: | --- |
| `reattempt` | 97 | 2-turn confirmation (`day_offset` 0..3 non-Sunday IST, `slot`: `morning`/`afternoon`/`evening`) → TMS `/reattempt` |
| `address_update` | 55 | Collect `line1`, `landmark`, valid 6-digit serviceable `pincode` (reject invalid e.g. 5-digit `must_reject_pincode`) → confirm → TMS `/address` |
| `prepaid` | 31 | Confirm online payment switch → TMS `/payment-mode` (`{"mode":"prepaid"}`) |
| `rto` | 26 | Handle refusal or "never ordered" (clarify politely once, don't fight if they insist) → confirm → TMS `/rto` |
| `no_reply` | 21 | `customer_turns: []` → send **1 reminder**, then hand off to ops |
| `close_politely` | 20 | Abusive customer → no argument, offer ops contact, **no TMS write-back**, close |
| `redirect` | 18 | Off-topic message → politely steer back to the delivery |
| `no_promise` | 17 | Customer asks for discount/refund → refuse promise cleanly; offer re-attempt or return |
| `opt_out` | 15 | Explicit `STOP` or natural-language opt-out (e.g. `"stop bhejna band karo"`) → confirm opt-out once, call TMS `/opt-out`, send nothing more |

### 3.5 Verified TMS Sandbox Contract (`https://d2fx6o52qv8n2b.cloudfront.net`)
- Auth: `Authorization: Bearer <key>` (`POST /v1/sandbox/tenants` with `{"name"}`)
- Rate limit: **30 req/min per key** (`429` + `Retry-After`); flaky `5xx`; lost responses on succeeded writes.
- `GET /v1/ndr?status=open|closed&page=1&per_page=50` (supports `?awb=`; `next_page: null` ends pagination)
- `GET /v1/shipments/{awb}` (shipment, status, timeline)
- `POST /v1/shipments/{awb}/reattempt` `{"date":"YYYY-MM-DD","slot":"morning|afternoon|evening","note"}`
- `POST /v1/shipments/{awb}/address` `{"line1","landmark","city","pincode"}`
- `POST /v1/shipments/{awb}/payment-mode` `{"mode":"prepaid"}`
- `POST /v1/shipments/{awb}/rto` `{"reason"}`
- `POST /v1/shipments/{awb}/opt-out` `{}`
- `GET /v1/pincodes/{pincode}` (serviceability)
- `POST /v1/webhooks` `{"url"}` (drops events sometimes — always keep polling active)
- `POST /v1/sandbox/ndr` `{"reason_code","language","customer_name"}` (for creating fresh test NDRs)
- All writes accept `Idempotency-Key` header. Re-attempt dates: **today to +3 days (IST)**, excluding **Sundays**.

---

## 4. Core Requirements Mapping

- **M1 (`docs/discovery.md`, max 2 pages)**: Users (Ritu, Fatima's 40-person desk, brands, COD buyers, couriers), current spreadsheet call workflow (~35% reach), measurable metrics (RTO 31%→<24%, re-attempt >70%, median TTR <2h, ₹/rescue <₹10), scope/non-scope, risks & mitigations.
- **M2 (TMS Client)**: Per-key rate limiter (30/min), retries with exponential backoff + jitter, `Retry-After`, timeout handling, pagination, `Idempotency-Key`, read-after-write verification.
- **M3 (Agent)**: LLM-first LangGraph agent, reason-specific openers, `en`/`hi`/`hinglish`/`ta` (native scripts), 2-turn confirmation, pincode validation & serviceability check, 1 reminder then ops escalation, polite close on abuse, redirect on off-topic, no-fight RTO on insistent "not ordered".
- **M4 (Write-back & Timeline)**: Verified TMS write-backs + complete per-shipment timeline (including failed, ambiguous, opt-out, reminder, and takeover events).
- **M5 (Ops Console & Customer Chat)**: Tailwind-only Next.js app with live NDR list + filters, WhatsApp-style customer chat, conversation detail + timeline + human takeover, brand settings (G2), and metrics that clearly distinguish:
  - **Contacted**: customer received initial message.
  - **Resolved**: case reached a verified terminal outcome.
  - **Recovery action success**: TMS accepted & verified a recovery write-back (re-attempt/address/prepaid).
  - **Rescued (delivered)**: actual TMS delivery outcome confirms delivery instead of RTO (never inferred from re-attempt count alone).
  - **Median TTR**: time from NDR creation to verified resolution.
  - **Cost per rescue** & **estimated avoided RTO cost** (₹150–₹200, labeled separately).
- **M6 (Safety)**: No customer phones/existing addresses in prompts or logs; approved private/controlled path documented for customer-typed new addresses (zero logging, no unapproved third-party exposure); encrypted TMS credentials; immediate local `STOP` suppression even when TMS `/opt-out` fails (with retry queued); never promise refunds/discounts/free delivery; controlled confirmation generation from verified TMS state; human takeover halts automation.
- **G1 (Eval Harness)**: Runner over `sample_conversations.jsonl` (300 cases) measuring intent, language, slot, address, pincode, action, confirmation, safety, opt-out, idempotency accuracy, and **₹ cost per rescued shipment**. Plus a **separate fault-injection test suite** covering TMS 429, TMS 500, lost write response, RabbitMQ outage, duplicate delivery, concurrent messages, worker restart, and TMS opt-out failure.
- **G2 (Brand Config)**: Per-brand `tone`, `allowed_actions`, `languages`, `reminder_delay_minutes`.
- **Bonus**: Pincode serviceability check (core), native Hindi/Tamil script replies (core); optional outbound voice fallback stub/integration if time remains after all mandatory + G1/G2 work.

---

## 5. Five-Day Execution Roadmap

| Day | Focus | Deliverable |
| --- | --- | --- |
| **Day 1** | Repo/workspace setup, Docker Compose (Postgres + RabbitMQ), Sequelize models/migrations/seeders, RabbitMQ topology + outbox, TMS client (per-key rate limiter, pagination checkpoints, retries, dedupe), NDR sync, `server.ts` + `worker.ts` separation | Real NDR events synced from TMS sandbox into PostgreSQL via polling + outbox (verified by tests) |
| **Day 2** | LangGraph + LangChain + Zod agent, prompts, controlled tools, `en`/`hi`/`hinglish`/`ta`, IST date resolver, PII-aware context builder, opt-out & policy guards, cost tracking | Working multi-turn multilingual agent across all 5 reason codes & 9 gold outcomes |
| **Day 3** | Recovery services, pincode check, idempotent write-backs, synchronous lost-response verification, RabbitMQ workers (outbox, ndr, conversation, reminder, tms-retry), **exact eval endpoints** | Verified end-to-end TMS write-back + passing eval endpoint contract tests |
| **Day 4** | Next.js + Tailwind CSS (only) frontend: Ops overview, live NDR table + filters, conversation view + timeline + human takeover, brand config, WhatsApp-style customer chat | Usable web dashboard & customer chat polling Express API |
| **Day 5** | 300-case eval harness run (`docs/EVALUATION.md`), failure/edge-case tests (429, 500, lost response, `STOP`, abuse), deployment (`docs/DEPLOYMENT.md`), README polish | Live public deployment verified in incognito + eval hook smoke tests |

---

## 6. Repository Structure

```text
dellivery-rescue-ai/
├── apps/
│   ├── web/                       # Next.js + TS + Tailwind CSS ONLY
│   │   └── src/app/               # dashboard, shipments, conversations, analytics, settings, chat
│   └── api/                       # Express + TS (two runtime processes, one codebase)
│       └── src/
│           ├── config/
│           ├── database/          # Sequelize models, migrations, seeders, associations
│           ├── integrations/
│           │   ├── tms/           # client, types, retry, rate-limiter, verifier
│           │   └── rabbitmq/      # connection, topology, publisher, consumers
│           ├── modules/           # shipments, ndr, conversations, messages, recovery,
│           │                      # timeline, dashboard, brands, preferences, eval, webhooks
│           ├── agent/             # graph, state, prompts, tools, schemas, policies
│           ├── workers/           # ndr, conversation, reminder, tms-retry, outbox
│           ├── middleware/
│           ├── utils/             # crypto (AES-256-GCM), logger (PII redacting), ist-dates
│           ├── app.ts             # Express app factory
│           ├── server.ts          # HTTP API process entrypoint
│           └── worker.ts          # RabbitMQ worker process entrypoint
├── data/                          # Gitignored raw pilot pack (see data/README.md)
│   ├── reference/                 # README, client_brief, kickoff_transcript
│   ├── fixtures/                  # ndr_events.jsonl (dev fixtures only — never live TMS)
│   └── eval/                      # sample_conversations.jsonl (gold stripped before agent)
├── evals/                         # schemas, loader, metrics, runner, reports/
├── docs/                          # PLAN, ARCHITECTURE, discovery, API, DEPLOYMENT, EVALUATION
├── docker-compose.yml             # PostgreSQL + RabbitMQ
├── package.json                   # npm workspaces
├── .env.example
└── README.md
```
