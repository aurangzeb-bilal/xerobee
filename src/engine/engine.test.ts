import { describe, expect, it } from "vitest";
import { checkEmail } from "./email";
import { checkPhone } from "./phone";
import { normalizeRuleValue } from "./rules";
import { maskEmail, maskPhone } from "./mask";
import type { EmailOptions, EngineRule } from "./types";

let seq = 0;
function rule(channel: string, matchType: string, value: string, action: string): EngineRule {
  return { id: `r${++seq}`, channel, matchType, value, action, enabled: true };
}

const options: EmailOptions = {
  blockDisposable: true,
  checkMx: true,
  isDisposable: (d) => d === "mailinator.com",
  resolveMx: async (d) => (d === "nomx.example" ? "missing" : d === "flaky.example" ? "unknown" : "ok"),
};

describe("email", () => {
  it("allows an ordinary address", async () => {
    const r = await checkEmail(" Jane.Doe@Example.com ", [], options);
    expect(r).toMatchObject({ valid: true, decision: "allow", reason: "ok", normalized: "jane.doe@example.com" });
  });

  it("rejects bad syntax", async () => {
    for (const bad of ["nope", "a@b", "a..b@example.com", ".a@example.com", "a b@example.com", "a@-x.com"]) {
      expect((await checkEmail(bad, [], options)).reason).toBe("invalid_syntax");
    }
  });

  it("blocks a domain and its subdomains", async () => {
    const rules = [rule("email", "domain", "mail.ru", "block")];
    expect((await checkEmail("ivan@mail.ru", rules, options)).reason).toBe("rule_blocked");
    expect((await checkEmail("ivan@corp.mail.ru", rules, options)).reason).toBe("rule_blocked");
    expect((await checkEmail("ivan@notmail.ru", rules, options)).decision).toBe("allow");
  });

  it("lets an exact allow override a domain block", async () => {
    const rules = [rule("email", "domain", "mail.ru", "block"), rule("email", "exact", "partner@mail.ru", "allow")];
    const r = await checkEmail("partner@mail.ru", rules, options);
    expect(r).toMatchObject({ decision: "allow", reason: "rule_allowed", rule_id: rules[1].id });
  });

  it("prefers allow when two rules are equally specific", async () => {
    const rules = [rule("email", "domain", "mail.ru", "block"), rule("email", "domain", "mail.ru", "allow")];
    expect((await checkEmail("a@mail.ru", rules, options)).decision).toBe("allow");
  });

  it("matches wildcard patterns", async () => {
    const rules = [rule("email", "pattern", "*+*@gmail.com", "block")];
    expect((await checkEmail("a+b@gmail.com", rules, options)).decision).toBe("block");
    expect((await checkEmail("ab@gmail.com", rules, options)).decision).toBe("allow");
  });

  it("blocks disposable domains unless a rule allows them", async () => {
    expect((await checkEmail("x@mailinator.com", [], options)).reason).toBe("disposable_domain");
    const rules = [rule("email", "domain", "mailinator.com", "allow")];
    expect((await checkEmail("x@mailinator.com", rules, options)).decision).toBe("allow");
    expect((await checkEmail("x@mailinator.com", [], { ...options, blockDisposable: false })).decision).toBe("allow");
  });

  it("blocks domains with no mail server but not on a DNS failure", async () => {
    expect(await checkEmail("x@nomx.example", [], options)).toMatchObject({ valid: false, reason: "no_mail_server" });
    expect((await checkEmail("x@flaky.example", [], options)).decision).toBe("allow");
  });

  it("ignores disabled rules and phone rules", async () => {
    const rules = [{ ...rule("email", "domain", "mail.ru", "block"), enabled: false }, rule("phone", "prefix", "+44", "block")];
    expect((await checkEmail("a@mail.ru", rules, options)).decision).toBe("allow");
  });
});

describe("phone", () => {
  it("accepts a valid UK mobile in several formats", () => {
    for (const input of ["+447400123456", "+44 7400 123456", "00447400123456", "447400123456"]) {
      expect(checkPhone(input, [])).toMatchObject({
        valid: true,
        decision: "allow",
        e164: "+447400123456",
        country: "GB",
        line_type: "mobile",
      });
    }
  });

  it("rejects invalid numbers", () => {
    expect(checkPhone("+44123", [])).toMatchObject({ valid: false, reason: "invalid_number" });
    expect(checkPhone("hello", [])).toMatchObject({ valid: false, reason: "invalid_number" });
  });

  it("blocks by prefix, with the longest prefix winning", () => {
    const rules = [rule("phone", "prefix", "+4474", "block"), rule("phone", "prefix", "+447400", "allow")];
    expect(checkPhone("+447400123456", rules)).toMatchObject({ decision: "allow", rule_id: rules[1].id });
    expect(checkPhone("+447411123456", rules)).toMatchObject({ decision: "block", rule_id: rules[0].id });
  });

  it("names a prefix rule even when the number itself is invalid", () => {
    const rules = [rule("phone", "prefix", "+445428", "block")];
    const r = checkPhone("+4454281", rules);
    expect(r).toMatchObject({ valid: false, decision: "block", reason: "rule_blocked", rule_id: rules[0].id });
  });

  it("blocks by country and lets an exact allow through", () => {
    const rules = [rule("phone", "country", "GB", "block"), rule("phone", "exact", "+447400123456", "allow")];
    expect(checkPhone("+447400123456", rules).decision).toBe("allow");
    expect(checkPhone("+447400123457", rules).decision).toBe("block");
    expect(checkPhone("+14155552671", rules).decision).toBe("allow");
  });

  it("blocks by line type", () => {
    const rules = [rule("phone", "line_type", "mobile", "block")];
    expect(checkPhone("+447400123456", rules).decision).toBe("block");
  });
});

describe("rule values", () => {
  it("normalizes what the dashboard saves", () => {
    expect(normalizeRuleValue("email", "domain", " @Mail.RU ")).toEqual({ ok: true, value: "mail.ru" });
    expect(normalizeRuleValue("email", "exact", "A@B.com")).toEqual({ ok: true, value: "a@b.com" });
    expect(normalizeRuleValue("phone", "prefix", "+44 5428")).toEqual({ ok: true, value: "+445428" });
    expect(normalizeRuleValue("phone", "country", "gb")).toEqual({ ok: true, value: "GB" });
    expect(normalizeRuleValue("phone", "line_type", "Fixed line")).toEqual({ ok: true, value: "fixed_line" });
  });

  it("rejects values that could never match", () => {
    expect(normalizeRuleValue("email", "domain", "not a domain").ok).toBe(false);
    expect(normalizeRuleValue("email", "pattern", "nostar@x.com").ok).toBe(false);
    expect(normalizeRuleValue("phone", "prefix", "abc").ok).toBe(false);
    expect(normalizeRuleValue("phone", "country", "ZZ").ok).toBe(false);
    expect(normalizeRuleValue("phone", "exact", "+44123").ok).toBe(false);
    expect(normalizeRuleValue("sms", "prefix", "+44").ok).toBe(false);
  });
});

describe("masking", () => {
  it("hides most of the value", () => {
    expect(maskEmail("jane.doe@example.com")).toBe("ja***@example.com");
    expect(maskPhone("+447400123456")).toBe("+447400****56");
  });
});
