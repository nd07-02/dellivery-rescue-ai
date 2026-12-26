# Dellivery RescueAI — API Reference

Base URL (local): `http://localhost:4000`

---

## 1. Mandatory Evaluation Endpoints

Enabled only when `ENABLE_EVAL_ENDPOINTS=true` (returns `404` when false).

### `POST /api/eval/conversations`
Starts a recovery conversation using the **evaluator-supplied** `tms_api_key` (never substituted with the deployment default key).

Request:
```json
{
  "awb": "DLV123456",
  "tms_api_key": "sandbox-evaluator-key"
}
```

Response (`200 OK`):
```json
{
  "conversation_id": "uuid",
  "messages": [
    { "text": "Hi! We couldn't reach you while delivering your ..." }
  ]
}
```

### `POST /api/eval/conversations/:id/messages`
Delivers one customer turn and **waits synchronously** until the LangGraph agent, policy validation, TMS write-back, and lost-response verification finish.

Request:
```json
{ "text": "Please deliver tomorrow evening" }
```

Response (`200 OK`):
```json
{
  "messages": [
    { "text": "Please confirm: reschedule delivery for 2026-12-25 (evening slot)..." }
  ]
}
```

---

## 2. Operations & Platform Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health check |
| `GET` | `/api/dashboard/overview` | Metrics separating `recovery_action_success` vs `rescued_delivered`, TTR, ₹ cost, avoided RTO |
| `GET` | `/api/ndr?reason_code=&status=&page=1&per_page=50` | Paginated, filtered NDR queue |
| `POST` | `/api/ndr/sync` | Trigger checkpointed TMS sync (`{ "max_pages": 2 }`) |
| `GET` | `/api/shipments` | List synced shipments (encrypted PII excluded) |
| `GET` | `/api/shipments/:awb` | Shipment detail + NDR events |
| `GET` | `/api/shipments/:awb/timeline` | Chronological per-shipment event timeline |
| `GET` | `/api/recovery/:awb/status` | Shipment recovery status + TMS write-back attempts & idempotency keys |
| `GET` | `/api/conversations?status=&language=&human_takeover=` | List conversations with filters |
| `POST` | `/api/conversations/start` | Start/resume web chat for `{ "awb" }` |
| `GET` | `/api/conversations/:id` | Conversation thread, shipment context, and timeline |
| `POST` | `/api/conversations/:id/messages` | Send customer message (`{ "text" }`) |
| `POST` | `/api/conversations/:id/takeover` | Toggle human takeover (`{ "enabled": true\|false }`) |
| `POST` | `/api/conversations/:id/reply` | Send operator reply (`{ "text" }`) |
| `POST` | `/api/conversations/:id/resolve` | Mark conversation resolved |
| `GET` | `/api/brands` | List brand configs (G2) |
| `PATCH` | `/api/brands/:id` | Update brand `tone`, `allowed_actions`, `languages`, `reminder_delay_seconds`, `is_active` |
| `POST` | `/api/webhooks/tms/ndr` | Deduplicated TMS webhook (`x-webhook-secret` verified if configured) |
