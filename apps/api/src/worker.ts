import { getEnv } from "./config/env";
import { closeDatabase, connectDatabase } from "./database/sequelize";
import { initModels, TmsCredential } from "./database/models";
import { closeRabbitMQ, connectRabbitMQ } from "./integrations/rabbitmq/connection";
import {
  syncNdrEventsForCredential,
  upsertTmsCredential,
} from "./modules/ndr/ndr-sync.service";
import { enqueueDueScheduledJobs } from "./modules/conversations/conversation.service";
import { startOutboxWorker } from "./workers/outbox.worker";
import { startNdrWorker } from "./workers/ndr.worker";
import { startConversationWorker } from "./workers/conversation.worker";
import { startReminderWorker } from "./workers/reminder.worker";
import { startTmsRetryWorker } from "./workers/tms-retry.worker";
import { logger } from "./utils/logger";

async function bootstrapWorker(): Promise<void> {
  const env = getEnv();
  await connectDatabase();
  initModels();

  // Ensure default TMS credential is registered (if configured)
  if (env.TMS_API_KEY) {
    await upsertTmsCredential({
      tenantName: env.TMS_TENANT_NAME,
      apiKey: env.TMS_API_KEY,
      isDefault: true,
    });
  }

  const { channel } = await connectRabbitMQ();
  await startNdrWorker(channel);
  await startConversationWorker(channel);
  await startReminderWorker(channel);
  await startTmsRetryWorker(channel);

  const outboxTimer = startOutboxWorker(2000);

  // Scheduled reminder/escalation dispatcher -> pushes due jobs into outbox_events
  let dispatchingJobs = false;
  const schedulerTimer = setInterval(async () => {
    if (dispatchingJobs) return;
    dispatchingJobs = true;
    try {
      await enqueueDueScheduledJobs(20);
    } catch (err) {
      logger.error("Scheduled jobs dispatcher error", { err });
    } finally {
      dispatchingJobs = false;
    }
  }, 5000);

  // Checkpointed TMS polling loop (primary ingestion alongside optional webhook)
  let polling = false;
  const pollTimer = setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      const creds = await TmsCredential.findAll({ where: { is_default: true } });
      for (const cred of creds) {
        await syncNdrEventsForCredential(cred, {
          perPage: env.TMS_POLL_PER_PAGE,
          maxPages: 5,
        });
      }
    } catch (err) {
      logger.error("TMS poll cycle failed", { err });
    } finally {
      polling = false;
    }
  }, env.TMS_POLL_INTERVAL_MS);

  logger.info("Dellivery RescueAI worker process running", {
    pollIntervalMs: env.TMS_POLL_INTERVAL_MS,
  });

  const shutdown = async (signal: string) => {
    logger.info("Shutting down worker process", { signal });
    clearInterval(outboxTimer);
    clearInterval(schedulerTimer);
    clearInterval(pollTimer);
    await closeRabbitMQ();
    await closeDatabase();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

bootstrapWorker().catch((err) => {
  logger.error("Fatal worker startup error", { err });
  process.exit(1);
});
