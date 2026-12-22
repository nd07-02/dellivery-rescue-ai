import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { getEnv } from "./config/env";
import {
  Brand,
  NdrEvent,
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
import { logger } from "./utils/logger";

export function createApp() {
  const env = getEnv();
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.WEB_URL, credentials: true }));
  app.use(express.json({ limit: "1mb" }));

  // Health endpoint
  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", service: "dellivery-rescue-api" });
  });

  // Brands (G2 foundation)
  app.get("/api/brands", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const brands = await Brand.findAll({ order: [["name", "ASC"]] });
      res.json({ data: brands });
    } catch (err) {
      next(err);
    }
  });

  // List NDR events with filters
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
        include: [{ model: Shipment, as: "shipment", attributes: ["id", "awb", "status", "city", "pincode", "payment_mode", "cod_amount", "opted_out"] }],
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

  // Trigger manual TMS NDR sync (uses default configured credential)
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

  // Shipment details & timeline
  app.get("/api/shipments", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const shipments = await Shipment.findAll({
        attributes: {
          exclude: ["customer_phone_enc", "address_enc"],
        },
        include: [{ model: Brand, as: "brand", attributes: ["id", "name", "slug"] }],
        order: [["updated_at", "DESC"]],
        limit: 100,
      });
      res.json({ data: shipments });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/shipments/:awb", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const shipment = await Shipment.findOne({
        where: { awb: req.params.awb },
        attributes: {
          exclude: ["customer_phone_enc", "address_enc"],
        },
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
  });

  app.get(
    "/api/shipments/:awb/timeline",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const shipment = await Shipment.findOne({
          where: { awb: req.params.awb },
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
