import type { ConfirmChannel } from "amqplib";
import { QUEUES } from "../integrations/rabbitmq/topology";
import { registerConsumer } from "../integrations/rabbitmq/consumer";
import { logger } from "../utils/logger";

export async function startConversationWorker(channel: ConfirmChannel): Promise<void> {
  await registerConsumer(channel, {
    queue: QUEUES.CONVERSATION_START,
    prefetch: 3,
    maxRetries: 3,
    handler: async (payload, msg) => {
      logger.info("Consumed conversation.start message (agent wired on Day 2)", {
        messageId: msg.properties.messageId,
        shipmentId: payload.shipment_id,
      });
    },
  });
}
