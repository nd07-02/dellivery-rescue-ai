import { HumanMessage, SystemMessage, AIMessage, type BaseMessage } from "@langchain/core/messages";
import { ChatOpenAI } from "@langchain/openai";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatAnthropic } from "@langchain/anthropic";
import { getEnv } from "../../config/env";
import {
  AgentDecisionSchema,
  type AgentDecision,
  type ChatTurn,
  type UsageMetrics,
} from "../schemas/agent.schemas";
import { computeUsageMetrics } from "./cost.service";

export interface LlmInvokeInput {
  systemPrompt: string;
  history: ChatTurn[];
  latestCustomerMessage: string;
}

export interface LlmInvokeResult {
  decision: AgentDecision;
  usage: UsageMetrics;
}

export type LlmInvoker = (input: LlmInvokeInput) => Promise<LlmInvokeResult>;

interface ChatModelConfig {
  provider: string;
  modelName: string;
  invokeStructured: (messages: BaseMessage[]) => Promise<{
    parsed: unknown;
    raw?: {
      usage_metadata?: {
        input_tokens?: number;
        output_tokens?: number;
      };
      response_metadata?: {
        tokenUsage?: { promptTokens?: number; completionTokens?: number };
        usage?: { input_tokens?: number; output_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
      };
    };
  }>;
}

function buildModelFromEnv(): ChatModelConfig {
  const env = getEnv();
  const provider = (env.LLM_PROVIDER || "").trim().toLowerCase();
  const apiKey = env.LLM_API_KEY;
  const baseUrl = env.LLM_BASE_URL || undefined;
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS ?? 45_000);

  if (!provider) {
    throw new Error("LLM_PROVIDER is not configured (expected: openai, gemini, or anthropic)");
  }
  if (!apiKey && !baseUrl) {
    throw new Error("LLM_API_KEY is not configured");
  }

  if (provider === "openai" || provider === "openai_compatible") {
    const modelName = env.LLM_MODEL || "gpt-4o-mini";
    const model = new ChatOpenAI({
      apiKey: apiKey || "local",
      model: modelName,
      temperature: 0,
      timeout: timeoutMs,
      maxRetries: 2,
      ...(baseUrl ? { configuration: { baseURL: baseUrl } } : {}),
    });
    const structured = model.withStructuredOutput(AgentDecisionSchema, {
      includeRaw: true,
      name: "ndr_recovery_decision",
    });
    return {
      provider,
      modelName,
      invokeStructured: (msgs) => structured.invoke(msgs),
    };
  }

  if (provider === "gemini" || provider === "google") {
    const modelName = env.LLM_MODEL || "gemini-2.0-flash";
    const model = new ChatGoogleGenerativeAI({
      apiKey,
      model: modelName,
      temperature: 0,
      maxRetries: 2,
    });
    const structured = model.withStructuredOutput(AgentDecisionSchema, {
      includeRaw: true,
      name: "ndr_recovery_decision",
    });
    return {
      provider: "gemini",
      modelName,
      invokeStructured: (msgs) => structured.invoke(msgs),
    };
  }

  if (provider === "anthropic") {
    const modelName = env.LLM_MODEL || "claude-3-5-haiku-latest";
    const model = new ChatAnthropic({
      apiKey,
      model: modelName,
      temperature: 0,
      clientOptions: { timeout: timeoutMs, maxRetries: 2 },
    });
    const structured = model.withStructuredOutput(AgentDecisionSchema, {
      includeRaw: true,
      name: "ndr_recovery_decision",
    });
    return {
      provider: "anthropic",
      modelName,
      invokeStructured: (msgs) => structured.invoke(msgs),
    };
  }

  throw new Error(`Unsupported LLM_PROVIDER "${provider}". Use openai, gemini, or anthropic.`);
}

export function createDefaultLlmInvoker(): LlmInvoker {
  let cached: ChatModelConfig | null = null;

  return async (input: LlmInvokeInput): Promise<LlmInvokeResult> => {
    if (!cached) {
      cached = buildModelFromEnv();
    }

    const messages: BaseMessage[] = [new SystemMessage(input.systemPrompt)];
    for (const turn of input.history.slice(-10)) {
      if (turn.sender === "customer") {
        messages.push(new HumanMessage(turn.text));
      } else if (turn.sender === "agent" || turn.sender === "human_ops") {
        messages.push(new AIMessage(turn.text));
      }
    }
    messages.push(new HumanMessage(input.latestCustomerMessage));

    const start = Date.now();
    const response = await cached.invokeStructured(messages);
    const latencyMs = Date.now() - start;

    const decision = AgentDecisionSchema.parse(response.parsed);

    const rawUsage = response.raw?.usage_metadata;
    const metaUsage = response.raw?.response_metadata;
    const inputTokens =
      rawUsage?.input_tokens ??
      metaUsage?.tokenUsage?.promptTokens ??
      metaUsage?.usage?.input_tokens ??
      metaUsage?.usage?.prompt_tokens ??
      0;
    const outputTokens =
      rawUsage?.output_tokens ??
      metaUsage?.tokenUsage?.completionTokens ??
      metaUsage?.usage?.output_tokens ??
      metaUsage?.usage?.completion_tokens ??
      0;

    const usage = computeUsageMetrics({
      provider: cached.provider,
      model: cached.modelName,
      inputTokens,
      outputTokens,
      latencyMs,
    });

    return { decision, usage };
  };
}
