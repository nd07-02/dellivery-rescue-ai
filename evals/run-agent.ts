import { runEvalSuite } from "./runner";
import { simulateAgentConversation } from "../apps/api/src/agent/services/conversation-simulator";
import { createDefaultLlmInvoker } from "../apps/api/src/agent/services/llm.service";

async function main() {
  const limitArg = process.argv.find((a) => a.startsWith("--limit="));
  const runIdArg = process.argv.find((a) => a.startsWith("--run-id="));
  const limit = limitArg ? Number(limitArg.split("=")[1]) : undefined;
  const runId = runIdArg ? runIdArg.split("=")[1] : `baseline-${Date.now()}`;

  const invoker = createDefaultLlmInvoker();
  let count = 0;
  const report = await runEvalSuite(
    async (input) => {
      count += 1;
      process.stdout.write(`[${count}${limit ? `/${limit}` : ""}] ${input.conversation_id} (${input.language}/${input.reason_code}) ... `);
      const res = await simulateAgentConversation(input, invoker);
      process.stdout.write(`${res.predicted_action} (${res.latency_ms}ms, ₹${res.cost_inr})\n`);
      return res;
    },
    { runId, limit, writeReport: true }
  );

  process.stdout.write(`${JSON.stringify(report.summary, null, 2)}\n`);
}

main().catch((err) => {
  process.stderr.write(
    `Eval run failed: ${err instanceof Error ? err.message : String(err)}\n`
  );
  process.exit(1);
});
