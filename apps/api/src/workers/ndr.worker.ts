import type { ConfirmChannel } from "amqplib";
import { QUEUES } from "../integrations/rabbitmq/topology";
import { registerConsumer } from "../integrations/rabbitmq/consumer";
import { NdrEvent, Shipment } from "../database/models";
import { startConversationForNdr } from "../modules/conversations/conversation.service";
import { logger } from "../utils/logger";

export async function startNdrWorker(channel: ConfirmChannel): Promise<void> {
  await registerConsumer(channel, {
    queue: QUEUES.NDR_EVENTS,
    prefetch: 5,
    maxRetries: 3,
    handler: async (payload, msg) => {
      const ndrEventId = String(payload.ndr_event_id ?? "");
      const shipmentId = String(payload.shipment_id ?? "");
      if (!ndrEventId || !shipmentId) return;

      const [shipment, ndrEvent] = await Promise.all([
        Shipment.findByPk(shipmentId),
        NdrEvent.findByPk(ndrEventId),
      ]);
      if (!shipment || !ndrEvent) return;

      await startConversationForNdr({
        shipment,
        ndrEvent,
        channel: "web_chat",
      });

      logger.info("Processed ndr.events -> conversation initialized", {
        messageId: msg.properties.messageId,
        awb: shipment.awb,
        reasonCode: ndrEvent.reason_code,
      });
    },
  });
}
