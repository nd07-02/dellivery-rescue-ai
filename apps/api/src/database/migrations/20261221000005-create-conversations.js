"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("conversations", {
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
      ndr_event_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: "ndr_events", key: "id" },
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
      channel: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "web_chat" },
      status: { type: Sequelize.STRING(40), allowNull: false, defaultValue: "active" },
      language: { type: Sequelize.STRING(16), allowNull: false, defaultValue: "en" },
      script: { type: Sequelize.STRING(16), allowNull: false, defaultValue: "latin" },
      pending_action: { type: Sequelize.JSONB, allowNull: true },
      human_takeover: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      reminder_sent_at: { type: Sequelize.DATE, allowNull: true },
      first_outbound_at: { type: Sequelize.DATE, allowNull: true },
      resolved_at: { type: Sequelize.DATE, allowNull: true },
      locked_until: { type: Sequelize.DATE, allowNull: true },
      locked_by: { type: Sequelize.STRING(80), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });

    await queryInterface.addIndex("conversations", ["shipment_id"], {
      name: "conversations_shipment_idx",
    });
    await queryInterface.addIndex("conversations", ["status"], {
      name: "conversations_status_idx",
    });
    await queryInterface.addIndex("conversations", ["tms_credential_id", "ndr_event_id"], {
      name: "conversations_cred_ndr_idx",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("conversations");
  },
};
