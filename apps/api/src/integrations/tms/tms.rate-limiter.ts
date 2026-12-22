export type RequestPriority = "high" | "normal";

interface QueueWaiter {
  priority: RequestPriority;
  resolve: () => void;
}

interface TenantBucket {
  timestamps: number[];
  waiters: QueueWaiter[];
  timer: NodeJS.Timeout | null;
}

/**
 * Per-TMS-API-key sliding-window rate limiter (default <= 26 req/min, safely under 30/min).
 * High-priority traffic (eval / customer recovery) is dispatched ahead of background polling.
 */
export class PerKeyRateLimiter {
  private readonly buckets = new Map<string, TenantBucket>();
  private readonly windowMs: number;
  private readonly maxRequests: number;

  constructor(maxRequestsPerMin = 26, windowMs = 60_000) {
    this.maxRequests = Math.max(1, maxRequestsPerMin);
    this.windowMs = windowMs;
  }

  async acquire(keyId: string, priority: RequestPriority = "normal"): Promise<void> {
    const bucket = this.getBucket(keyId);
    this.prune(bucket, Date.now());

    if (bucket.timestamps.length < this.maxRequests && bucket.waiters.length === 0) {
      bucket.timestamps.push(Date.now());
      return;
    }

    await new Promise<void>((resolve) => {
      const waiter: QueueWaiter = { priority, resolve };
      if (priority === "high") {
        // Insert before first normal waiter while keeping FIFO within high priority
        const idx = bucket.waiters.findIndex((w) => w.priority === "normal");
        if (idx === -1) bucket.waiters.push(waiter);
        else bucket.waiters.splice(idx, 0, waiter);
      } else {
        bucket.waiters.push(waiter);
      }
      this.scheduleDrain(bucket);
    });
  }

  private getBucket(keyId: string): TenantBucket {
    let bucket = this.buckets.get(keyId);
    if (!bucket) {
      bucket = { timestamps: [], waiters: [], timer: null };
      this.buckets.set(keyId, bucket);
    }
    return bucket;
  }

  private prune(bucket: TenantBucket, now: number): void {
    const cutoff = now - this.windowMs;
    while (bucket.timestamps.length > 0 && bucket.timestamps[0] <= cutoff) {
      bucket.timestamps.shift();
    }
  }

  private scheduleDrain(bucket: TenantBucket): void {
    if (bucket.timer) return;
    const now = Date.now();
    this.prune(bucket, now);

    if (bucket.waiters.length === 0) return;

    if (bucket.timestamps.length < this.maxRequests) {
      const next = bucket.waiters.shift()!;
      bucket.timestamps.push(now);
      next.resolve();
      if (bucket.waiters.length > 0) {
        this.scheduleDrain(bucket);
      }
      return;
    }

    const waitMs = Math.max(25, bucket.timestamps[0] + this.windowMs - now + 10);
    bucket.timer = setTimeout(() => {
      bucket.timer = null;
      this.scheduleDrain(bucket);
    }, waitMs);
    bucket.timer.unref?.();
  }
}
