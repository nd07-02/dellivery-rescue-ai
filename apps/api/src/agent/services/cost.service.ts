import type { UsageMetrics } from "../schemas/agent.schemas";

interface ModelPricePer1M {
  inputUsd: number;
  outputUsd: number;
}

// Conservative defaults for popular low-cost models (USD per 1M tokens)
const MODEL_PRICING: Record<string, ModelPricePer1M> = {
  "gpt-4o-mini": { inputUsd: 0.15, outputUsd: 0.6 },
  "gpt-4.1-mini": { inputUsd: 0.4, outputUsd: 1.6 },
  "gemini-2.0-flash": { inputUsd: 0.1, outputUsd: 0.4 },
  "gemini-1.5-flash": { inputUsd: 0.075, outputUsd: 0.3 },
  "gemini-2.5-flash": { inputUsd: 0.15, outputUsd: 0.6 },
  "claude-3-5-haiku-latest": { inputUsd: 0.8, outputUsd: 4.0 },
  "claude-3-haiku-20240307": { inputUsd: 0.25, outputUsd: 1.25 },
};

const DEFAULT_PRICE: ModelPricePer1M = { inputUsd: 0.25, outputUsd: 1.0 };

export function computeUsageMetrics(params: {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  usdToInrRate?: number;
  commCostInr?: number;
}): UsageMetrics {
  const rate = params.usdToInrRate ?? Number(process.env.USD_TO_INR_RATE ?? 84);
  const commCost =
    params.commCostInr ?? Number(process.env.COMM_COST_PER_MSG_INR ?? 0.35);
  const pricing = MODEL_PRICING[params.model] ?? DEFAULT_PRICE;

  const costUsd =
    (params.inputTokens / 1_000_000) * pricing.inputUsd +
    (params.outputTokens / 1_000_000) * pricing.outputUsd;
  const costInr = costUsd * rate;

  return {
    provider: params.provider,
    model: params.model,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    costUsd: Number(costUsd.toFixed(6)),
    costInr: Number(costInr.toFixed(4)),
    commCostInr: Number(commCost.toFixed(4)),
    latencyMs: params.latencyMs,
  };
}
