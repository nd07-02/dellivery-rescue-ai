"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("messages", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.literal("gen_random_uuid()"),
        primaryKey: true,
      },
      conversation_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "conversations", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      sender: { type: Sequelize.STRING(24), allowNull: false },
      content_enc: { type: Sequelize.TEXT, allowNull: false },
      display_text: { type: Sequelize.TEXT, allowNull: false },
      structured_output: { type: Sequelize.JSONB, allowNull: true },
      provider: { type: Sequelize.STRING(40), allowNull: true },
      model: { type: Sequelize.STRING(80), allowNull: true },
      input_tokens: { type: Sequelize.INTEGER, allowNull: true },
      output_tokens: { type: Sequelize.INTEGER, allowNull: true },
      cost_usd: { type: Sequelize.DECIMAL(12, 6), allowNull: true },
      cost_inr: { type: Sequelize.DECIMAL(12, 4), allowNull: true },
      comm_cost_inr: { type: Sequelize.DECIMAL(12, 4), allowNull: true },
      latency_ms: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });

    await queryInterface.addIndex("messages", ["conversation_id", "created_at"], {
      name: "messages_conv_created_idx",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("messages");
  },
};
