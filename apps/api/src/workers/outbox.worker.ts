import { Op } from "sequelize";
import { getSequelize } from "../database/sequelize";
import { OutboxEvent } from "../database/models";
import { publishWithConfirm } from "../integrations/rabbitmq/connection";
import { logger } from "../utils/logger";

const MAX_OUTBOX_RETRIES = 10;

/**
 * Publishes pending outbox_events rows to RabbitMQ using publisher confirms.
 * Uses SELECT ... FOR UPDATE SKIP LOCKED so multiple workers cannot double-publish.
 */
export async function processOutboxBatch(batchSize = 25): Promise<{
  published: number;
  failed: number;
}> {
  const sequelize = getSequelize();
  let published = 0;
  let failed = 0;

  const events = await sequelize.transaction(async (transaction) => {
    return OutboxEvent.findAll({
      where: {
        status: "PENDING",
        retry_count: { [Op.lt]: MAX_OUTBOX_RETRIES },
      },
      order: [["created_at", "ASC"]],
      limit: batchSize,
      transaction,
      lock: transaction.LOCK.UPDATE,
      skipLocked: true,
    });
  });

  for (const event of events) {
    try {
      await publishWithConfirm(event.routing_key, event.payload, {
        messageId: event.id,
        headers: { "x-event-type": event.event_type },
      });
      await event.update({
        status: "PUBLISHED",
        published_at: new Date(),
        last_error: null,
      });
      published += 1;
    } catch (err) {
      const nextRetry = event.retry_count + 1;
      await event.update({
        retry_count: nextRetry,
        status: nextRetry >= MAX_OUTBOX_RETRIES ? "FAILED" : "PENDING",
        last_error: err instanceof Error ? err.message : String(err),
      });
      failed += 1;
      logger.warn("Failed to publish outbox event", {
        outboxId: event.id,
        routingKey: event.routing_key,
        retryCount: nextRetry,
      });
    }
  }

  return { published, failed };
}

export function startOutboxWorker(intervalMs = 2000): NodeJS.Timeout {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await processOutboxBatch(25);
    } catch (err) {
      logger.error("Outbox worker loop error", { err });
    } finally {
      running = false;
    }
  }, intervalMs);
  logger.info("Outbox publisher worker started", { intervalMs });
  return timer;
}
