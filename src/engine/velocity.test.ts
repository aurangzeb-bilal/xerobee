import { describe, expect, it } from "vitest";
import { describeLimit, limitKey, limitOutcome, normalizeLimitValue, type EngineLimit } from "./velocity";

const limit = (over: Partial<EngineLimit>): EngineLimit => ({
  id: "l1",
  scope: "phone_prefix",
  value: "+923",
  maxCount: 3,
  windowSeconds: 600,
  enabled: true,
  preview: false,
  ...over,
});

const phone = (e164: string, country: string) => ({ phone: { e164, country } });
const email = (normalized: string) => ({ email: { normalized, domain: normalized.split("@")[1] } });

describe("limitKey", () => {
  it("groups numbers under a prefix", () => {
    expect(limitKey(limit({}), phone("+923001234567", "PK"))).toBe("+923");
    expect(limitKey(limit({}), phone("+923459999999", "PK"))).toBe("+923");
    expect(limitKey(limit({}), phone("+447400123456", "GB"))).toBeNull();
  });

  it("counts each number on its own", () => {
    const l = limit({ scope: "phone_number", value: "" });
    expect(limitKey(l, phone("+447400123456", "GB"))).toBe("+447400123456");
    expect(limitKey(l, phone("+447400123457", "GB"))).not.toBe(limitKey(l, phone("+447400123456", "GB")));
  });

  it("counts one country, or every country separately when no country is set", () => {
    expect(limitKey(limit({ scope: "phone_country", value: "PK" }), phone("+923001234567", "PK"))).toBe("PK");
    expect(limitKey(limit({ scope: "phone_country", value: "PK" }), phone("+447400123456", "GB"))).toBeNull();
    expect(limitKey(limit({ scope: "phone_country", value: "" }), phone("+447400123456", "GB"))).toBe("GB");
  });

  it("groups addresses by domain, including subdomains of a named domain", () => {
    const named = limit({ scope: "email_domain", value: "mail.ru" });
    expect(limitKey(named, email("a@mail.ru"))).toBe("mail.ru");
    expect(limitKey(named, email("a@corp.mail.ru"))).toBe("mail.ru");
    expect(limitKey(named, email("a@notmail.ru"))).toBeNull();
    expect(limitKey(limit({ scope: "email_domain", value: "" }), email("a@gmail.com"))).toBe("gmail.com");
    expect(limitKey(limit({ scope: "email_address", value: "" }), email("a@gmail.com"))).toBe("a@gmail.com");
  });

  it("ignores paused limits, the other channel, and values that could not be parsed", () => {
    expect(limitKey(limit({ enabled: false }), phone("+923001234567", "PK"))).toBeNull();
    expect(limitKey(limit({}), email("a@gmail.com"))).toBeNull();
    expect(limitKey(limit({ scope: "phone_number" }), { phone: { e164: null, country: null } })).toBeNull();
    expect(limitKey(limit({ scope: "email_domain", value: "" }), { email: { normalized: null, domain: null } })).toBeNull();
  });
});

describe("limitOutcome", () => {
  it("lets through exactly maxCount checks", () => {
    expect(limitOutcome([{ limit: limit({}), count: 2 }]).blockedBy).toBeNull();
    expect(limitOutcome([{ limit: limit({}), count: 3 }]).blockedBy?.id).toBe("l1");
  });

  it("reports a preview limit without blocking", () => {
    const outcome = limitOutcome([{ limit: limit({ preview: true }), count: 9 }]);
    expect(outcome.blockedBy).toBeNull();
    expect(outcome.previewBy?.id).toBe("l1");
    expect(outcome.exceeded).toHaveLength(1);
  });

  it("prefers an enforced limit over one in preview", () => {
    const outcome = limitOutcome([
      { limit: limit({ id: "p", preview: true }), count: 9 },
      { limit: limit({ id: "e" }), count: 9 },
    ]);
    expect(outcome.blockedBy?.id).toBe("e");
    expect(outcome.previewBy).toBeNull();
    expect(outcome.exceeded.map((l) => l.id)).toEqual(["p", "e"]);
  });
});

describe("normalizeLimitValue", () => {
  it("requires a prefix and tidies it", () => {
    expect(normalizeLimitValue("phone_prefix", "")).toMatchObject({ ok: false });
    expect(normalizeLimitValue("phone_prefix", "+92 3")).toEqual({ ok: true, value: "+923" });
  });

  it("accepts an empty country or domain and checks a given one", () => {
    expect(normalizeLimitValue("phone_country", "")).toEqual({ ok: true, value: "" });
    expect(normalizeLimitValue("phone_country", "pk")).toEqual({ ok: true, value: "PK" });
    expect(normalizeLimitValue("phone_country", "Pakistan")).toMatchObject({ ok: false });
    expect(normalizeLimitValue("email_domain", "@Mail.RU")).toEqual({ ok: true, value: "mail.ru" });
  });

  it("drops a value where none is used and rejects unknown scopes", () => {
    expect(normalizeLimitValue("phone_number", "+447400123456")).toEqual({ ok: true, value: "" });
    expect(normalizeLimitValue("ip", "1.2.3.4")).toMatchObject({ ok: false });
  });
});

describe("describeLimit", () => {
  it("says what is counted", () => {
    expect(describeLimit("phone_prefix", "+923")).toBe("Phone numbers starting +923");
    expect(describeLimit("phone_country", "")).toBe("Phone numbers in any one country");
    expect(describeLimit("email_domain", "mail.ru")).toBe("Email addresses on mail.ru");
  });
});
