# Dellivery RescueAI — Discovery & Scoping Note

## 1. Context & Problem
Dellivery handles last-mile COD delivery for **2,000 D2C brands**. Roughly **18%** of COD shipments fail on the first attempt (`NDR`), generating returns-to-origin (`RTO`) that cost brands **₹150–₹200** in two-way freight. Currently, a **40-person NDR desk in Gurugram** calls customers manually from a spreadsheet, reaching only **~35%** of customers — often after the courier has already marked the shipment for return. Brands are churning over high RTO rates.

## 2. Users & Stakeholders
- **Ritu Malhotra (Head of Last-Mile Ops):** Owns RTO reduction, SLA, and unit economics (`< ₹10` per rescued shipment).
- **Fatima (NDR Desk Lead) & 40-person Desk:** Handle escalations, abusive/disputed orders, non-responders, and live human takeovers.
- **Karan (TMS Engineer):** Maintains the rate-limited legacy TMS (`30 req/min/key`, flaky `5xx`, dropped webhooks, `Idempotency-Key` deduplication).
- **D2C Brands (10 pilot brands, e.g., Wakefit, boAt, Plum, Bewakoof, Snitch):** Care about RTO rate, brand tone, and zero unauthorized discount/refund promises.
- **COD Customers:** Communicate in English, Hinglish (Roman), Hindi (Devanagari), and Tamil (native script).
- **Couriers / Delivery Partners:** Penalized on duplicate re-attempt bookings; rely on accurate slots, house numbers, landmarks, and serviceable pincodes.

## 3. Today's Process vs. Target Pilot Flow
**Today:** Courier logs failed attempt → NDR lands in TMS → exported to spreadsheet → manual phone calls (~35% reach) → delayed manual TMS updates → high RTO (31% on pilot brands).

**Pilot:** TMS poll (with webhook acceleration & dedupe) → outbound chat within **30 minutes** in customer's language → LLM-first agent resolves 5 NDR types (`CUSTOMER_NOT_REACHABLE`, `ADDRESS_ISSUE`, `FUTURE_DELIVERY_REQUESTED`, `CUSTOMER_REFUSED`, `COD_NOT_READY`) → deterministic validation (IST non-Sunday slots, pincode serviceability, 2-turn confirmation) → idempotent TMS write-back with read-after-write verification → ops console with live human takeover.

## 4. Success Metrics
- **Primary 4-week pilot targets:**
  - Pilot brand RTO rate: **31% → <24%**
  - Re-attempt delivery success rate: **>70%**
  - Median time to resolve (NDR → verified outcome): **<2 hours**
  - Customer contact latency: **<30 minutes**
- **Operational & safety metrics:** Contact rate, resolution rate, **recovery action success** (TMS-verified reschedule/address/prepaid) tracked *separately* from **actual rescued (delivered) %**, duplicate TMS write-backs (`0`), human takeover rate, opt-out compliance (`100%`), and **cost per rescued shipment (`< ₹10`)**.

## 5. Scope & Non-Scope
- **In Scope (5-day pilot):** Reliable TMS integration (polling checkpoints, 30/min per-key limiting, retries, idempotency, lost-response verification), transactional outbox + RabbitMQ workers, multilingual LLM-first agent (`en`/`hi`/`hinglish`/`ta`), pincode serviceability check, 1 reminder then ops escalation, immediate `STOP` opt-out, per-shipment timeline, Tailwind ops console + WhatsApp-style customer chat, human takeover, brand config, 300-case eval harness + fault-injection tests, exact automated eval hooks.
- **Out of Scope:** Full WhatsApp Business API onboarding, live payment gateway checkout (TMS sends prepaid link), issuing refunds/discounts/free delivery, full TMS replacement, outbound voice IVR (deferred bonus).

## 6. Key Risks & Mitigations
| Risk | Mitigation |
| --- | --- |
| Duplicate re-attempt bookings (courier penalty) | DB-level unique constraints, per-conversation lock, persisted `Idempotency-Key`, read-after-write verify on lost responses |
| Dropped TMS webhooks & flaky `5xx`/`429` | Primary checkpointed polling, `Retry-After` + exponential backoff/jitter, per-key rate limiter, RabbitMQ outbox + retries |
| Customer PII exposure (legal requirement) | Zero phones/existing stored addresses in prompts; PII-redacting logger; AES-256-GCM at rest; explicit `ADDRESS_EXTRACTION_MODE` for new addresses |
| Unauthorized refund/discount promises | Prompt policy + backend-controlled confirmation templates from verified TMS state + policy check on discount/refund turns |
| Spamming opted-out or silent customers | Immediate local `STOP` suppression even if TMS fails (retry queued); atomic `reminder_sent_at` enforcing max **1** reminder |
| Miscounting reschedules as rescues | Analytics distinguish verified recovery actions from actual TMS-confirmed deliveries |
