import type { ConfirmChannel } from "amqplib";
import { QUEUES } from "../integrations/rabbitmq/topology";
import { registerConsumer } from "../integrations/rabbitmq/consumer";
import { logger } from "../utils/logger";

export async function startTmsRetryWorker(channel: ConfirmChannel): Promise<void> {
  await registerConsumer(channel, {
    queue: QUEUES.TMS_RETRY,
    prefetch: 2,
    maxRetries: 5,
    handler: async (payload, msg) => {
      logger.info("Consumed tms.retry message (recovery executor wired on Day 3)", {
        messageId: msg.properties.messageId,
        recoveryActionId: payload.recovery_action_id,
      });
    },
  });
}
