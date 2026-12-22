import type { ConfirmChannel } from "amqplib";
import { QUEUES } from "../integrations/rabbitmq/topology";
import { registerConsumer } from "../integrations/rabbitmq/consumer";
import { logger } from "../utils/logger";

/**
 * Day 1 consumer skeleton: logs receipt and acknowledges idempotently.
 * Day 2 wires conversation.start initiation via LangGraph agent.
 */
export async function startNdrWorker(channel: ConfirmChannel): Promise<void> {
  await registerConsumer(channel, {
    queue: QUEUES.NDR_EVENTS,
    prefetch: 5,
    maxRetries: 3,
    handler: async (payload, msg) => {
      logger.info("Consumed ndr.events message", {
        messageId: msg.properties.messageId,
        ndrEventId: payload.ndr_event_id,
        awb: payload.awb,
        reasonCode: payload.reason_code,
      });
    },
  });
}
