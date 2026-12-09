import crypto from "node:crypto";

// Requests older or newer than this are rejected, which limits how long a captured request can be replayed.
export const MAX_CLOCK_SKEW_SECONDS = 300;

// The signature covers the timestamp and the exact bytes of the body: HMAC-SHA256(secret, "<timestamp>.<body>"), hex.
export function computeSignature(secret: string, timestamp: string, body: string): string {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export type SignatureCheck = "ok" | "bad_timestamp" | "expired" | "mismatch";

export function verifySignature(
  secret: string,
  timestamp: string,
  body: string,
  signature: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): SignatureCheck {
  if (!/^\d{1,12}$/.test(timestamp)) return "bad_timestamp";
  if (Math.abs(nowSeconds - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) return "expired";

  const expected = Buffer.from(computeSignature(secret, timestamp, body), "hex");
  const actual = /^[0-9a-f]{64}$/i.test(signature) ? Buffer.from(signature, "hex") : Buffer.alloc(0);
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return "mismatch";
  return "ok";
}
