import { TmsApiError } from "./tms.types";

export interface RetryOptions {
  maxAttempts?: number;
  baseDelaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  onRetry?: (err: TmsApiError, attempt: number, delayMs: number) => void;
}

const DEFAULT_DELAYS_MS = [500, 1000, 2000, 4000];

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

export async function withTmsRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const baseDelays = options.baseDelaysMs ?? DEFAULT_DELAYS_MS;
  const maxAttempts = options.maxAttempts ?? baseDelays.length + 1;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (err) {
      lastError = err;
      const tmsErr = err instanceof TmsApiError ? err : null;
      const canRetry = tmsErr ? tmsErr.isRetryable : false;

      if (!canRetry || attempt >= maxAttempts) {
        throw err;
      }

      const backoffBase =
        baseDelays[Math.min(attempt - 1, baseDelays.length - 1)] ?? 4000;
      const jittered = Math.round(backoffBase * (0.5 + random()));
      const delayMs =
        tmsErr?.status === 429 && tmsErr.retryAfterMs !== undefined
          ? Math.min(tmsErr.retryAfterMs, 65_000)
          : jittered;

      options.onRetry?.(tmsErr!, attempt, delayMs);
      await sleep(delayMs);
    }
  }

  throw lastError;
}
