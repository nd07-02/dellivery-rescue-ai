import type { ConfirmChannel } from "amqplib";
import { QUEUES } from "../integrations/rabbitmq/topology";
import { registerConsumer } from "../integrations/rabbitmq/consumer";
import { RecoveryAction, Shipment } from "../database/models";
import {
  executeIdempotentRecoveryAction,
  getTmsClientForCredentialId,
} from "../modules/recovery/recovery.service";
import { logger } from "../utils/logger";

export async function startTmsRetryWorker(channel: ConfirmChannel): Promise<void> {
  await registerConsumer(channel, {
    queue: QUEUES.TMS_RETRY,
    prefetch: 2,
    maxRetries: 5,
    handler: async (payload, msg) => {
      const actionId = String(payload.recovery_action_id ?? "");
      if (!actionId) return;

      const action = await RecoveryAction.findByPk(actionId);
      if (!action || action.status === "VERIFIED") {
        return;
      }

      const shipment = await Shipment.findByPk(action.shipment_id);
      if (!shipment) return;

      const tmsClient = await getTmsClientForCredentialId(action.tms_credential_id);
      const result = await executeIdempotentRecoveryAction({
        shipment,
        conversationId: action.conversation_id ?? null,
        actionType: action.action_type,
        payload: action.request_payload,
        tmsClient,
        existingAction: action,
        enqueueRetryOnFailure: false,
      });

      logger.info("Processed tms.retry action", {
        messageId: msg.properties.messageId,
        recoveryActionId: action.id,
        resultStatus: result.status,
      });

      if (result.status === "UNKNOWN" || result.status === "FAILED") {
        throw new Error(`TMS retry still unresolved (${result.status})`);
      }
    },
  });
}
