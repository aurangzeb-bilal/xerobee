import { describe, expect, it } from "vitest";
import { overriddenListEntry, ruleDomain } from "./overrides";

const list = (domain: string) => (domain === "yopmail.com" || domain.endsWith(".yopmail.com") ? "yopmail.com" : null);
const rule = (matchType: string, value: string, action: string, extra: object = {}) => ({
  channel: "email",
  matchType,
  value,
  action,
  enabled: true,
  preview: false,
  ...extra,
});

describe("rule domain", () => {
  it("finds the domain a rule names", () => {
    expect(ruleDomain(rule("domain", "yopmail.com", "allow"))).toBe("yopmail.com");
    expect(ruleDomain(rule("exact", "heba@yopmail.com", "allow"))).toBe("yopmail.com");
    expect(ruleDomain(rule("pattern", "test*@yopmail.com", "block"))).toBe("yopmail.com");
    expect(ruleDomain(rule("pattern", "*@*.ru", "block"))).toBeNull();
    expect(ruleDomain(rule("pattern", "admin*", "block"))).toBeNull();
    expect(ruleDomain({ channel: "phone", matchType: "prefix", value: "+44" })).toBeNull();
  });
});

describe("conflicts with the built-in list", () => {
  it("flags allow rules and preview rules on a listed domain", () => {
    expect(overriddenListEntry(rule("domain", "yopmail.com", "allow"), true, list)).toBe("yopmail.com");
    expect(overriddenListEntry(rule("exact", "heba@yopmail.com", "allow"), true, list)).toBe("yopmail.com");
    expect(overriddenListEntry(rule("domain", "yopmail.com", "block", { preview: true }), true, list)).toBe("yopmail.com");
    expect(overriddenListEntry(rule("domain", "mx.yopmail.com", "allow"), true, list)).toBe("yopmail.com");
  });

  it("does not flag rules that agree with the list or do nothing", () => {
    expect(overriddenListEntry(rule("domain", "yopmail.com", "block"), true, list)).toBeNull();
    expect(overriddenListEntry(rule("domain", "yopmail.com", "allow", { enabled: false }), true, list)).toBeNull();
    expect(overriddenListEntry(rule("domain", "gmail.com", "allow"), true, list)).toBeNull();
  });

  it("flags nothing when the list is not blocking", () => {
    expect(overriddenListEntry(rule("domain", "yopmail.com", "allow"), false, list)).toBeNull();
  });
});
