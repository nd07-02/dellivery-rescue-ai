import type { ConfirmChannel } from "amqplib";
import { QUEUES } from "../integrations/rabbitmq/topology";
import { registerConsumer } from "../integrations/rabbitmq/consumer";
import { NdrEvent, Shipment } from "../database/models";
import { startConversationForNdr } from "../modules/conversations/conversation.service";
import { logger } from "../utils/logger";

export async function startConversationWorker(channel: ConfirmChannel): Promise<void> {
  await registerConsumer(channel, {
    queue: QUEUES.CONVERSATION_START,
    prefetch: 3,
    maxRetries: 3,
    handler: async (payload, msg) => {
      const shipmentId = String(payload.shipment_id ?? "");
      if (!shipmentId) return;
      const shipment = await Shipment.findByPk(shipmentId);
      if (!shipment) return;
      const ndrEvent = payload.ndr_event_id
        ? await NdrEvent.findByPk(String(payload.ndr_event_id))
        : null;
      await startConversationForNdr({ shipment, ndrEvent, channel: "web_chat" });
      logger.info("Processed conversation.start", {
        messageId: msg.properties.messageId,
        shipmentId,
      });
    },
  });
}
