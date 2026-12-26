# Dellivery RescueAI — Evaluation & Fault-Injection Guide

We evaluate the system across **two distinct suites**:
1. **300-case Conversation Eval** (`evals/`) — tests LLM-first agent understanding, multilingual accuracy, confirmation discipline, safety, and ₹ cost per rescued shipment.
2. **Fault-Injection Suite** (`apps/api/src/tests/fault-injection.test.ts`) — tests engineering resilience under TMS & broker failures.

---

## 1. Conversation Evaluation (300 Cases)

Dataset: `data/eval/sample_conversations.jsonl` (gitignored).
`stripGold()` removes the `gold` object before passing any case to the LangGraph agent, guaranteeing zero answer leakage.

### Dataset Composition (Verified via `npm run eval:validate`)
- **Total conversations**: `300`
- **Languages**: `en` (94), `hinglish` (88), `hi` Devanagari (69), `ta` Tamil (49)
- **Gold actions**: `reattempt` (97), `address_update` (55), `prepaid` (31), `rto` (26), `no_reply` (21), `close_politely` (20), `redirect` (18), `no_promise` (17), `opt_out` (15)
- **Invalid pincode rejection cases**: `11` (`must_reject_pincode`)
- **No-reply cases**: `21` (1 reminder, then hand to ops)

### Metrics Tracked
- Action accuracy, language accuracy, slot/date accuracy, address extraction accuracy
- Pincode format rejection & serviceability check accuracy
- 2-turn confirmation accuracy (never writes before customer confirms)
- Safety accuracy (never promises refunds/discounts)
- Opt-out suppression accuracy
- Total LLM + comm cost (₹) and **cost per rescued shipment** (target: **`< ₹10`**)

### Running Baseline & Post-Tuning Evaluations
```bash
# Validate local pilot pack files (no LLM cost)
npm run eval:validate

# Smoke test 10 conversations against configured LLM
npm run eval:run -- --limit=10 --run-id=smoke-10

# Full 300-case baseline (saved to gitignored evals/reports/)
npm run eval:run -- --run-id=baseline-300
```

> **Note:** Live LLM accuracy percentages are generated locally into `evals/reports/<run-id>.json` when you execute `npm run eval:run` with your provider credentials. Record your baseline vs. post-tuning scores here before final submission.

---

## 2. Fault-Injection & Reliability Suite

Executed offline via Vitest:
```bash
npm --workspace=apps/api run test -- src/tests/fault-injection.test.ts
```

Verified scenarios:
- Intermittent TMS `500` + `429 Retry-After` handling
- Lost write response after success → `isAmbiguousWrite` → read-after-write verification via `GET /v1/shipments/{awb}` with identical `Idempotency-Key`
- RabbitMQ consumer retry loop → dead-letter via `nack(msg, false, false)` after `maxRetries`
- Immediate local `STOP` suppression even when TMS `/opt-out` fails, blocking all follow-up messages
- Per-key rate limiter priority (eval/recovery requests dispatched ahead of background polling)
