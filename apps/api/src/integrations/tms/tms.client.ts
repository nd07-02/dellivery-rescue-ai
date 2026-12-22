import { getEnv } from "../../config/env";
import { hashSensitive } from "../../utils/crypto";
import { logger } from "../../utils/logger";
import { PerKeyRateLimiter, type RequestPriority } from "./tms.rate-limiter";
import { parseRetryAfterMs, withTmsRetry } from "./tms.retry";
import {
  TmsApiError,
  TmsPaginatedNdrSchema,
  type AddressUpdateRequest,
  type ReattemptRequest,
  type TmsNdrEvent,
  type TmsPaginatedNdr,
  type TmsPincodeResponse,
  type TmsShipmentResponse,
} from "./tms.types";

const sharedRateLimiter = new PerKeyRateLimiter(
  (() => {
    try {
      return getEnv().TMS_RATE_LIMIT_PER_MIN;
    } catch {
      return 26;
    }
  })()
);

export interface TmsClientOptions {
  baseUrl?: string;
  apiKey: string;
  timeoutMs?: number;
  rateLimiter?: PerKeyRateLimiter;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
}

export class TmsClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly keyHash: string;
  private readonly timeoutMs: number;
  private readonly rateLimiter: PerKeyRateLimiter;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep?: (ms: number) => Promise<void>;
  private readonly maxAttempts?: number;

  constructor(options: TmsClientOptions) {
    const env = getEnv();
    this.baseUrl = (options.baseUrl ?? env.TMS_BASE_URL).replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.keyHash = hashSensitive(options.apiKey);
    this.timeoutMs = options.timeoutMs ?? env.TMS_REQUEST_TIMEOUT_MS;
    this.rateLimiter = options.rateLimiter ?? sharedRateLimiter;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep;
    this.maxAttempts = options.maxAttempts;
  }

  static async createSandboxTenant(
    name: string,
    baseUrl?: string,
    fetchImpl: typeof fetch = fetch
  ): Promise<{ api_key: string; tenant_id?: string; [key: string]: unknown }> {
    const root = (baseUrl ?? getEnv().TMS_BASE_URL).replace(/\/+$/, "");
    const res = await fetchImpl(`${root}/v1/sandbox/tenants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      throw new TmsApiError(`Failed to create sandbox tenant (${res.status})`, {
        status: res.status,
      });
    }
    return (await res.json()) as { api_key: string; [key: string]: unknown };
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    options: {
      body?: unknown;
      idempotencyKey?: string;
      priority?: RequestPriority;
      maxAttempts?: number;
    } = {}
  ): Promise<T> {
    const isWrite = method === "POST";
    const priority = options.priority ?? (isWrite ? "high" : "normal");

    return withTmsRetry(
      async () => {
        await this.rateLimiter.acquire(this.keyHash, priority);

        const controller = new AbortController();
        const timeoutHandle = setTimeout(() => controller.abort(), this.timeoutMs);

        const headers: Record<string, string> = {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: "application/json",
        };
        if (options.body !== undefined) {
          headers["Content-Type"] = "application/json";
        }
        if (options.idempotencyKey) {
          headers["Idempotency-Key"] = options.idempotencyKey;
        }

        try {
          const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
            method,
            headers,
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
            signal: controller.signal,
          });

          const text = await response.text();
          let parsed: unknown = undefined;
          if (text) {
            try {
              parsed = JSON.parse(text);
            } catch {
              parsed = text;
            }
          }

          if (!response.ok) {
            throw new TmsApiError(`TMS ${method} ${path} failed (${response.status})`, {
              status: response.status,
              retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
              isWrite,
              responseBody: parsed,
            });
          }

          return parsed as T;
        } catch (err) {
          if (err instanceof TmsApiError) {
            throw err;
          }
          const isAbort =
            err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
          throw new TmsApiError(
            isAbort
              ? `TMS ${method} ${path} timed out after ${this.timeoutMs}ms`
              : `TMS ${method} ${path} network error`,
            {
              isTimeout: isAbort,
              isNetworkError: !isAbort,
              isWrite,
            }
          );
        } finally {
          clearTimeout(timeoutHandle);
        }
      },
      {
        maxAttempts: options.maxAttempts ?? this.maxAttempts ?? (isWrite ? 4 : 5),
        sleep: this.sleep,
        onRetry: (err, attempt, delayMs) => {
          logger.warn("Retrying TMS request", {
            method,
            path,
            attempt,
            delayMs,
            status: err.status,
            isTimeout: err.isTimeout,
            keyHashPrefix: this.keyHash.slice(0, 8),
          });
        },
      }
    );
  }

  async getNdrPage(params: {
    status?: "open" | "closed";
    page?: number;
    perPage?: number;
    awb?: string;
    priority?: RequestPriority;
  }): Promise<TmsPaginatedNdr> {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.page) qs.set("page", String(params.page));
    if (params.perPage) qs.set("per_page", String(params.perPage));
    if (params.awb) qs.set("awb", params.awb);

    const raw = await this.request<unknown>("GET", `/v1/ndr?${qs.toString()}`, {
      priority: params.priority ?? "normal",
    });
    return TmsPaginatedNdrSchema.parse(raw);
  }

  async getNdrByAwb(awb: string, priority: RequestPriority = "high"): Promise<TmsNdrEvent | null> {
    const res = await this.getNdrPage({ awb, perPage: 10, priority });
    return res.data.find((item) => item.awb === awb) ?? res.data[0] ?? null;
  }

  async getShipment(
    awb: string,
    priority: RequestPriority = "high"
  ): Promise<TmsShipmentResponse> {
    return this.request<TmsShipmentResponse>(
      "GET",
      `/v1/shipments/${encodeURIComponent(awb)}`,
      { priority }
    );
  }

  async checkPincode(
    pincode: string,
    priority: RequestPriority = "high"
  ): Promise<TmsPincodeResponse> {
    return this.request<TmsPincodeResponse>(
      "GET",
      `/v1/pincodes/${encodeURIComponent(pincode)}`,
      { priority }
    );
  }

  async reattempt(
    awb: string,
    payload: ReattemptRequest,
    idempotencyKey: string
  ): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/reattempt`,
      { body: payload, idempotencyKey, priority: "high" }
    );
  }

  async updateAddress(
    awb: string,
    payload: AddressUpdateRequest,
    idempotencyKey: string
  ): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/address`,
      { body: payload, idempotencyKey, priority: "high" }
    );
  }

  async switchToPrepaid(
    awb: string,
    idempotencyKey: string
  ): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`,
      { body: { mode: "prepaid" }, idempotencyKey, priority: "high" }
    );
  }

  async confirmRto(
    awb: string,
    reason: string,
    idempotencyKey: string
  ): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/rto`,
      { body: { reason }, idempotencyKey, priority: "high" }
    );
  }

  async optOut(awb: string, idempotencyKey: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/opt-out`,
      { body: {}, idempotencyKey, priority: "high" }
    );
  }

  async registerWebhook(url: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>("POST", "/v1/webhooks", {
      body: { url },
      priority: "normal",
    });
  }

  async createSandboxNdr(payload: {
    reason_code: string;
    language: string;
    customer_name: string;
  }): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>("POST", "/v1/sandbox/ndr", {
      body: payload,
      priority: "high",
    });
  }
}
