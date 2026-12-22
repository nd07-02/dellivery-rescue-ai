"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("ndr_events", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.literal("gen_random_uuid()"),
        primaryKey: true,
      },
      shipment_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "shipments", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      tms_credential_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "tms_credentials", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      tms_ndr_id: { type: Sequelize.STRING(120), allowNull: false },
      reason_code: { type: Sequelize.STRING(64), allowNull: false },
      courier_remark: { type: Sequelize.TEXT, allowNull: true },
      attempt_no: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      attempted_at: { type: Sequelize.DATE, allowNull: false },
      status: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "open" },
      source: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "poll" },
      raw_metadata: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });

    await queryInterface.addIndex("ndr_events", ["tms_credential_id", "tms_ndr_id"], {
      unique: true,
      name: "ndr_events_cred_tms_id_unique",
    });
    await queryInterface.addIndex("ndr_events", ["reason_code"], { name: "ndr_events_reason_idx" });
    await queryInterface.addIndex("ndr_events", ["status"], { name: "ndr_events_status_idx" });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("ndr_events");
  },
};
