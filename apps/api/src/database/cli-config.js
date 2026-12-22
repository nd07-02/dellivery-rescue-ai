require("dotenv").config({ path: require("path").resolve(__dirname, "../../../../.env") });

const dbUrl =
  process.env.DATABASE_URL ||
  "postgres://dellivery:dellivery@localhost:5432/dellivery_rescue";

module.exports = {
  development: {
    url: dbUrl,
    dialect: "postgres",
    logging: false,
  },
  test: {
    url: process.env.TEST_DATABASE_URL || dbUrl,
    dialect: "postgres",
    logging: false,
  },
  production: {
    url: dbUrl,
    dialect: "postgres",
    logging: false,
    dialectOptions:
      process.env.DATABASE_SSL === "true"
        ? { ssl: { require: true, rejectUnauthorized: false } }
        : {},
  },
};
