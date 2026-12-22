"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("customer_preferences", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.literal("gen_random_uuid()"),
        primaryKey: true,
      },
      tms_credential_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "tms_credentials", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      customer_phone_hash: { type: Sequelize.STRING(64), allowNull: false },
      opted_out: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      opted_out_at: { type: Sequelize.DATE, allowNull: true },
      reason: { type: Sequelize.STRING(120), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });

    await queryInterface.addIndex(
      "customer_preferences",
      ["tms_credential_id", "customer_phone_hash"],
      {
        unique: true,
        name: "customer_preferences_cred_phone_unique",
      }
    );
  },

  async down(queryInterface) {
    await queryInterface.dropTable("customer_preferences");
  },
};
