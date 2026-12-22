import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type CreationOptional,
  type Sequelize,
} from "sequelize";

export class Brand extends Model<InferAttributes<Brand>, InferCreationAttributes<Brand>> {
  declare id: CreationOptional<string>;
  declare name: string;
  declare slug: string;
  declare tone: CreationOptional<string>;
  declare allowed_actions: CreationOptional<string[]>;
  declare languages: CreationOptional<string[]>;
  declare reminder_delay_seconds: CreationOptional<number>;
  declare is_active: CreationOptional<boolean>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initBrandModel(sequelize: Sequelize): typeof Brand {
  Brand.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      slug: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      tone: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "warm_helpful" },
      allowed_actions: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
      },
      languages: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: ["en", "hinglish", "hi", "ta"],
      },
      reminder_delay_seconds: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1800 },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "brands", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return Brand;
}

export class TmsCredential extends Model<
  InferAttributes<TmsCredential>,
  InferCreationAttributes<TmsCredential>
> {
  declare id: CreationOptional<string>;
  declare tenant_name: string;
  declare key_hash: string;
  declare encrypted_api_key: string;
  declare is_default: CreationOptional<boolean>;
  declare poll_cursor_page: CreationOptional<number>;
  declare poll_status: CreationOptional<"idle" | "running" | "error">;
  declare last_synced_at: CreationOptional<Date | null>;
  declare last_poll_error: CreationOptional<string | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initTmsCredentialModel(sequelize: Sequelize): typeof TmsCredential {
  TmsCredential.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      tenant_name: { type: DataTypes.STRING(160), allowNull: false },
      key_hash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
      encrypted_api_key: { type: DataTypes.TEXT, allowNull: false },
      is_default: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      poll_cursor_page: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      poll_status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: "idle" },
      last_synced_at: { type: DataTypes.DATE, allowNull: true },
      last_poll_error: { type: DataTypes.TEXT, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "tms_credentials", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return TmsCredential;
}

export class Shipment extends Model<
  InferAttributes<Shipment>,
  InferCreationAttributes<Shipment>
> {
  declare id: CreationOptional<string>;
  declare brand_id: CreationOptional<string | null>;
  declare tms_credential_id: string;
  declare awb: string;
  declare status: CreationOptional<string>;
  declare payment_mode: CreationOptional<string>;
  declare cod_amount: CreationOptional<number>;
  declare customer_name_masked: CreationOptional<string | null>;
  declare customer_phone_enc: CreationOptional<string | null>;
  declare customer_phone_hash: CreationOptional<string | null>;
  declare preferred_language: CreationOptional<string | null>;
  declare address_enc: CreationOptional<string | null>;
  declare city: CreationOptional<string | null>;
  declare pincode: CreationOptional<string | null>;
  declare items: CreationOptional<Array<{ sku: string; name: string; qty: number }>>;
  declare opted_out: CreationOptional<boolean>;
  declare delivered_at: CreationOptional<Date | null>;
  declare rto_confirmed_at: CreationOptional<Date | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initShipmentModel(sequelize: Sequelize): typeof Shipment {
  Shipment.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      brand_id: { type: DataTypes.UUID, allowNull: true },
      tms_credential_id: { type: DataTypes.UUID, allowNull: false },
      awb: { type: DataTypes.STRING(80), allowNull: false },
      status: { type: DataTypes.STRING(48), allowNull: false, defaultValue: "ndr_open" },
      payment_mode: { type: DataTypes.STRING(24), allowNull: false, defaultValue: "COD" },
      cod_amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      customer_name_masked: { type: DataTypes.STRING(120), allowNull: true },
      customer_phone_enc: { type: DataTypes.TEXT, allowNull: true },
      customer_phone_hash: { type: DataTypes.STRING(64), allowNull: true },
      preferred_language: { type: DataTypes.STRING(16), allowNull: true },
      address_enc: { type: DataTypes.TEXT, allowNull: true },
      city: { type: DataTypes.STRING(80), allowNull: true },
      pincode: { type: DataTypes.STRING(12), allowNull: true },
      items: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
      opted_out: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      delivered_at: { type: DataTypes.DATE, allowNull: true },
      rto_confirmed_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "shipments", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return Shipment;
}

export class NdrEvent extends Model<
  InferAttributes<NdrEvent>,
  InferCreationAttributes<NdrEvent>
> {
  declare id: CreationOptional<string>;
  declare shipment_id: string;
  declare tms_credential_id: string;
  declare tms_ndr_id: string;
  declare reason_code: string;
  declare courier_remark: CreationOptional<string | null>;
  declare attempt_no: CreationOptional<number>;
  declare attempted_at: Date;
  declare status: CreationOptional<"open" | "closed">;
  declare source: CreationOptional<"poll" | "webhook" | "eval" | "sandbox">;
  declare raw_metadata: CreationOptional<Record<string, unknown>>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export function initNdrEventModel(sequelize: Sequelize): typeof NdrEvent {
  NdrEvent.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      shipment_id: { type: DataTypes.UUID, allowNull: false },
      tms_credential_id: { type: DataTypes.UUID, allowNull: false },
      tms_ndr_id: { type: DataTypes.STRING(120), allowNull: false },
      reason_code: { type: DataTypes.STRING(64), allowNull: false },
      courier_remark: { type: DataTypes.TEXT, allowNull: true },
      attempt_no: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      attempted_at: { type: DataTypes.DATE, allowNull: false },
      status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: "open" },
      source: { type: DataTypes.STRING(24), allowNull: false, defaultValue: "poll" },
      raw_metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    { sequelize, tableName: "ndr_events", underscored: true, createdAt: "created_at", updatedAt: "updated_at" }
  );
  return NdrEvent;
}
