"use strict";

const BRANDS = [
  { name: "Wakefit", slug: "wakefit", tone: "warm_helpful" },
  { name: "Plum", slug: "plum", tone: "friendly_polite" },
  { name: "boAt", slug: "boat", tone: "casual_concise" },
  { name: "Sugar Cosmetics", slug: "sugar-cosmetics", tone: "friendly_polite" },
  { name: "Mamaearth", slug: "mamaearth", tone: "warm_helpful" },
  { name: "Bewakoof", slug: "bewakoof", tone: "casual_concise" },
  { name: "Lenskart Lite", slug: "lenskart-lite", tone: "professional_clear" },
  { name: "Bombay Shaving Co", slug: "bombay-shaving-co", tone: "professional_clear" },
  { name: "Snitch", slug: "snitch", tone: "casual_concise" },
  { name: "The Souled Store", slug: "the-souled-store", tone: "friendly_polite" },
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const now = new Date();
    const rows = BRANDS.map((b) => ({
      name: b.name,
      slug: b.slug,
      tone: b.tone,
      allowed_actions: JSON.stringify([
        "reattempt",
        "address_update",
        "prepaid",
        "rto",
        "opt_out",
      ]),
      languages: JSON.stringify(["en", "hinglish", "hi", "ta"]),
      reminder_delay_seconds: 1800,
      is_active: true,
      created_at: now,
      updated_at: now,
    }));

    for (const row of rows) {
      await queryInterface.sequelize.query(
        `INSERT INTO brands (name, slug, tone, allowed_actions, languages, reminder_delay_seconds, is_active, created_at, updated_at)
         VALUES (:name, :slug, :tone, :allowed_actions::jsonb, :languages::jsonb, :reminder_delay_seconds, :is_active, :created_at, :updated_at)
         ON CONFLICT (slug) DO NOTHING;`,
        { replacements: row }
      );
    }
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete("brands", {
      slug: BRANDS.map((b) => b.slug),
    });
  },
};
