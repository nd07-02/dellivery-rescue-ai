"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("recovery_actions", {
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
      conversation_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: "conversations", key: "id" },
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
      action_type: { type: Sequelize.STRING(32), allowNull: false },
      idempotency_key: { type: Sequelize.STRING(180), allowNull: false },
      status: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "PENDING" },
      request_payload: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      response_payload: { type: Sequelize.JSONB, allowNull: true },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      last_error: { type: Sequelize.TEXT, allowNull: true },
      verified_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });

    await queryInterface.addIndex(
      "recovery_actions",
      ["tms_credential_id", "shipment_id", "action_type", "idempotency_key"],
      {
        unique: true,
        name: "recovery_actions_idempotency_unique",
      }
    );
    await queryInterface.sequelize.query(`
      CREATE UNIQUE INDEX recovery_actions_inflight_unique
      ON recovery_actions (tms_credential_id, shipment_id, action_type)
      WHERE status IN ('PENDING', 'IN_PROGRESS', 'UNKNOWN');
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable("recovery_actions");
  },
};
