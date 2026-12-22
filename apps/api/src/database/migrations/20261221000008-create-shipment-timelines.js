"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("shipment_timelines", {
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
      event_type: { type: Sequelize.STRING(64), allowNull: false },
      actor: { type: Sequelize.STRING(32), allowNull: false },
      summary: { type: Sequelize.TEXT, allowNull: false },
      metadata: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      occurred_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });

    await queryInterface.addIndex("shipment_timelines", ["shipment_id", "occurred_at"], {
      name: "shipment_timelines_ship_time_idx",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("shipment_timelines");
  },
};
