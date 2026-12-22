"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("scheduled_jobs", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.literal("gen_random_uuid()"),
        primaryKey: true,
      },
      conversation_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: "conversations", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      job_type: { type: Sequelize.STRING(48), allowNull: false },
      dedupe_key: { type: Sequelize.STRING(180), allowNull: false, unique: true },
      payload: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      run_at: { type: Sequelize.DATE, allowNull: false },
      status: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "PENDING" },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      last_error: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });

    await queryInterface.addIndex("scheduled_jobs", ["status", "run_at"], {
      name: "scheduled_jobs_status_run_idx",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("scheduled_jobs");
  },
};
