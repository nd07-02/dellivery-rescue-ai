import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { z } from "zod";
import { getEnv } from "./config/env";
import {
  Brand,
  Conversation,
  NdrEvent,
  RecoveryAction,
  Shipment,
  ShipmentTimeline,
  TmsCredential,
} from "./database/models";
import { TmsNdrEventSchema } from "./integrations/tms/tms.types";
import {
  ingestNdrEvent,
  syncNdrEventsForCredential,
  upsertTmsCredential,
} from "./modules/ndr/ndr-sync.service";
import {
  getConversationDetails,
  listConversationsForDashboard,
  processCustomerMessage,
  sendHumanOpsReply,
  setHumanTakeover,
  startConversationForNdr,
} from "./modules/conversations/conversation.service";
import { getDashboardOverview } from "./modules/dashboard/dashboard.service";
import { createEvalRouter } from "./modules/eval/eval.routes";
import { logger } from "./utils/logger";

export interface AppDependencies {
  enableEvalEndpoints?: boolean;
  evalRouterOptions?: Parameters<typeof createEvalRouter>[0];
}

const UpdateBrandSchema = z.object({
  tone: z.string().min(1).max(40).optional(),
  allowed_actions: z
    .array(z.enum(["reattempt", "address_update", "prepaid", "rto", "opt_out"]))
    .min(1)
    .optional(),
  languages: z.array(z.enum(["en", "hinglish", "hi", "ta"])).min(1).optional(),
  reminder_delay_seconds: z.number().int().min(10).max(86400).optional(),
  is_active: z.boolean().optional(),
});

export function createApp(deps: AppDependencies = {}) {
  const env = getEnv();
  const app = express();
  const evalEnabled = deps.enableEvalEndpoints ?? env.ENABLE_EVAL_ENDPOINTS;

  app.use(helmet());
  app.use(cors({ origin: env.WEB_URL, credentials: true }));
  app.use(express.json({ limit: "1mb" }));

  // Health endpoint
  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", service: "dellivery-rescue-api" });
  });

  // Mandatory automated evaluation endpoints (strictly flag-gated)
  if (evalEnabled) {
    app.use("/api/eval", createEvalRouter(deps.evalRouterOptions));
  } else {
    app.use("/api/eval", (_req: Request, res: Response) => {
      res.status(404).json({ error: "Evaluation endpoints are disabled" });
    });
  }

  // Dashboard metrics (separating recovery_action_success vs rescued_delivered)
  app.get(
    "/api/dashboard/overview",
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const overview = await getDashboardOverview();
        res.json({ data: overview });
      } catch (err) {
        next(err);
      }
    }
  );

  // Brands (G2 config)
  app.get("/api/brands", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const brands = await Brand.findAll({ order: [["name", "ASC"]] });
      res.json({ data: brands });
    } catch (err) {
      next(err);
    }
  });

  app.patch(
    "/api/brands/:id",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = UpdateBrandSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: "Invalid brand config payload" });
          return;
        }
        const brand = await Brand.findByPk(String(req.params.id));
        if (!brand) {
          res.status(404).json({ error: "Brand not found" });
          return;
        }
        await brand.update(parsed.data);
        res.json({ data: brand });
      } catch (err) {
        next(err);
      }
    }
  );

  // NDR endpoints
  app.get("/api/ndr", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { reason_code, status, page = "1", per_page = "50" } = req.query;
      const limit = Math.min(100, Math.max(1, Number(per_page) || 50));
      const offset = (Math.max(1, Number(page) || 1) - 1) * limit;

      const where: Record<string, unknown> = {};
      if (typeof reason_code === "string" && reason_code) where.reason_code = reason_code;
      if (typeof status === "string" && status) where.status = status;

      const { rows, count } = await NdrEvent.findAndCountAll({
        where,
        include: [
          {
            model: Shipment,
            as: "shipment",
            attributes: ["id", "awb", "status", "city", "pincode", "payment_mode", "cod_amount", "opted_out", "brand_id"],
            include: [{ model: Brand, as: "brand", attributes: ["id", "name", "slug"] }],
          },
        ],
        order: [["attempted_at", "DESC"]],
        limit,
        offset,
      });

      res.json({
        data: rows,
        total: count,
        page: Math.max(1, Number(page) || 1),
        per_page: limit,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/ndr/sync", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const apiKey = env.TMS_API_KEY;
      if (!apiKey) {
        res.status(400).json({ error: "TMS_API_KEY is not configured" });
        return;
      }
      const cred = await upsertTmsCredential({
        tenantName: env.TMS_TENANT_NAME,
        apiKey,
        isDefault: true,
      });
      const maxPages = Math.min(50, Math.max(1, Number(req.body?.max_pages ?? 2)));
      const result = await syncNdrEventsForCredential(cred, {
        perPage: env.TMS_POLL_PER_PAGE,
        maxPages,
      });
      res.json({ ok: true, result });
    } catch (err) {
      next(err);
    }
  });

  // Shipments & timelines
  app.get("/api/shipments", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const shipments = await Shipment.findAll({
        attributes: { exclude: ["customer_phone_enc", "address_enc"] },
        include: [{ model: Brand, as: "brand", attributes: ["id", "name", "slug"] }],
        order: [["updated_at", "DESC"]],
        limit: 100,
      });
      res.json({ data: shipments });
    } catch (err) {
      next(err);
    }
  });

  app.get(
    "/api/shipments/:awb",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const shipment = await Shipment.findOne({
          where: { awb: String(req.params.awb) },
          attributes: { exclude: ["customer_phone_enc", "address_enc"] },
          include: [
            { model: Brand, as: "brand", attributes: ["id", "name", "slug", "tone"] },
            { model: NdrEvent, as: "ndrEvents" },
          ],
        });
        if (!shipment) {
          res.status(404).json({ error: "Shipment not found" });
          return;
        }
        res.json({ data: shipment });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    "/api/shipments/:awb/timeline",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const shipment = await Shipment.findOne({
          where: { awb: String(req.params.awb) },
          attributes: ["id", "awb"],
        });
        if (!shipment) {
          res.status(404).json({ error: "Shipment not found" });
          return;
        }
        const events = await ShipmentTimeline.findAll({
          where: { shipment_id: shipment.id },
          order: [["occurred_at", "ASC"]],
        });
        res.json({ awb: shipment.awb, data: events });
      } catch (err) {
        next(err);
      }
    }
  );

  // Recovery status per AWB
  app.get(
    "/api/recovery/:awb/status",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const shipment = await Shipment.findOne({
          where: { awb: String(req.params.awb) },
          attributes: ["id", "awb", "status", "payment_mode", "opted_out", "delivered_at", "rto_confirmed_at"],
        });
        if (!shipment) {
          res.status(404).json({ error: "Shipment not found" });
          return;
        }
        const actions = await RecoveryAction.findAll({
          where: { shipment_id: shipment.id },
          order: [["created_at", "DESC"]],
        });
        res.json({ shipment, actions });
      } catch (err) {
        next(err);
      }
    }
  );

  // Conversations & human takeover
  app.get(
    "/api/conversations",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await listConversationsForDashboard({
          status: typeof req.query.status === "string" ? req.query.status : undefined,
          language:
            typeof req.query.language === "string" ? req.query.language : undefined,
          human_takeover:
            typeof req.query.human_takeover === "string"
              ? req.query.human_takeover
              : undefined,
        });
        res.json({ data });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    "/api/conversations/start",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const awb = String(req.body?.awb ?? "").trim();
        if (!awb) {
          res.status(400).json({ error: "awb is required" });
          return;
        }
        const shipment = await Shipment.findOne({ where: { awb } });
        if (!shipment) {
          res.status(404).json({ error: "Shipment not found" });
          return;
        }
        const ndrEvent = await NdrEvent.findOne({
          where: { shipment_id: shipment.id },
          order: [["attempted_at", "DESC"]],
        });
        const { conversation, initialMessages } = await startConversationForNdr({
          shipment,
          ndrEvent,
          channel: "web_chat",
        });
        res.status(200).json({
          conversation_id: conversation.id,
          messages: initialMessages,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    "/api/conversations/:id",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const detail = await getConversationDetails(String(req.params.id));
        if (!detail) {
          res.status(404).json({ error: "Conversation not found" });
          return;
        }
        res.json({ data: detail });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    "/api/conversations/:id/messages",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const text = String(req.body?.text ?? "").trim();
        if (!text) {
          res.status(400).json({ error: "text is required" });
          return;
        }
        const result = await processCustomerMessage({
          conversationId: String(req.params.id),
          text,
        });
        res.json({
          conversation_id: result.conversation.id,
          status: result.conversation.status,
          outcome: result.outcome,
          messages: result.messages,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    "/api/conversations/:id/takeover",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const enabled =
          typeof req.body?.enabled === "boolean" ? req.body.enabled : true;
        const conversation = await setHumanTakeover(String(req.params.id), enabled);
        res.json({ data: conversation });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    "/api/conversations/:id/reply",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const text = String(req.body?.text ?? "").trim();
        if (!text) {
          res.status(400).json({ error: "text is required" });
          return;
        }
        const msg = await sendHumanOpsReply(String(req.params.id), text);
        res.status(201).json({ data: { id: msg.id, sender: msg.sender, text: msg.display_text, created_at: msg.created_at } });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    "/api/conversations/:id/resolve",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const conv = await Conversation.findByPk(String(req.params.id));
        if (!conv) {
          res.status(404).json({ error: "Conversation not found" });
          return;
        }
        await conv.update({
          status: "resolved",
          human_takeover: false,
          resolved_at: new Date(),
        });
        await ShipmentTimeline.create({
          shipment_id: conv.shipment_id,
          event_type: "ops.resolved",
          actor: "ops",
          summary: "Operator marked conversation resolved",
          metadata: { conversation_id: conv.id },
        });
        res.json({ data: conv });
      } catch (err) {
        next(err);
      }
    }
  );

  // Best-effort TMS webhook (always paired with checkpointed polling)
  app.post(
    "/api/webhooks/tms/ndr",
    async (req: Request, res: Response, next: NextFunction) => {
      if (!env.ENABLE_TMS_WEBHOOKS) {
        res.status(404).json({ error: "Webhooks disabled" });
        return;
      }
      try {
        if (env.TMS_WEBHOOK_SECRET) {
          const provided = req.header("x-webhook-secret");
          if (provided !== env.TMS_WEBHOOK_SECRET) {
            res.status(401).json({ error: "Invalid webhook secret" });
            return;
          }
        }
        const parsed = TmsNdrEventSchema.safeParse(req.body?.data ?? req.body);
        if (!parsed.success) {
          res.status(400).json({ error: "Invalid NDR webhook payload" });
          return;
        }
        const cred = await TmsCredential.findOne({ where: { is_default: true } });
        if (!cred) {
          res.status(503).json({ error: "Default TMS credential not initialized" });
          return;
        }
        const result = await ingestNdrEvent(cred.id, parsed.data, "webhook");
        res.status(202).json({
          accepted: true,
          deduplicated: !result.created,
          ndr_event_id: result.ndrEvent.id,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Global error handler (never leaks secrets or raw payloads)
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logger.error("Unhandled HTTP error", { err });
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
