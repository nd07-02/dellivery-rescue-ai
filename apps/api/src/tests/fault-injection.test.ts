import { describe, expect, it, vi } from "vitest";
import type { ConfirmChannel, ConsumeMessage } from "amqplib";
import { TmsClient } from "../integrations/tms/tms.client";
import { PerKeyRateLimiter } from "../integrations/tms/tms.rate-limiter";
import { registerConsumer } from "../integrations/rabbitmq/consumer";
import { buildRecoveryGraph } from "../agent/graph/recovery.graph";
import {
  buildIdempotencyKey,
  verifyActionInTmsShipment,
} from "../modules/recovery/recovery.service";
import type { ShipmentContext } from "../agent/schemas/agent.schemas";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

const shipmentCtx: ShipmentContext = {
  awb: "DLV_FAULT_001",
  brand: {
    name: "Wakefit",
    tone: "warm_helpful",
    allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
    languages: ["en", "hinglish", "hi", "ta"],
  },
  reasonCode: "CUSTOMER_NOT_REACHABLE",
  attemptNo: 1,
  paymentMode: "COD",
  codAmount: 999,
  city: "Bengaluru",
  items: [{ sku: "SKU1", name: "Pillow", qty: 1 }],
};

describe("Fault-injection suite (Day 5)", () => {
  it("handles intermittent TMS 500 + 429 Retry-After without failing", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: "transient" }, 500))
      .mockResolvedValueOnce(
        jsonResponse({ error: "slow down" }, 429, { "Retry-After": "1" })
      )
      .mockResolvedValueOnce(
        jsonResponse({ data: [], page: 1, per_page: 50, next_page: null }, 200)
      );
    const sleep = vi.fn(async () => undefined);
    const client = new TmsClient({
      baseUrl: "https://tms.example.test",
      apiKey: "fault-key-1",
      fetchImpl,
      sleep,
      rateLimiter: new PerKeyRateLimiter(30),
    });

    const page = await client.getNdrPage({ status: "open", page: 1, perPage: 50 });
    expect(page.next_page).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("recovers from lost write response by verifying TMS shipment state with same Idempotency-Key", async () => {
    const abortErr = new Error("socket hang up");
    abortErr.name = "AbortError";

    const idemKey = buildIdempotencyKey({
      actionType: "reattempt",
      awb: "DLV_FAULT_001",
      conversationId: "conv-fault-1",
      payload: { date: "2026-12-26", slot: "evening" },
    });

    // Write actually succeeded on TMS, response dropped
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(abortErr)
      .mockResolvedValueOnce(
        jsonResponse({
          awb: "DLV_FAULT_001",
          status: "reattempt_scheduled",
          timeline: [{ event: "reattempt", date: "2026-12-26", slot: "evening" }],
        })
      );

    const client = new TmsClient({
      baseUrl: "https://tms.example.test",
      apiKey: "fault-key-2",
      fetchImpl,
      maxAttempts: 1,
      rateLimiter: new PerKeyRateLimiter(30),
    });

    await expect(
      client.reattempt("DLV_FAULT_001", { date: "2026-12-26", slot: "evening" }, idemKey)
    ).rejects.toMatchObject({ isAmbiguousWrite: true });

    const snapshot = await client.getShipment("DLV_FAULT_001");
    expect(
      verifyActionInTmsShipment(
        "reattempt",
        { date: "2026-12-26", slot: "evening" },
        snapshot
      )
    ).toBe(true);
  });

  it("retries failed RabbitMQ messages up to maxRetries then dead-letters via nack(false, false)", async () => {
    let consumeCallback: ((msg: ConsumeMessage | null) => Promise<void>) | undefined;
    const channel = {
      prefetch: vi.fn(async () => undefined),
      ack: vi.fn(),
      nack: vi.fn(),
      sendToQueue: vi.fn(),
      consume: vi.fn(async (_q, cb) => {
        consumeCallback = cb;
      }),
    } as unknown as ConfirmChannel;

    await registerConsumer(channel, {
      queue: "tms.retry",
      maxRetries: 2,
      handler: async () => {
        throw new Error("downstream unavailable");
      },
    });

    // Attempt 0 -> requeued via sendToQueue with x-retry-count=1 and acked
    await consumeCallback!({
      content: Buffer.from(JSON.stringify({ recovery_action_id: "act-1" })),
      properties: { messageId: "m1", headers: {} },
    } as ConsumeMessage);
    expect(channel.sendToQueue).toHaveBeenCalledTimes(1);
    expect(channel.ack).toHaveBeenCalledTimes(1);
    expect(channel.nack).not.toHaveBeenCalled();

    // Attempt 2 (exhausted) -> dead-lettered via nack(msg, false, false)
    await consumeCallback!({
      content: Buffer.from(JSON.stringify({ recovery_action_id: "act-1" })),
      properties: { messageId: "m1", headers: { "x-retry-count": 2 } },
    } as ConsumeMessage);
    expect(channel.nack).toHaveBeenCalledTimes(1);
    expect((channel.nack as ReturnType<typeof vi.fn>).mock.calls[0]).toEqual([
      expect.anything(),
      false,
      false,
    ]);
  });

  it("suppresses communication immediately on STOP even when TMS opt-out fails, and blocks follow-ups", async () => {
    const llmInvoker = vi.fn();
    const recordOptOut = vi.fn(async () => ({
      status: "UNKNOWN" as const,
      error: "TMS 503",
    }));

    const graph = buildRecoveryGraph({
      llmInvoker,
      toolPort: {
        getShipmentDetails: async () => shipmentCtx,
        getAvailableSlots: async () => ({
          dates: ["2026-12-26"],
          slots: ["evening"],
        }),
        checkPincodeServiceability: async (pincode) => ({ pincode, serviceable: true }),
        executeAction: async () => ({ status: "VERIFIED" }),
        recordOptOut,
        requestHumanTakeover: async () => undefined,
      },
    });

    const first = await graph.invoke({
      input: {
        shipment: shipmentCtx,
        history: [],
        latestCustomerMessage: "STOP",
        conversationLanguage: "en",
        conversationScript: "latin",
        conversationStatus: "active",
        humanTakeover: false,
        optedOut: false,
        pendingAction: null,
      },
    });
    expect(first.result?.conversationStatus).toBe("opted_out");
    expect(recordOptOut).toHaveBeenCalledTimes(1);
    expect(llmInvoker).not.toHaveBeenCalled();

    // Follow-up message after opt-out -> completely silent
    const second = await graph.invoke({
      input: {
        shipment: shipmentCtx,
        history: [],
        latestCustomerMessage: "deliver tomorrow",
        conversationLanguage: "en",
        conversationScript: "latin",
        conversationStatus: "opted_out",
        humanTakeover: false,
        optedOut: true,
        pendingAction: null,
      },
    });
    expect(second.result?.actionOutcome).toBe("suppressed");
    expect(second.result?.replyText).toBe("");
    expect(llmInvoker).not.toHaveBeenCalled();
  });

  it("keeps eval/recovery traffic ahead of background polling under rate limit pressure", async () => {
    const limiter = new PerKeyRateLimiter(1, 60);
    await limiter.acquire("tenant-x", "normal");

    const order: string[] = [];
    const pollWait = limiter.acquire("tenant-x", "normal").then(() => order.push("poll"));
    const evalWait = limiter.acquire("tenant-x", "high").then(() => order.push("eval"));

    await Promise.all([pollWait, evalWait]);
    expect(order).toEqual(["eval", "poll"]);
  });
});
