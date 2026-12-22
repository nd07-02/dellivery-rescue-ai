import { describe, expect, it, vi } from "vitest";
import { PerKeyRateLimiter } from "./tms.rate-limiter";
import { TmsClient } from "./tms.client";
import { TmsApiError } from "./tms.types";
import { parseRetryAfterMs } from "./tms.retry";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("parseRetryAfterMs", () => {
  it("parses integer seconds", () => {
    expect(parseRetryAfterMs("3")).toBe(3000);
    expect(parseRetryAfterMs("0")).toBe(0);
    expect(parseRetryAfterMs(null)).toBeUndefined();
  });
});

describe("PerKeyRateLimiter", () => {
  it("isolates buckets per TMS key", async () => {
    const limiter = new PerKeyRateLimiter(2, 5000);
    const t0 = Date.now();
    await limiter.acquire("key-a");
    await limiter.acquire("key-a");
    // key-b must not be blocked by key-a
    await limiter.acquire("key-b");
    expect(Date.now() - t0).toBeLessThan(200);
  });

  it("prioritizes high-priority requests ahead of normal waiters", async () => {
    const limiter = new PerKeyRateLimiter(1, 80);
    await limiter.acquire("key-a");
    const order: string[] = [];

    const pNormal = limiter.acquire("key-a", "normal").then(() => order.push("normal"));
    const pHigh = limiter.acquire("key-a", "high").then(() => order.push("high"));

    await Promise.all([pNormal, pHigh]);
    expect(order).toEqual(["high", "normal"]);
  });
});

describe("TmsClient", () => {
  it("retries 500 errors and succeeds on subsequent attempt", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: "boom" }, 500))
      .mockResolvedValueOnce(
        jsonResponse({ data: [], page: 1, per_page: 50, next_page: null }, 200)
      );

    const sleep = vi.fn(async () => undefined);
    const client = new TmsClient({
      baseUrl: "https://tms.example.test",
      apiKey: "test-key-500",
      fetchImpl,
      sleep,
      rateLimiter: new PerKeyRateLimiter(30),
    });

    const page = await client.getNdrPage({ status: "open", page: 1, perPage: 50 });
    expect(page.data).toEqual([]);
    expect(page.next_page).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("respects Retry-After on 429 responses", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: "rate limited" }, 429, { "Retry-After": "2" })
      )
      .mockResolvedValueOnce(jsonResponse({ pincode: "560038", serviceable: true }, 200));

    const sleep = vi.fn(async () => undefined);
    const client = new TmsClient({
      baseUrl: "https://tms.example.test",
      apiKey: "test-key-429",
      fetchImpl,
      sleep,
      rateLimiter: new PerKeyRateLimiter(30),
    });

    const res = await client.checkPincode("560038");
    expect(res.serviceable).toBe(true);
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it("does not retry 400 validation errors", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: "invalid pincode" }, 400));

    const sleep = vi.fn(async () => undefined);
    const client = new TmsClient({
      baseUrl: "https://tms.example.test",
      apiKey: "test-key-400",
      fetchImpl,
      sleep,
      rateLimiter: new PerKeyRateLimiter(30),
    });

    await expect(client.checkPincode("41102")).rejects.toBeInstanceOf(TmsApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("sends Idempotency-Key and reuses it on retry after timeout", async () => {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(abortErr)
      .mockResolvedValueOnce(jsonResponse({ ok: true, status: "rescheduled" }, 200));

    const sleep = vi.fn(async () => undefined);
    const client = new TmsClient({
      baseUrl: "https://tms.example.test",
      apiKey: "test-key-idem",
      fetchImpl,
      sleep,
      rateLimiter: new PerKeyRateLimiter(30),
    });

    const res = await client.reattempt(
      "AWB123",
      { date: "2026-12-22", slot: "evening" },
      "reattempt:AWB123:act1"
    );
    expect(res.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const firstHeaders = (fetchImpl.mock.calls[0][1]?.headers ?? {}) as Record<string, string>;
    const secondHeaders = (fetchImpl.mock.calls[1][1]?.headers ?? {}) as Record<string, string>;
    expect(firstHeaders["Idempotency-Key"]).toBe("reattempt:AWB123:act1");
    expect(secondHeaders["Idempotency-Key"]).toBe("reattempt:AWB123:act1");
  });

  it("marks exhausted write timeout as ambiguous write", async () => {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(abortErr);

    const client = new TmsClient({
      baseUrl: "https://tms.example.test",
      apiKey: "test-key-ambig",
      fetchImpl,
      sleep: async () => undefined,
      maxAttempts: 2,
      rateLimiter: new PerKeyRateLimiter(30),
    });

    await expect(
      client.reattempt("AWB999", { date: "2026-12-22", slot: "morning" }, "idem-999")
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof TmsApiError && err.isAmbiguousWrite === true
    );
  });
});
