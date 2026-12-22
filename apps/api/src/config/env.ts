import path from "path";
import dotenv from "dotenv";
import { z } from "zod";

// Load repo-root .env first (works under both src/ and dist/), then allow cwd .env overrides if present.
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });
dotenv.config();

const booleanFlag = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  WEB_URL: z.string().url().default("http://localhost:3000"),
  API_URL: z.string().url().default("http://localhost:4000"),

  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgres://dellivery:dellivery@localhost:5432/dellivery_rescue"),

  RABBITMQ_URL: z
    .string()
    .min(1)
    .default("amqp://dellivery:dellivery@localhost:5672"),
  RABBITMQ_EXCHANGE: z.string().min(1).default("dellivery.events"),

  TMS_BASE_URL: z.string().url().default("https://d2fx6o52qv8n2b.cloudfront.net"),
  TMS_API_KEY: z.string().optional().default(""),
  TMS_TENANT_NAME: z.string().default("Dellivery RescueAI"),
  TMS_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).max(30).default(26),
  TMS_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
  TMS_POLL_INTERVAL_MS: z.coerce.number().int().min(5000).default(60000),
  TMS_POLL_PER_PAGE: z.coerce.number().int().min(1).max(50).default(50),

  ENCRYPTION_KEY: z.string().optional().default(""),

  ENABLE_EVAL_ENDPOINTS: booleanFlag,
  ENABLE_TMS_WEBHOOKS: booleanFlag,
  TMS_WEBHOOK_SECRET: z.string().optional().default(""),

  REMINDER_DELAY_SECONDS: z.coerce.number().int().min(1).default(1800),
  ADDRESS_EXTRACTION_MODE: z
    .enum(["private_llm", "controlled_provider"])
    .default("controlled_provider"),

  LLM_PROVIDER: z.string().optional().default(""),
  LLM_API_KEY: z.string().optional().default(""),
  LLM_MODEL: z.string().optional().default(""),
  LLM_BASE_URL: z.string().optional().default(""),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (!cachedEnv) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(
        `Invalid environment configuration: ${parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join(", ")}`
      );
    }
    cachedEnv = parsed.data;
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
