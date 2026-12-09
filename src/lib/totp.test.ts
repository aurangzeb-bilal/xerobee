import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUri,
  totpCode,
  verifyTotp,
} from "./totp";

// The RFC 6238 test secret, "12345678901234567890" in ASCII.
const secret = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP", () => {
  it("matches the RFC 6238 SHA-1 test vectors", () => {
    const vectors: [number, string][] = [
      [59, "287082"],
      [1111111109, "081804"],
      [1111111111, "050471"],
      [1234567890, "005924"],
      [2000000000, "279037"],
      [20000000000, "353130"],
    ];
    for (const [seconds, code] of vectors) {
      expect(totpCode(secret, Math.floor(seconds / 30))).toBe(code);
    }
  });

  it("round-trips base32", () => {
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode("gezd gnbv-gy3t qojq").toString()).toBe("1234567890");
    const random = generateTotpSecret();
    expect(random).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(random))).toBe(random);
  });

  it("accepts the current code and one step either side", () => {
    const now = 1_800_000_015_000;
    const step = Math.floor(now / 30_000);
    expect(verifyTotp(secret, totpCode(secret, step), null, now)).toBe(step);
    expect(verifyTotp(secret, totpCode(secret, step - 1), null, now)).toBe(step - 1);
    expect(verifyTotp(secret, totpCode(secret, step + 1), null, now)).toBe(step + 1);
    expect(verifyTotp(secret, totpCode(secret, step - 2), null, now)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step + 2), null, now)).toBeNull();
  });

  it("refuses a code that was already used", () => {
    const now = 1_800_000_015_000;
    const step = Math.floor(now / 30_000);
    const code = totpCode(secret, step);
    expect(verifyTotp(secret, code, step, now)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step - 1), step, now)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step + 1), step, now)).toBe(step + 1);
  });

  it("refuses anything that is not six digits", () => {
    for (const bad of ["", "12345", "1234567", "abcdef", "12 345"]) {
      expect(verifyTotp(secret, bad, null)).toBeNull();
    }
  });

  it("builds an authenticator link", () => {
    expect(otpauthUri("ABC", "me@example.com")).toBe(
      "otpauth://totp/Xerobee%3Ame%40example.com?secret=ABC&issuer=Xerobee&algorithm=SHA1&digits=6&period=30",
    );
  });
});

describe("recovery codes", () => {
  it("generates distinct codes in the expected shape", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
  });

  it("normalizes however the code is typed", () => {
    expect(normalizeRecoveryCode(" K7M2Q 9XW4D ")).toBe("k7m2q-9xw4d");
    expect(normalizeRecoveryCode("k7m2q-9xw4d")).toBe("k7m2q-9xw4d");
  });
});
