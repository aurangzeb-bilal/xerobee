import { describe, expect, it } from "vitest";
import { computeSignature, verifySignature } from "./signing";

const secret = "xbs_test_secret";
const body = '{"email":"someone@example.com"}';
const now = 1_800_000_000;

describe("request signing", () => {
  it("matches a known HMAC-SHA256 value", () => {
    // Reference: printf '%s' '1800000000.{"email":"someone@example.com"}' | openssl dgst -sha256 -hmac xbs_test_secret
    expect(computeSignature(secret, String(now), body)).toBe(
      "df78eba137c1d9b0b7086d843b7cda2dcb90158d2d13c279e1cccaf100ac4921",
    );
  });

  it("accepts a correct signature inside the time window", () => {
    const sig = computeSignature(secret, String(now), body);
    expect(verifySignature(secret, String(now), body, sig, now)).toBe("ok");
    expect(verifySignature(secret, String(now), body, sig.toUpperCase(), now + 299)).toBe("ok");
  });

  it("rejects a changed body, secret, or timestamp", () => {
    const sig = computeSignature(secret, String(now), body);
    expect(verifySignature(secret, String(now), body + " ", sig, now)).toBe("mismatch");
    expect(verifySignature("other", String(now), body, sig, now)).toBe("mismatch");
    expect(verifySignature(secret, String(now + 1), body, sig, now)).toBe("mismatch");
    expect(verifySignature(secret, String(now), body, "nonsense", now)).toBe("mismatch");
  });

  it("rejects requests outside the time window", () => {
    const sig = computeSignature(secret, String(now), body);
    expect(verifySignature(secret, String(now), body, sig, now + 301)).toBe("expired");
    expect(verifySignature(secret, String(now), body, sig, now - 301)).toBe("expired");
    expect(verifySignature(secret, "yesterday", body, sig, now)).toBe("bad_timestamp");
  });
});
