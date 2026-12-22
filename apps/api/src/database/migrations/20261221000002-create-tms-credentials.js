"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("tms_credentials", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.literal("gen_random_uuid()"),
        primaryKey: true,
      },
      tenant_name: { type: Sequelize.STRING(160), allowNull: false },
      key_hash: { type: Sequelize.STRING(64), allowNull: false, unique: true },
      encrypted_api_key: { type: Sequelize.TEXT, allowNull: false },
      is_default: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      poll_cursor_page: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      poll_status: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "idle" },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      last_poll_error: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("tms_credentials");
  },
};
