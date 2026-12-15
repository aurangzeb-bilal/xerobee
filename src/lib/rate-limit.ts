// Token-bucket rate limiter held in memory. Each key gets a bucket of `limit`
// tokens that refills evenly over `windowSeconds`; a request spends one token.
// State lives in this process, so with several app instances each one enforces
// its own copy of the limit.

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  // Seconds until a request would be allowed again (0 when allowed).
  retryAfterSeconds: number;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

const MAX_TRACKED_KEYS = 50_000;

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly refillPerMs: number;

  constructor(
    readonly limit: number,
    windowSeconds: number,
    private readonly now: () => number = Date.now,
  ) {
    this.refillPerMs = limit / (windowSeconds * 1000);
  }

  private refill(key: string): Bucket {
    const time = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= MAX_TRACKED_KEYS) this.prune(time);
      bucket = { tokens: this.limit, updatedAt: time };
      this.buckets.set(key, bucket);
    } else {
      bucket.tokens = Math.min(this.limit, bucket.tokens + (time - bucket.updatedAt) * this.refillPerMs);
      bucket.updatedAt = time;
    }
    return bucket;
  }

  private result(bucket: Bucket, allowed: boolean): RateLimitResult {
    return {
      allowed,
      limit: this.limit,
      remaining: Math.max(0, Math.floor(bucket.tokens)),
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((1 - bucket.tokens) / this.refillPerMs / 1000)),
    };
  }

  // Spends one token if one is available.
  take(key: string): RateLimitResult {
    const bucket = this.refill(key);
    if (bucket.tokens < 1) return this.result(bucket, false);
    bucket.tokens -= 1;
    return this.result(bucket, true);
  }

  // Reports whether a request would be allowed, without spending anything.
  peek(key: string): RateLimitResult {
    const bucket = this.refill(key);
    return this.result(bucket, bucket.tokens >= 1);
  }

  // Drops buckets that have fully refilled; they carry no information.
  private prune(time: number) {
    for (const [key, bucket] of this.buckets) {
      if (bucket.tokens + (time - bucket.updatedAt) * this.refillPerMs >= this.limit) this.buckets.delete(key);
    }
    // Still full of active keys: start over rather than grow without bound.
    if (this.buckets.size >= MAX_TRACKED_KEYS) this.buckets.clear();
  }
}

function envLimit(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

// One limiter set per process, surviving dev-mode hot reloads.
const globalStore = globalThis as unknown as {
  __xerobeeLimiters?: { failedAuthPerIp: RateLimiter; failedLoginPerIp: RateLimiter };
};

export function limiters() {
  if (!globalStore.__xerobeeLimiters) {
    globalStore.__xerobeeLimiters = {
      // Rejected credentials per client address per minute, to slow down key guessing.
      failedAuthPerIp: new RateLimiter(envLimit("RATE_LIMIT_FAILED_AUTH_PER_MINUTE", 20), 60),
      // Failed dashboard sign-ins per client address per 15 minutes.
      failedLoginPerIp: new RateLimiter(envLimit("RATE_LIMIT_FAILED_LOGINS_PER_15_MINUTES", 10), 15 * 60),
    };
  }
  return globalStore.__xerobeeLimiters;
}

// Checks per API key per minute come from the organisation's plan. This is the
// limiter for one such rate. One limiter per distinct rate, so a
// change of plan takes effect on the next request.
const perKeyByRate = new Map<number, RateLimiter>();

export function perKeyLimiter(ratePerMinute: number): RateLimiter {
  let limiter = perKeyByRate.get(ratePerMinute);
  if (!limiter) {
    limiter = new RateLimiter(ratePerMinute, 60);
    perKeyByRate.set(ratePerMinute, limiter);
  }
  return limiter;
}

// The app sits behind a reverse proxy that sets X-Forwarded-For to the real client address.
export function addressFromHeaders(headers: { get(name: string): string | null }): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export function clientAddress(request: Request): string {
  return addressFromHeaders(request.headers);
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    ...(result.allowed ? {} : { "Retry-After": String(result.retryAfterSeconds) }),
  };
}
