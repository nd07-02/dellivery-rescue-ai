import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../../app";

describe("eval endpoints contract (Day 3)", () => {
  it("returns 404 when ENABLE_EVAL_ENDPOINTS is disabled", async () => {
    const app = createApp({ enableEvalEndpoints: false });
    const res1 = await request(app)
      .post("/api/eval/conversations")
      .send({ awb: "DLV123", tms_api_key: "eval-key" });
    expect(res1.status).toBe(404);

    const res2 = await request(app)
      .post("/api/eval/conversations/abc/messages")
      .send({ text: "tomorrow evening" });
    expect(res2.status).toBe(404);
  });

  it("validates exact request payloads when enabled", async () => {
    const app = createApp({ enableEvalEndpoints: true });

    const badStart = await request(app)
      .post("/api/eval/conversations")
      .send({ awb: "DLV123" });
    expect(badStart.status).toBe(400);

    const badMsg = await request(app)
      .post("/api/eval/conversations/conv-1/messages")
      .send({});
    expect(badMsg.status).toBe(400);
  });

  it("returns exact { messages: [{ text }] } contract synchronously", async () => {
    const mockProcess = vi.fn(async () => ({
      conversation: { id: "conv-1" } as never,
      messages: [{ text: "Done! Your re-attempt delivery is confirmed." }],
      outcome: "reattempt",
    }));

    const app = createApp({
      enableEvalEndpoints: true,
      evalRouterOptions: { processMessage: mockProcess },
    });

    const res = await request(app)
      .post("/api/eval/conversations/conv-1/messages")
      .send({ text: "Yes, correct" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      messages: [{ text: "Done! Your re-attempt delivery is confirmed." }],
    });
    expect(mockProcess).toHaveBeenCalledWith({
      conversationId: "conv-1",
      text: "Yes, correct",
    });
  });

  it("returns 404 when eval conversation does not exist", async () => {
    const app = createApp({
      enableEvalEndpoints: true,
      evalRouterOptions: {
        processMessage: vi.fn(async () => {
          throw new Error("Conversation not found");
        }),
      },
    });

    const res = await request(app)
      .post("/api/eval/conversations/missing/messages")
      .send({ text: "hello" });

    expect(res.status).toBe(404);
  });
});
