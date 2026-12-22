import type { Sequelize } from "sequelize";
import { getSequelize } from "../sequelize";
import {
  Brand,
  NdrEvent,
  Shipment,
  TmsCredential,
  initBrandModel,
  initNdrEventModel,
  initShipmentModel,
  initTmsCredentialModel,
} from "./core.models";
import {
  Conversation,
  Message,
  RecoveryAction,
  ShipmentTimeline,
  initConversationModel,
  initMessageModel,
  initRecoveryActionModel,
  initShipmentTimelineModel,
} from "./conversation.models";
import {
  CustomerPreference,
  OutboxEvent,
  ScheduledJob,
  initCustomerPreferenceModel,
  initOutboxEventModel,
  initScheduledJobModel,
} from "./ops.models";

let initialized = false;

export function initModels(sequelize: Sequelize = getSequelize()) {
  if (initialized) {
    return {
      Brand,
      TmsCredential,
      Shipment,
      NdrEvent,
      Conversation,
      Message,
      RecoveryAction,
      ShipmentTimeline,
      ScheduledJob,
      OutboxEvent,
      CustomerPreference,
    };
  }

  initBrandModel(sequelize);
  initTmsCredentialModel(sequelize);
  initShipmentModel(sequelize);
  initNdrEventModel(sequelize);
  initConversationModel(sequelize);
  initMessageModel(sequelize);
  initRecoveryActionModel(sequelize);
  initShipmentTimelineModel(sequelize);
  initScheduledJobModel(sequelize);
  initOutboxEventModel(sequelize);
  initCustomerPreferenceModel(sequelize);

  // Associations
  Brand.hasMany(Shipment, { foreignKey: "brand_id", as: "shipments" });
  Shipment.belongsTo(Brand, { foreignKey: "brand_id", as: "brand" });

  TmsCredential.hasMany(Shipment, { foreignKey: "tms_credential_id", as: "shipments" });
  Shipment.belongsTo(TmsCredential, { foreignKey: "tms_credential_id", as: "credential" });

  Shipment.hasMany(NdrEvent, { foreignKey: "shipment_id", as: "ndrEvents" });
  NdrEvent.belongsTo(Shipment, { foreignKey: "shipment_id", as: "shipment" });

  Shipment.hasMany(Conversation, { foreignKey: "shipment_id", as: "conversations" });
  Conversation.belongsTo(Shipment, { foreignKey: "shipment_id", as: "shipment" });

  NdrEvent.hasMany(Conversation, { foreignKey: "ndr_event_id", as: "conversations" });
  Conversation.belongsTo(NdrEvent, { foreignKey: "ndr_event_id", as: "ndrEvent" });

  Conversation.hasMany(Message, { foreignKey: "conversation_id", as: "messages" });
  Message.belongsTo(Conversation, { foreignKey: "conversation_id", as: "conversation" });

  Shipment.hasMany(RecoveryAction, { foreignKey: "shipment_id", as: "recoveryActions" });
  RecoveryAction.belongsTo(Shipment, { foreignKey: "shipment_id", as: "shipment" });

  Conversation.hasMany(RecoveryAction, { foreignKey: "conversation_id", as: "recoveryActions" });
  RecoveryAction.belongsTo(Conversation, { foreignKey: "conversation_id", as: "conversation" });

  Shipment.hasMany(ShipmentTimeline, { foreignKey: "shipment_id", as: "timelines" });
  ShipmentTimeline.belongsTo(Shipment, { foreignKey: "shipment_id", as: "shipment" });

  Conversation.hasMany(ScheduledJob, { foreignKey: "conversation_id", as: "scheduledJobs" });
  ScheduledJob.belongsTo(Conversation, { foreignKey: "conversation_id", as: "conversation" });

  initialized = true;
  return {
    Brand,
    TmsCredential,
    Shipment,
    NdrEvent,
    Conversation,
    Message,
    RecoveryAction,
    ShipmentTimeline,
    ScheduledJob,
    OutboxEvent,
    CustomerPreference,
  };
}

export {
  Brand,
  TmsCredential,
  Shipment,
  NdrEvent,
  Conversation,
  Message,
  RecoveryAction,
  ShipmentTimeline,
  ScheduledJob,
  OutboxEvent,
  CustomerPreference,
};
