import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { TmsClient } from "../../integrations/tms/tms.client";
import {
  ingestNdrEvent,
  upsertTmsCredential,
} from "../ndr/ndr-sync.service";
import {
  processCustomerMessage,
  startConversationForNdr,
} from "../conversations/conversation.service";
import { logger } from "../../utils/logger";

const StartEvalSchema = z.object({
  awb: z.string().min(1),
  tms_api_key: z.string().min(1),
});

const EvalMessageSchema = z.object({
  text: z.string().min(1),
});

/**
 * Mandatory automated evaluation endpoints (exact contract).
 * Mounted ONLY when ENABLE_EVAL_ENDPOINTS=true.
 */
export function createEvalRouter(options?: {
  createTmsClient?: (apiKey: string) => TmsClient;
  processMessage?: typeof processCustomerMessage;
}): Router {
  const router = Router();
  const buildClient =
    options?.createTmsClient ?? ((apiKey: string) => new TmsClient({ apiKey }));
  const runMessage = options?.processMessage ?? processCustomerMessage;

  // POST /api/eval/conversations
  router.post(
    "/conversations",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = StartEvalSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: "Expected { awb, tms_api_key }" });
          return;
        }

        const { awb, tms_api_key } = parsed.data;
        const client = buildClient(tms_api_key);

        // Always store & use the evaluator-supplied key (never substitute default tenant key)
        const cred = await upsertTmsCredential({
          tenantName: `eval-${awb}`,
          apiKey: tms_api_key,
          isDefault: false,
        });

        const [ndr, shipmentInfo] = await Promise.all([
          client.getNdrByAwb(awb, "high"),
          client.getShipment(awb, "high").catch(() => null),
        ]);

        if (!ndr && !shipmentInfo) {
          res.status(404).json({ error: `AWB ${awb} not found in TMS sandbox` });
          return;
        }

        const normalizedNdr = ndr ?? {
          ndr_id: `EVAL_NDR_${awb}`,
          awb,
          brand: String(shipmentInfo?.brand ?? "Unknown"),
          reason_code: String(shipmentInfo?.reason_code ?? "CUSTOMER_NOT_REACHABLE"),
          courier_remark: null,
          attempt_no: 1,
          attempted_at: new Date().toISOString(),
          payment_mode: String(shipmentInfo?.payment_mode ?? "COD"),
          cod_amount: Number(shipmentInfo?.cod_amount ?? 0),
          address: shipmentInfo?.address,
          items: [],
        };

        const { shipment, ndrEvent } = await ingestNdrEvent(
          cred.id,
          normalizedNdr,
          "eval"
        );

        const { conversation, initialMessages } = await startConversationForNdr({
          shipment,
          ndrEvent,
          channel: "eval",
        });

        logger.info("Started eval conversation", {
          conversationId: conversation.id,
          awb,
          reasonCode: ndrEvent.reason_code,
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

  // POST /api/eval/conversations/:id/messages
  router.post(
    "/conversations/:id/messages",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = EvalMessageSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: "Expected { text }" });
          return;
        }

        const result = await runMessage({
          conversationId: String(req.params.id),
          text: parsed.data.text,
        });

        // Synchronous response AFTER agent reasoning + TMS write-back + verification
        res.status(200).json({
          messages: result.messages,
        });
      } catch (err) {
        if (err instanceof Error && err.message === "Conversation not found") {
          res.status(404).json({ error: "Conversation not found" });
          return;
        }
        next(err);
      }
    }
  );

  return router;
}
