import type { ConfirmChannel, ConsumeMessage } from "amqplib";
import { logger } from "../../utils/logger";

export interface ConsumerOptions {
  queue: string;
  prefetch?: number;
  maxRetries?: number;
  handler: (payload: Record<string, unknown>, msg: ConsumeMessage) => Promise<void>;
}

/**
 * Reliable manual-ack consumer wrapper.
 * On failure, retries up to maxRetries before dead-lettering via nack(requeue=false).
 */
export async function registerConsumer(
  channel: ConfirmChannel,
  options: ConsumerOptions
): Promise<void> {
  const { queue, prefetch = 5, maxRetries = 3, handler } = options;
  await channel.prefetch(prefetch);

  await channel.consume(
    queue,
    async (msg) => {
      if (!msg) return;
      const attempt = Number(msg.properties.headers?.["x-retry-count"] ?? 0);

      try {
        const payload = JSON.parse(msg.content.toString("utf8")) as Record<string, unknown>;
        await handler(payload, msg);
        channel.ack(msg);
      } catch (err) {
        logger.error("RabbitMQ consumer error", {
          queue,
          attempt,
          messageId: msg.properties.messageId,
          err,
        });

        if (attempt < maxRetries) {
          channel.sendToQueue(queue, msg.content, {
            persistent: true,
            contentType: "application/json",
            messageId: msg.properties.messageId,
            headers: {
              ...(msg.properties.headers ?? {}),
              "x-retry-count": attempt + 1,
            },
          });
          channel.ack(msg);
        } else {
          // Dead-letter via configured x-dead-letter-exchange
          channel.nack(msg, false, false);
        }
      }
    },
    { noAck: false }
  );

  logger.info("RabbitMQ consumer registered", { queue, prefetch, maxRetries });
}
