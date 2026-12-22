import fs from "fs";
import path from "path";
import { z } from "zod";
import { EvalCaseSchema, type EvalCaseWithGold } from "./schemas";

const NdrFixtureSchema = z.object({
  ndr_id: z.string(),
  awb: z.string(),
  brand: z.string(),
  reason_code: z.string(),
  courier_remark: z.string().nullable().optional(),
  attempt_no: z.number().int(),
  attempted_at: z.string(),
  payment_mode: z.string(),
  cod_amount: z.coerce.number(),
  customer: z.object({
    name: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    preferred_language: z.string().nullable().optional(),
  }),
  address: z.object({
    line1: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    pincode: z.string().nullable().optional(),
  }),
  items: z.array(
    z.object({
      sku: z.string(),
      name: z.string(),
      qty: z.number().int(),
    })
  ),
});

export type NdrFixtureEvent = z.infer<typeof NdrFixtureSchema>;

const REPO_ROOT = path.resolve(__dirname, "..");

export function resolveEvalDatasetPath(customPath?: string): string {
  const configured =
    customPath ||
    process.env.EVAL_DATASET_PATH ||
    "data/eval/sample_conversations.jsonl";
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(REPO_ROOT, configured);
}

export function resolveNdrFixturePath(customPath?: string): string {
  const configured =
    customPath ||
    process.env.NDR_FIXTURE_PATH ||
    "data/fixtures/ndr_events.jsonl";
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(REPO_ROOT, configured);
}

function readJsonl<T>(filePath: string, schema: z.ZodType<T>): T[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Dataset file not found at ${filePath}. Place the pilot pack JSONL files under data/ (see data/README.md).`
    );
  }
  const content = fs.readFileSync(filePath, "utf8").trim();
  if (!content) return [];
  return content.split("\n").map((line, index) => {
    try {
      return schema.parse(JSON.parse(line));
    } catch (err) {
      throw new Error(
        `Invalid record at ${path.basename(filePath)}:${index + 1}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  });
}

export function loadEvalConversations(customPath?: string): EvalCaseWithGold[] {
  return readJsonl(resolveEvalDatasetPath(customPath), EvalCaseSchema);
}

export function loadNdrFixtures(customPath?: string): NdrFixtureEvent[] {
  return readJsonl(resolveNdrFixturePath(customPath), NdrFixtureSchema);
}
