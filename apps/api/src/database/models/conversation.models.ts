import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type CreationOptional,
  type Sequelize,
} from "sequelize";

export class Conversation extends Model<
  InferAttributes<Conversation>,
  InferCreationAttributes<Conversation>
> {
  declare id: CreationOptional<string>;
  declare shipment_id: string;
  declare ndr_event_id: CreationOptional<string | null>;
  declare tms_credential_id: string;
  declare channel: CreationOptional<"web_chat" | "eval">;
  declare status: CreationOptional<string>;
  declare language: CreationOptional<string>;
  declare script: CreationOptional<string>;
  declare pending_action: CreationOptional<Record<string, unknown> | null>;
  declare human_takeover: CreationOptional<boolean>;
  declare reminder_sent_at: CreationOptional<Date | null>;
  declare first_outbound_at: CreationOptional<Date | null>;
  declare resolved_at: CreationOptional<Date | null>;
  declare locked_until: CreationOptional<Date | null>;
  declare locked_by: CreationOptional<string | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initConversationModel(sequelize: Sequelize): typeof Conversation {
  Conversation.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      shipment_id: { type: DataTypes.UUID, allowNull: false },
      ndr_event_id: { type: DataTypes.UUID, allowNull: true },
      tms_credential_id: { type: DataTypes.UUID, allowNull: false },
      channel: { type: DataTypes.STRING(24), allowNull: false, defaultValue: "web_chat" },
      status: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "active" },
      language: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "en" },
      script: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "latin" },
      pending_action: { type: DataTypes.JSONB, allowNull: true },
      human_takeover: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      reminder_sent_at: { type: DataTypes.DATE, allowNull: true },
      first_outbound_at: { type: DataTypes.DATE, allowNull: true },
      resolved_at: { type: DataTypes.DATE, allowNull: true },
      locked_until: { type: DataTypes.DATE, allowNull: true },
      locked_by: { type: DataTypes.STRING(80), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "conversations", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return Conversation;
}

export class Message extends Model<
  InferAttributes<Message>,
  InferCreationAttributes<Message>
> {
  declare id: CreationOptional<string>;
  declare conversation_id: string;
  declare sender: "customer" | "agent" | "human_ops" | "system";
  declare content_enc: string;
  declare display_text: string;
  declare structured_output: CreationOptional<Record<string, unknown> | null>;
  declare provider: CreationOptional<string | null>;
  declare model: CreationOptional<string | null>;
  declare input_tokens: CreationOptional<number | null>;
  declare output_tokens: CreationOptional<number | null>;
  declare cost_usd: CreationOptional<number | null>;
  declare cost_inr: CreationOptional<number | null>;
  declare comm_cost_inr: CreationOptional<number | null>;
  declare latency_ms: CreationOptional<number | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initMessageModel(sequelize: Sequelize): typeof Message {
  Message.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      conversation_id: { type: DataTypes.UUID, allowNull: false },
      sender: { type: DataTypes.STRING(24), allowNull: false },
      content_enc: { type: DataTypes.TEXT, allowNull: false },
      display_text: { type: DataTypes.TEXT, allowNull: false },
      structured_output: { type: DataTypes.JSONB, allowNull: true },
      provider: { type: DataTypes.STRING(40), allowNull: true },
      model: { type: DataTypes.STRING(80), allowNull: true },
      input_tokens: { type: DataTypes.INTEGER, allowNull: true },
      output_tokens: { type: DataTypes.INTEGER, allowNull: true },
      cost_usd: { type: DataTypes.DECIMAL(12, 6), allowNull: true },
      cost_inr: { type: DataTypes.DECIMAL(12, 4), allowNull: true },
      comm_cost_inr: { type: DataTypes.DECIMAL(12, 4), allowNull: true },
      latency_ms: { type: DataTypes.INTEGER, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "messages", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return Message;
}

export type RecoveryActionStatus =
  | "PENDING"
  | "IN_PROGRESS"
  | "UNKNOWN"
  | "VERIFIED"
  | "FAILED"
  | "REQUIRES_HUMAN";

export class RecoveryAction extends Model<
  InferAttributes<RecoveryAction>,
  InferCreationAttributes<RecoveryAction>
> {
  declare id: CreationOptional<string>;
  declare shipment_id: string;
  declare conversation_id: CreationOptional<string | null>;
  declare tms_credential_id: string;
  declare action_type: "reattempt" | "address_update" | "prepaid" | "rto" | "opt_out";
  declare idempotency_key: string;
  declare status: CreationOptional<RecoveryActionStatus>;
  declare request_payload: CreationOptional<Record<string, unknown>>;
  declare response_payload: CreationOptional<Record<string, unknown> | null>;
  declare attempts: CreationOptional<number>;
  declare last_error: CreationOptional<string | null>;
  declare verified_at: CreationOptional<Date | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initRecoveryActionModel(sequelize: Sequelize): typeof RecoveryAction {
  RecoveryAction.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      shipment_id: { type: DataTypes.UUID, allowNull: false },
      conversation_id: { type: DataTypes.UUID, allowNull: true },
      tms_credential_id: { type: DataTypes.UUID, allowNull: false },
      action_type: { type: DataTypes.STRING(32), allowNull: false },
      idempotency_key: { type: DataTypes.STRING(180), allowNull: false },
      status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: "PENDING" },
      request_payload: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      response_payload: { type: DataTypes.JSONB, allowNull: true },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      last_error: { type: DataTypes.TEXT, allowNull: true },
      verified_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "recovery_actions", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return RecoveryAction;
}

export class ShipmentTimeline extends Model<
  InferAttributes<ShipmentTimeline>,
  InferCreationAttributes<ShipmentTimeline>
> {
  declare id: CreationOptional<string>;
  declare shipment_id: string;
  declare event_type: string;
  declare actor: "system" | "agent" | "customer" | "ops" | "tms";
  declare summary: string;
  declare metadata: CreationOptional<Record<string, unknown>>;
  declare occurred_at: CreationOptional<Date>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initShipmentTimelineModel(sequelize: Sequelize): typeof ShipmentTimeline {
  ShipmentTimeline.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      shipment_id: { type: DataTypes.UUID, allowNull: false },
      event_type: { type: DataTypes.STRING(64), allowNull: false },
      actor: { type: DataTypes.STRING(32), allowNull: false },
      summary: { type: DataTypes.TEXT, allowNull: false },
      metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      occurred_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "shipment_timelines", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return ShipmentTimeline;
}
