"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS "pgcrypto";');

    await queryInterface.createTable("brands", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.literal("gen_random_uuid()"),
        primaryKey: true,
      },
      name: { type: Sequelize.STRING(120), allowNull: false, unique: true },
      slug: { type: Sequelize.STRING(120), allowNull: false, unique: true },
      tone: { type: Sequelize.STRING(40), allowNull: false, defaultValue: "warm_helpful" },
      allowed_actions: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
      },
      languages: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: ["en", "hinglish", "hi", "ta"],
      },
      reminder_delay_seconds: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1800 },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("brands");
  },
};
