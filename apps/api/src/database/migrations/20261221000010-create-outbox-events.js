"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("outbox_events", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.literal("gen_random_uuid()"),
        primaryKey: true,
      },
      event_type: { type: Sequelize.STRING(80), allowNull: false },
      aggregate_id: { type: Sequelize.UUID, allowNull: false },
      routing_key: { type: Sequelize.STRING(120), allowNull: false },
      payload: { type: Sequelize.JSONB, allowNull: false },
      status: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "PENDING" },
      retry_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      last_error: { type: Sequelize.TEXT, allowNull: true },
      published_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });

    await queryInterface.addIndex("outbox_events", ["status", "created_at"], {
      name: "outbox_events_status_created_idx",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("outbox_events");
  },
};
