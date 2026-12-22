import { Sequelize } from "sequelize";
import { getEnv } from "../config/env";
import { logger } from "../utils/logger";

let sequelizeInstance: Sequelize | null = null;

export function getSequelize(): Sequelize {
  if (!sequelizeInstance) {
    const env = getEnv();
    sequelizeInstance = new Sequelize(env.DATABASE_URL, {
      dialect: "postgres",
      logging: false,
      pool: {
        max: 15,
        min: 0,
        acquire: 30000,
        idle: 10000,
      },
      define: {
        underscored: true,
        timestamps: true,
      },
    });
  }
  return sequelizeInstance;
}

export async function connectDatabase(): Promise<Sequelize> {
  const sequelize = getSequelize();
  await sequelize.authenticate();
  logger.info("PostgreSQL connection established");
  return sequelize;
}

export async function closeDatabase(): Promise<void> {
  if (sequelizeInstance) {
    await sequelizeInstance.close();
    sequelizeInstance = null;
    logger.info("PostgreSQL connection closed");
  }
}
