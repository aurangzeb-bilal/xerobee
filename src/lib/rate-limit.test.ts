import { describe, expect, it } from "vitest";
import { RateLimiter, clientAddress, rateLimitHeaders } from "./rate-limit";

function clock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: (ms: number) => (time += ms) };
}

describe("rate limiter", () => {
  it("allows up to the limit, then refuses", () => {
    const c = clock();
    const limiter = new RateLimiter(3, 60, c.now);
    expect(limiter.take("k")).toMatchObject({ allowed: true, limit: 3, remaining: 2 });
    expect(limiter.take("k").remaining).toBe(1);
    expect(limiter.take("k").remaining).toBe(0);
    const refused = limiter.take("k");
    expect(refused).toMatchObject({ allowed: false, remaining: 0 });
    expect(refused.retryAfterSeconds).toBe(20);
  });

  it("refills evenly over the window", () => {
    const c = clock();
    const limiter = new RateLimiter(60, 60, c.now);
    for (let i = 0; i < 60; i++) limiter.take("k");
    expect(limiter.take("k").allowed).toBe(false);
    c.advance(1000);
    expect(limiter.take("k").allowed).toBe(true);
    expect(limiter.take("k").allowed).toBe(false);
    c.advance(60_000);
    expect(limiter.take("k")).toMatchObject({ allowed: true, remaining: 59 });
  });

  it("never holds more than the limit after a long idle period", () => {
    const c = clock();
    const limiter = new RateLimiter(2, 60, c.now);
    limiter.take("k");
    c.advance(3_600_000);
    expect(limiter.take("k").remaining).toBe(1);
  });

  it("peeks without spending", () => {
    const limiter = new RateLimiter(1, 60, clock().now);
    expect(limiter.peek("k").allowed).toBe(true);
    expect(limiter.peek("k").allowed).toBe(true);
    limiter.take("k");
    expect(limiter.peek("k")).toMatchObject({ allowed: false, retryAfterSeconds: 60 });
  });

  it("tracks each key separately", () => {
    const limiter = new RateLimiter(1, 60, clock().now);
    expect(limiter.take("a").allowed).toBe(true);
    expect(limiter.take("a").allowed).toBe(false);
    expect(limiter.take("b").allowed).toBe(true);
  });

});

describe("helpers", () => {
  it("reads the client address from the proxy header", () => {
    const withHeader = new Request("http://x/", { headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" } });
    expect(clientAddress(withHeader)).toBe("203.0.113.7");
    expect(clientAddress(new Request("http://x/"))).toBe("unknown");
  });

  it("adds Retry-After only when refused", () => {
    expect(rateLimitHeaders({ allowed: true, limit: 5, remaining: 4, retryAfterSeconds: 0 })).toEqual({
      "X-RateLimit-Limit": "5",
      "X-RateLimit-Remaining": "4",
    });
    expect(rateLimitHeaders({ allowed: false, limit: 5, remaining: 0, retryAfterSeconds: 7 })["Retry-After"]).toBe("7");
  });
});
