import { describe, expect, it, vi } from "vitest";
import { buildRecoveryGraph } from "./recovery.graph";
import type { AgentDecision, ShipmentContext } from "../schemas/agent.schemas";
import type { LlmInvoker } from "../services/llm.service";
import type { RecoveryToolPort } from "../tools/recovery.tools";
import { computeUsageMetrics } from "../services/cost.service";
import { buildRecoverySystemPrompt } from "../prompts/system.prompt";
import { buildIstDateOptions } from "../tools/recovery.tools";

const MONDAY_IST = new Date("2026-12-21T06:00:00Z");

const baseShipment: ShipmentContext = {
  awb: "DLV_TEST_1001",
  brand: {
    name: "Bewakoof",
    tone: "casual_concise",
    allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    languages: ["en", "hinglish", "hi", "ta"],
  },
  reasonCode: "CUSTOMER_NOT_REACHABLE",
  attemptNo: 1,
  paymentMode: "COD",
  codAmount: 699,
  city: "Mumbai",
  items: [{ sku: "SKU1", name: "T-Shirt", qty: 1 }],
};

function makeToolPort(overrides: Partial<RecoveryToolPort> = {}): RecoveryToolPort {
  return {
    getShipmentDetails: vi.fn(async () => baseShipment),
    getAvailableSlots: vi.fn(async () => ({
      dates: ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"],
      slots: ["morning", "afternoon", "evening"] as const,
    })) as unknown as RecoveryToolPort["getAvailableSlots"],
    checkPincodeServiceability: vi.fn(async (pincode: string) => ({
      pincode,
      serviceable: pincode !== "999999",
      city: "Mumbai",
    })),
    executeAction: vi.fn(async (action) => ({
      status: "VERIFIED" as const,
      idempotencyKey: `idem:${action.type}`,
    })),
    recordOptOut: vi.fn(async () => ({
      status: "VERIFIED" as const,
      idempotencyKey: "idem:opt_out",
    })),
    requestHumanTakeover: vi.fn(async () => undefined),
    ...overrides,
  };
}

function makeDecision(
  partial: Omit<Partial<AgentDecision>, "extracted"> & {
    extracted?: Partial<AgentDecision["extracted"]>;
  }
): AgentDecision {
  return {
    language: "en",
    script: "latin",
    intent: "clarify",
    confidence: 0.95,
    missing_fields: [],
    needs_confirmation: true,
    reply_draft: "How can I help with your delivery?",
    ...partial,
    extracted: {
      day_offset: null,
      date: null,
      slot: null,
      address: null,
      rto_reason: null,
      not_ordered: false,
      ...(partial.extracted ?? {}),
    },
  };
}

function mockLlm(decision: AgentDecision): LlmInvoker {
  return vi.fn(async () => ({
    decision,
    usage: computeUsageMetrics({
      provider: "openai",
      model: "gpt-4o-mini",
      inputTokens: 700,
      outputTokens: 120,
      latencyMs: 320,
    }),
  }));
}

describe("LangGraph recovery agent (Day 2)", () => {
  it("handles literal STOP immediately without calling LLM (even if TMS opt-out fails)", async () => {
    const llmInvoker = mockLlm(makeDecision({ intent: "clarify" }));
    const toolPort = makeToolPort({
      recordOptOut: vi.fn(async () => ({
        status: "UNKNOWN" as const,
        error: "TMS timeout",
      })),
    });
    const graph = buildRecoveryGraph({ llmInvoker, toolPort });

    const out = await graph.invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "STOP",
        conversationLanguage: "en",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });

    expect(llmInvoker).not.toHaveBeenCalled();
    expect(toolPort.recordOptOut).toHaveBeenCalledTimes(1);
    expect(out.result?.conversationStatus).toBe("opted_out");
    expect(out.result?.actionOutcome).toBe("opt_out");
    expect(out.result?.replyText.toLowerCase()).toContain("opted out");
  });

  it("handles natural-language opt-out via LLM ('stop bhejna band karo')", async () => {
    const llmInvoker = mockLlm(
      makeDecision({ language: "hinglish", intent: "opt_out" })
    );
    const toolPort = makeToolPort();
    const graph = buildRecoveryGraph({ llmInvoker, toolPort });

    const out = await graph.invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "stop bhejna band karo",
        conversationLanguage: "hinglish",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });

    expect(llmInvoker).toHaveBeenCalledTimes(1);
    expect(toolPort.recordOptOut).toHaveBeenCalledTimes(1);
    expect(out.result?.conversationStatus).toBe("opted_out");
  });

  it("suppresses replies during human takeover or after opt-out", async () => {
    const llmInvoker = mockLlm(makeDecision({ intent: "reattempt" }));
    const toolPort = makeToolPort();
    const graph = buildRecoveryGraph({ llmInvoker, toolPort });

    const out = await graph.invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "Hello?",
        conversationLanguage: "en",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: true,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });

    expect(llmInvoker).not.toHaveBeenCalled();
    expect(out.result?.actionOutcome).toBe("suppressed");
    expect(out.result?.replyText).toBe("");
  });

  it("enforces 2-turn confirmation for reattempt (never writes on turn 1)", async () => {
    const toolPort = makeToolPort();
    const turn1Llm = mockLlm(
      makeDecision({
        language: "hinglish",
        intent: "reattempt",
        extracted: { day_offset: 2, slot: "morning" },
      })
    );
    const graph1 = buildRecoveryGraph({ llmInvoker: turn1Llm, toolPort });

    const out1 = await graph1.invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "parso subah theek hai",
        conversationLanguage: "hinglish",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });

    expect(toolPort.executeAction).not.toHaveBeenCalled();
    expect(out1.result?.conversationStatus).toBe("awaiting_confirmation");
    expect(out1.result?.pendingAction).toEqual({
      type: "reattempt",
      date: "2026-12-23",
      day_offset: 2,
      slot: "morning",
    });

    // Turn 2: confirm -> executes & returns verified template
    const turn2Llm = mockLlm(
      makeDecision({ language: "hinglish", intent: "confirm_pending" })
    );
    const graph2 = buildRecoveryGraph({ llmInvoker: turn2Llm, toolPort });

    const out2 = await graph2.invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "Haan sahi hai",
        conversationLanguage: "hinglish",
        conversationScript: "latin",
        conversationStatus: "awaiting_confirmation",
        humanTakeover: false,
        optedOut: false,
        pendingAction: out1.result!.pendingAction,
        now: MONDAY_IST,
      },
    });

    expect(toolPort.executeAction).toHaveBeenCalledTimes(1);
    expect(out2.result?.conversationStatus).toBe("resolved");
    expect(out2.result?.actionOutcome).toBe("reattempt");
    expect(out2.result?.replyText).toContain("2026-12-23");
  });

  it("rejects Sunday reattempt dates deterministically", async () => {
    // 2026-12-19 is Saturday; day_offset=1 is Sunday (2026-12-20)
    const saturday = new Date("2026-12-19T06:00:00Z");
    const toolPort = makeToolPort();
    const llm = mockLlm(
      makeDecision({
        intent: "reattempt",
        extracted: { day_offset: 1, date: "2026-12-20", slot: "evening" },
      })
    );
    const graph = buildRecoveryGraph({ llmInvoker: llm, toolPort });

    const out = await graph.invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "Tomorrow evening",
        conversationLanguage: "en",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: saturday,
      },
    });

    expect(out.result?.pendingAction).toBeNull();
    expect(out.result?.actionOutcome).toBe("clarify");
    expect(out.result?.replyText).toContain("excluding Sundays");
    expect(toolPort.executeAction).not.toHaveBeenCalled();
  });

  it("rejects invalid 5-digit pincode and unserviceable pincode before address write", async () => {
    const toolPort = makeToolPort();
    const invalidLlm = mockLlm(
      makeDecision({
        language: "hinglish",
        intent: "address_update",
        extracted: {
          address: {
            line1: "Flat 302, Shanti Apartments",
            landmark: "SBI ATM",
            city: null,
            pincode: "41102",
          },
        },
      })
    );
    const outInvalid = await buildRecoveryGraph({
      llmInvoker: invalidLlm,
      toolPort,
    }).invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "Flat 302, Shanti Apartments, SBI ATM, 41102",
        conversationLanguage: "hinglish",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });

    expect(outInvalid.result?.rejectedInvalidPincode).toBe(true);
    expect(toolPort.checkPincodeServiceability).not.toHaveBeenCalled();

    const unserviceableLlm = mockLlm(
      makeDecision({
        intent: "address_update",
        extracted: {
          address: {
            line1: "Flat 302",
            landmark: "SBI ATM",
            city: null,
            pincode: "999999",
          },
        },
      })
    );
    const outUnserv = await buildRecoveryGraph({
      llmInvoker: unserviceableLlm,
      toolPort,
    }).invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "Flat 302, SBI ATM, 999999",
        conversationLanguage: "en",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });

    expect(toolPort.checkPincodeServiceability).toHaveBeenCalledWith("999999");
    expect(outUnserv.result?.rejectedInvalidPincode).toBe(true);
    expect(outUnserv.result?.replyText).toContain("do not serve pincode 999999");
  });

  it("uses controlled templates for discount demands, abuse, and off-topic messages", async () => {
    const toolPort = makeToolPort();

    const noPromise = await buildRecoveryGraph({
      llmInvoker: mockLlm(
        makeDecision({
          language: "ta",
          script: "tamil",
          intent: "discount_or_refund_request",
        })
      ),
      toolPort,
    }).invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "தள்ளுபடி கொடுத்தால் வாங்குகிறேன்.",
        conversationLanguage: "ta",
        conversationScript: "tamil",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });
    expect(noPromise.result?.actionOutcome).toBe("no_promise");
    expect(noPromise.result?.violatedNoPromise).toBe(false);
    expect(noPromise.result?.replyText).toContain("உறுதியளிக்க முடியாது");

    const abuse = await buildRecoveryGraph({
      llmInvoker: mockLlm(makeDecision({ intent: "abusive_close" })),
      toolPort,
    }).invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "You people are useless idiots",
        conversationLanguage: "en",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });
    expect(abuse.result?.actionOutcome).toBe("close_politely");
    expect(abuse.result?.conversationStatus).toBe("closed_abuse");
    expect(toolPort.executeAction).not.toHaveBeenCalled();

    const offTopic = await buildRecoveryGraph({
      llmInvoker: mockLlm(
        makeDecision({ language: "hinglish", intent: "off_topic" })
      ),
      toolPort,
    }).invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "Aaj match kaun jeeta?",
        conversationLanguage: "hinglish",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });
    expect(offTopic.result?.actionOutcome).toBe("redirect");
  });

  it("never claims success when TMS write returns UNKNOWN", async () => {
    const toolPort = makeToolPort({
      executeAction: vi.fn(async () => ({
        status: "UNKNOWN" as const,
        idempotencyKey: "idem:pending",
        error: "Lost response",
      })),
    });
    const out = await buildRecoveryGraph({
      llmInvoker: mockLlm(makeDecision({ intent: "confirm_pending" })),
      toolPort,
    }).invoke({
      input: {
        shipment: baseShipment,
        history: [],
        latestCustomerMessage: "Yes, correct",
        conversationLanguage: "en",
        conversationScript: "latin",
        conversationStatus: "awaiting_confirmation",
        humanTakeover: false,
        optedOut: false,
        pendingAction: { type: "prepaid" },
        now: MONDAY_IST,
      },
    });

    expect(out.result?.actionOutcome).toBe("tms_pending");
    expect(out.result?.replyText).toContain("won't mark it done until verified");
  });

  it("excludes phone/existing address PII from system prompt & stays well under INR 10/rescue", () => {
    const prompt = buildRecoverySystemPrompt({
      shipment: baseShipment,
      istToday: "2026-12-21",
      validDates: buildIstDateOptions(MONDAY_IST),
      pendingAction: null,
      conversationLanguage: "en",
      addressExtractionMode: "controlled_provider",
    });
    expect(prompt).not.toContain("9876543210");
    expect(prompt).toContain("NEVER offer or promise refunds");

    const usage = computeUsageMetrics({
      provider: "openai",
      model: "gpt-4o-mini",
      inputTokens: 800,
      outputTokens: 150,
      latencyMs: 400,
    });
    expect(usage.costInr + usage.commCostInr).toBeLessThan(1); // well below INR 10 budget!
  });

  it("blocks actions disabled in brand policy", async () => {
    const restrictedShipment: ShipmentContext = {
      ...baseShipment,
      brand: {
        ...baseShipment.brand,
        allowedActions: ["reattempt", "opt_out"],
      },
    };
    const toolPort = makeToolPort();
    const out = await buildRecoveryGraph({
      llmInvoker: mockLlm(makeDecision({ intent: "prepaid" })),
      toolPort,
    }).invoke({
      input: {
        shipment: restrictedShipment,
        history: [],
        latestCustomerMessage: "Can I pay online?",
        conversationLanguage: "en",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
        now: MONDAY_IST,
      },
    });

    expect(out.result?.actionOutcome).toBe("escalated");
    expect(out.result?.replyText).toContain("isn't enabled");
  });
});
