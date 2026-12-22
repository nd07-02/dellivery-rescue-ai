import fs from "fs";
import path from "path";
import { loadEvalConversations, loadNdrFixtures } from "./loader";
import { scoreCase, summarizeScores } from "./metrics";
import {
  stripGold,
  type AgentEvalPrediction,
  type EvalAgentInput,
} from "./schemas";

export type AgentEvaluator = (input: EvalAgentInput) => Promise<AgentEvalPrediction>;

function tally<T>(items: T[], keyFn: (item: T) => string): Record<string, number> {
  return items.reduce<Record<string, number>>((acc, item) => {
    const key = keyFn(item);
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
}

export function validatePilotDatasets(): void {
  const conversations = loadEvalConversations();
  const ndrFixtures = loadNdrFixtures();

  const summary = {
    ndr_fixtures_count: ndrFixtures.length,
    ndr_by_reason: tally(ndrFixtures, (e) => e.reason_code),
    ndr_brands_count: new Set(ndrFixtures.map((e) => e.brand)).size,
    eval_conversations_count: conversations.length,
    eval_by_language: tally(conversations, (c) => c.language),
    eval_by_reason: tally(conversations, (c) => c.reason_code),
    eval_by_gold_action: tally(conversations, (c) => c.gold.action),
    must_reject_pincode_count: conversations.filter(
      (c) => c.gold.must_reject_pincode
    ).length,
    no_reply_count: conversations.filter((c) => c.customer_turns.length === 0)
      .length,
  };

  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

/**
 * Runs any pluggable AgentEvaluator against the 300-case dataset.
 * Strictly strips `gold` before calling the evaluator so answers never leak into agent prompts.
 */
export async function runEvalSuite(
  evaluator: AgentEvaluator,
  options: { runId?: string; limit?: number; writeReport?: boolean } = {}
) {
  const runId = options.runId ?? `eval-${Date.now()}`;
  const cases = loadEvalConversations();
  const subset = options.limit ? cases.slice(0, options.limit) : cases;

  const scores = [];
  for (const evalCase of subset) {
    const safeInput = stripGold(evalCase);
    const prediction = await evaluator(safeInput);
    scores.push(scoreCase(evalCase, prediction));
  }

  const summary = summarizeScores(scores);
  const report = {
    run_id: runId,
    timestamp: new Date().toISOString(),
    summary,
    failures: scores.filter((s) => !s.passed),
  };

  if (options.writeReport) {
    const reportsDir = path.resolve(__dirname, "reports");
    fs.mkdirSync(reportsDir, { recursive: true });
    fs.writeFileSync(
      path.join(reportsDir, `${runId}.json`),
      JSON.stringify(report, null, 2),
      "utf8"
    );
  }

  return report;
}

if (require.main === module) {
  if (process.argv.includes("--validate-only")) {
    validatePilotDatasets();
  } else {
    process.stdout.write(
      "Eval harness skeleton ready. Day 2 plugs the LangGraph agent into runEvalSuite().\n" +
        "Run with --validate-only to verify pilot pack JSONL datasets.\n"
    );
  }
}
