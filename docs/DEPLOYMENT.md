# Dellivery RescueAI — Deployment Guide

Deploy **three runtime pieces** from this repository (modular monolith, **separate** API & worker processes):

1. **`apps/web`** → **Vercel** (Next.js 15 + Tailwind CSS)
2. **`apps/api` (`node apps/api/dist/server.js`)** → **Render / Railway** Web Service
3. **`apps/api` (`node apps/api/dist/worker.js`)** → **Render / Railway** Background Worker

Managed services required:
- **PostgreSQL 16** (Render Postgres / Neon / Supabase / Railway)
- **RabbitMQ 3.13** (CloudAMQP / Railway RabbitMQ)

---

## Step 1 — Provision Database & RabbitMQ
1. Create a PostgreSQL instance and copy its `DATABASE_URL`.
2. Create a RabbitMQ instance and copy its `AMQP` connection string (`RABBITMQ_URL`).
3. Generate an encryption key:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. Create a TMS sandbox tenant key (or use your existing key):
   ```bash
   curl -X POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants \
     -H "Content-Type: application/json" \
     -d '{"name":"Dellivery RescueAI"}'
   ```

---

## Step 2 — Deploy API & Worker (Render Blueprint)
Use [render.yaml](../render.yaml) in the repository root. Fill all `sync: false` secrets in the Render dashboard:
- `DATABASE_URL`
- `RABBITMQ_URL`
- `ENCRYPTION_KEY` (identical on **both** API and worker!)
- `TMS_API_KEY`
- `WEB_URL` (your deployed Vercel URL)
- `LLM_PROVIDER` (`openai`, `openai_compatible`, `gemini`, or `anthropic`)
- `LLM_API_KEY`
- `LLM_MODEL`

Run migrations and brand seeding once against the production DB:
```bash
DATABASE_URL="<prod_db_url>" npm run db:migrate
DATABASE_URL="<prod_db_url>" npm run db:seed
```

Verify API health:
```bash
curl https://<your-api-domain>/health
```

---

## Step 3 — Deploy Frontend (Vercel)
1. Import the public GitHub repo in Vercel.
2. Set **Root Directory** to `apps/web`.
3. Set environment variable:
   - `NEXT_PUBLIC_API_URL=https://<your-api-domain>`
4. Deploy. Update `WEB_URL` on Render to the exact Vercel URL so CORS allows dashboard calls.

---

## Step 4 — Post-Deploy Smoke Tests (Incognito)
- [ ] Open `https://<your-web-domain>` in an incognito window → overview loads.
- [ ] Click **Sync TMS NDRs** → real sandbox NDRs appear in `/ndr`.
- [ ] Confirm RabbitMQ worker creates initial conversation & logs `Consumed ndr.events`.
- [ ] Test `POST /api/eval/conversations` with a fresh sandbox AWB + key.
- [ ] Test `POST /api/eval/conversations/:id/messages` in English/Hinglish/Hindi/Tamil.
- [ ] Verify `STOP` immediately opts out locally & stops future messages.
