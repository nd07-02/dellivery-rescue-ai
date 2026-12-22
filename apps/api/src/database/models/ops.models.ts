import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type CreationOptional,
  type Sequelize,
} from "sequelize";

export class ScheduledJob extends Model<
  InferAttributes<ScheduledJob>,
  InferCreationAttributes<ScheduledJob>
> {
  declare id: CreationOptional<string>;
  declare conversation_id: CreationOptional<string | null>;
  declare job_type: string;
  declare dedupe_key: string;
  declare payload: CreationOptional<Record<string, unknown>>;
  declare run_at: Date;
  declare status: CreationOptional<"PENDING" | "ENQUEUED" | "COMPLETED" | "CANCELLED">;
  declare attempts: CreationOptional<number>;
  declare last_error: CreationOptional<string | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initScheduledJobModel(sequelize: Sequelize): typeof ScheduledJob {
  ScheduledJob.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      conversation_id: { type: DataTypes.UUID, allowNull: true },
      job_type: { type: DataTypes.STRING(48), allowNull: false },
      dedupe_key: { type: DataTypes.STRING(180), allowNull: false, unique: true },
      payload: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      run_at: { type: DataTypes.DATE, allowNull: false },
      status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: "PENDING" },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      last_error: { type: DataTypes.TEXT, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "scheduled_jobs", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return ScheduledJob;
}

export class OutboxEvent extends Model<
  InferAttributes<OutboxEvent>,
  InferCreationAttributes<OutboxEvent>
> {
  declare id: CreationOptional<string>;
  declare event_type: string;
  declare aggregate_id: string;
  declare routing_key: string;
  declare payload: Record<string, unknown>;
  declare status: CreationOptional<"PENDING" | "PUBLISHED" | "FAILED">;
  declare retry_count: CreationOptional<number>;
  declare last_error: CreationOptional<string | null>;
  declare published_at: CreationOptional<Date | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initOutboxEventModel(sequelize: Sequelize): typeof OutboxEvent {
  OutboxEvent.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      event_type: { type: DataTypes.STRING(80), allowNull: false },
      aggregate_id: { type: DataTypes.UUID, allowNull: false },
      routing_key: { type: DataTypes.STRING(120), allowNull: false },
      payload: { type: DataTypes.JSONB, allowNull: false },
      status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: "PENDING" },
      retry_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      last_error: { type: DataTypes.TEXT, allowNull: true },
      published_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "outbox_events", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return OutboxEvent;
}

export class CustomerPreference extends Model<
  InferAttributes<CustomerPreference>,
  InferCreationAttributes<CustomerPreference>
> {
  declare id: CreationOptional<string>;
  declare tms_credential_id: string;
  declare customer_phone_hash: string;
  declare opted_out: CreationOptional<boolean>;
  declare opted_out_at: CreationOptional<Date | null>;
  declare reason: CreationOptional<string | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initCustomerPreferenceModel(
  sequelize: Sequelize
): typeof CustomerPreference {
  CustomerPreference.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      tms_credential_id: { type: DataTypes.UUID, allowNull: false },
      customer_phone_hash: { type: DataTypes.STRING(64), allowNull: false },
      opted_out: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      opted_out_at: { type: DataTypes.DATE, allowNull: true },
      reason: { type: DataTypes.STRING(120), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "customer_preferences", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return CustomerPreference;
}
