"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("shipments", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.literal("gen_random_uuid()"),
        primaryKey: true,
      },
      brand_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: "brands", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
      },
      tms_credential_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "tms_credentials", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      awb: { type: Sequelize.STRING(80), allowNull: false },
      status: { type: Sequelize.STRING(48), allowNull: false, defaultValue: "ndr_open" },
      payment_mode: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "COD" },
      cod_amount: { type: Sequelize.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      customer_name_masked: { type: Sequelize.STRING(120), allowNull: true },
      customer_phone_enc: { type: Sequelize.TEXT, allowNull: true },
      customer_phone_hash: { type: Sequelize.STRING(64), allowNull: true },
      preferred_language: { type: Sequelize.STRING(16), allowNull: true },
      address_enc: { type: Sequelize.TEXT, allowNull: true },
      city: { type: Sequelize.STRING(80), allowNull: true },
      pincode: { type: Sequelize.STRING(12), allowNull: true },
      items: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
      opted_out: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      delivered_at: { type: Sequelize.DATE, allowNull: true },
      rto_confirmed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });

    await queryInterface.addIndex("shipments", ["tms_credential_id", "awb"], {
      unique: true,
      name: "shipments_cred_awb_unique",
    });
    await queryInterface.addIndex("shipments", ["awb"], { name: "shipments_awb_idx" });
    await queryInterface.addIndex("shipments", ["status"], { name: "shipments_status_idx" });
    await queryInterface.addIndex("shipments", ["brand_id"], { name: "shipments_brand_idx" });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("shipments");
  },
};
