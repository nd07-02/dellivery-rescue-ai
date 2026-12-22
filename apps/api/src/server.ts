import { getEnv } from "./config/env";
import { closeDatabase, connectDatabase } from "./database/sequelize";
import { initModels } from "./database/models";
import { createApp } from "./app";
import { logger } from "./utils/logger";

async function bootstrap(): Promise<void> {
  const env = getEnv();
  await connectDatabase();
  initModels();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info("Dellivery RescueAI API server listening", {
      port: env.PORT,
      env: env.NODE_ENV,
      evalEndpointsEnabled: env.ENABLE_EVAL_ENDPOINTS,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info("Shutting down API server", { signal });
    server.close(async () => {
      await closeDatabase();
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

bootstrap().catch((err) => {
  logger.error("Fatal API startup error", { err });
  process.exit(1);
});
