import type { ConfirmChannel } from "amqplib";
import { QUEUES } from "../integrations/rabbitmq/topology";
import { registerConsumer } from "../integrations/rabbitmq/consumer";
import {
  escalateNoReplyIfSilent,
  sendReminderIfEligible,
} from "../modules/conversations/conversation.service";
import { ScheduledJob } from "../database/models";
import { logger } from "../utils/logger";

export async function startReminderWorker(channel: ConfirmChannel): Promise<void> {
  await registerConsumer(channel, {
    queue: QUEUES.CONVERSATION_REMINDERS,
    prefetch: 3,
    maxRetries: 3,
    handler: async (payload, msg) => {
      const conversationId = String(payload.conversation_id ?? "");
      const jobType = String(payload.job_type ?? "send_reminder");
      const jobId = payload.scheduled_job_id ? String(payload.scheduled_job_id) : null;
      if (!conversationId) return;

      if (jobType === "escalate_no_reply") {
        await escalateNoReplyIfSilent(conversationId);
        if (jobId) {
          await ScheduledJob.update({ status: "COMPLETED" }, { where: { id: jobId } });
        }
      } else {
        await sendReminderIfEligible(conversationId);
      }

      logger.info("Processed conversation.reminders", {
        messageId: msg.properties.messageId,
        conversationId,
        jobType,
      });
    },
  });
}
