import type { ConfirmChannel } from "amqplib";
import { QUEUES } from "../integrations/rabbitmq/topology";
import { registerConsumer } from "../integrations/rabbitmq/consumer";
import { logger } from "../utils/logger";

export async function startReminderWorker(channel: ConfirmChannel): Promise<void> {
  await registerConsumer(channel, {
    queue: QUEUES.CONVERSATION_REMINDERS,
    prefetch: 3,
    maxRetries: 3,
    handler: async (payload, msg) => {
      logger.info("Consumed conversation.reminders message (wired on Day 2/3)", {
        messageId: msg.properties.messageId,
        conversationId: payload.conversation_id,
      });
    },
  });
}
