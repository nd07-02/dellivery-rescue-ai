# Dellivery RescueAI — Evaluation Harness

This directory evaluates the **LLM-first LangGraph agent** against the 300 conversations in `data/eval/sample_conversations.jsonl` (gitignored).

## Safety Guarantee
`stripGold()` removes the `gold` object before passing any case to the agent (`EvalAgentInput`). The agent never sees expected outcomes.

## Files
- `schemas.ts` — Zod schemas for eval cases, gold outcomes, gold-free agent inputs, and predictions.
- `loader.ts` — Reads datasets from configurable paths (`EVAL_DATASET_PATH`, `NDR_FIXTURE_PATH`).
- `metrics.ts` — Scores action, language, slot/date, address, pincode rejection, 2-turn confirmation, safety (no false promises), opt-out, and ₹ cost per rescued shipment.
- `runner.ts` — Dataset validator (`--validate-only`) and pluggable `runEvalSuite()` runner (writes JSON reports to gitignored `evals/reports/`).

## Usage
```bash
# Validate local pilot pack files (2,000 NDR fixtures + 300 eval conversations)
npm run eval:validate
```

Day 2 plugs the live LangGraph agent into `runEvalSuite()` to establish baseline and post-tuning accuracy reports.
