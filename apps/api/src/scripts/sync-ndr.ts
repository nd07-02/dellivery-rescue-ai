import { getEnv } from "../config/env";
import { closeDatabase, connectDatabase } from "../database/sequelize";
import { initModels } from "../database/models";
import {
  syncNdrEventsForCredential,
  upsertTmsCredential,
} from "../modules/ndr/ndr-sync.service";
import { logger } from "../utils/logger";

async function main(): Promise<void> {
  const env = getEnv();
  if (!env.TMS_API_KEY) {
    throw new Error("TMS_API_KEY must be set to run NDR sync");
  }

  await connectDatabase();
  initModels();

  const maxPages = Number(process.argv[2] ?? "2");
  const cred = await upsertTmsCredential({
    tenantName: env.TMS_TENANT_NAME,
    apiKey: env.TMS_API_KEY,
    isDefault: true,
  });

  const result = await syncNdrEventsForCredential(cred, {
    perPage: env.TMS_POLL_PER_PAGE,
    maxPages,
  });
  logger.info("Manual NDR sync completed", { result });
  await closeDatabase();
}

main().catch((err) => {
  logger.error("Manual NDR sync failed", { err });
  process.exit(1);
});
