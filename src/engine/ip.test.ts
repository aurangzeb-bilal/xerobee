import { describe, expect, it } from "vitest";
import { checkIp, formatIp, formatRange, inRange, parseIp, parseRange } from "./ip";
import { maskIp } from "./mask";
import { normalizeRuleValue } from "./rules";
import type { EngineRule } from "./types";

let n = 0;
const rule = (matchType: string, value: string, action: string, extra: Partial<EngineRule> = {}): EngineRule => ({
  id: `r${++n}`,
  channel: "ip",
  matchType,
  value,
  action,
  enabled: true,
  ...extra,
});
const text = (input: string) => {
  const ip = parseIp(input);
  return ip ? formatIp(ip) : null;
};

describe("parseIp", () => {
  it("reads IPv4 and rejects malformed addresses", () => {
    expect(text("203.0.113.7")).toBe("203.0.113.7");
    expect(text(" 10.0.0.1 ")).toBe("10.0.0.1");
    for (const bad of ["256.1.1.1", "1.2.3", "1.2.3.4.5", "01.2.3.4", "1.2.3.x", "", "example.com", "1.2.3.4:80"]) {
      expect(text(bad), bad).toBeNull();
    }
  });

  it("reads IPv6 and writes it in one canonical form", () => {
    expect(text("2001:0DB8:0000:0000:0000:0000:0000:0001")).toBe("2001:db8::1");
    expect(text("2001:db8::1")).toBe("2001:db8::1");
    expect(text("::1")).toBe("::1");
    expect(text("::")).toBe("::");
    expect(text("fe80::1:0:0:1")).toBe("fe80::1:0:0:1");
    expect(text("1:2:3:4:5:6:7:8")).toBe("1:2:3:4:5:6:7:8");
    for (const bad of ["1::2::3", "1:2:3:4:5:6:7", "1:2:3:4:5:6:7:8:9", "12345::", "g::1", "fe80::1%eth0", "::1::"]) {
      expect(text(bad), bad).toBeNull();
    }
  });

  it("treats an IPv4 address written as IPv6 as the IPv4 address", () => {
    expect(text("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(text("::ffff:cb00:7107")).toBe("203.0.113.7");
    expect(text("64:ff9b::203.0.113.7")).toBe("64:ff9b::cb00:7107");
  });
});

describe("ranges", () => {
  it("clears the bits beyond the prefix", () => {
    expect(formatRange(parseRange("203.0.113.77/24")!)).toBe("203.0.113.0/24");
    expect(formatRange(parseRange("10.200.3.4/12")!)).toBe("10.192.0.0/12");
    expect(formatRange(parseRange("2001:db8:abcd::1/32")!)).toBe("2001:db8::/32");
  });

  it("rejects ranges it cannot read", () => {
    for (const bad of ["203.0.113.0", "203.0.113.0/33", "2001:db8::/129", "203.0.113.0/", "203.0.113.0/2x", "::ffff:1.2.3.0/120"]) {
      expect(parseRange(bad), bad).toBeNull();
    }
  });

  it("matches addresses inside the range only, and never across versions", () => {
    const r = parseRange("203.0.113.64/26")!;
    expect(inRange(parseIp("203.0.113.64")!, r)).toBe(true);
    expect(inRange(parseIp("203.0.113.127")!, r)).toBe(true);
    expect(inRange(parseIp("203.0.113.128")!, r)).toBe(false);
    expect(inRange(parseIp("203.0.113.63")!, r)).toBe(false);
    expect(inRange(parseIp("2001:db8::1")!, r)).toBe(false);
    expect(inRange(parseIp("8.8.8.8")!, parseRange("0.0.0.0/0")!)).toBe(true);
    expect(inRange(parseIp("2001:db8:ffff::9")!, parseRange("2001:db8::/32")!)).toBe(true);
    expect(inRange(parseIp("2001:db9::9")!, parseRange("2001:db8::/32")!)).toBe(false);
  });
});

describe("checkIp", () => {
  it("allows an address no rule mentions", () => {
    expect(checkIp("198.51.100.4", [])).toMatchObject({ decision: "allow", reason: "ok", normalized: "198.51.100.4" });
  });

  it("never blocks on an address it cannot read", () => {
    const rules = [rule("range", "0.0.0.0/0", "block")];
    expect(checkIp("not-an-ip", rules)).toMatchObject({ valid: false, decision: "allow", reason: "invalid_ip" });
  });

  it("blocks by exact address and by range", () => {
    expect(checkIp("203.0.113.7", [rule("exact", "203.0.113.7", "block")])).toMatchObject({ decision: "block", reason: "rule_blocked" });
    expect(checkIp("203.0.113.200", [rule("range", "203.0.113.0/24", "block")]).decision).toBe("block");
    expect(checkIp("203.0.114.1", [rule("range", "203.0.113.0/24", "block")]).decision).toBe("allow");
  });

  it("lets an exact allow override a blocked range, and a narrow range override a wide one", () => {
    const rules = [rule("range", "203.0.113.0/24", "block"), rule("exact", "203.0.113.7", "allow")];
    expect(checkIp("203.0.113.7", rules)).toMatchObject({ decision: "allow", reason: "rule_allowed" });
    expect(checkIp("203.0.113.8", rules).decision).toBe("block");
    const nested = [rule("range", "10.0.0.0/8", "allow"), rule("range", "10.1.0.0/16", "block")];
    expect(checkIp("10.1.2.3", nested).decision).toBe("block");
    expect(checkIp("10.2.2.3", nested).decision).toBe("allow");
  });

  it("prefers allow when two rules are equally specific, and ignores other channels and paused rules", () => {
    expect(checkIp("10.1.2.3", [rule("range", "10.0.0.0/8", "block"), rule("range", "10.0.0.0/8", "allow")]).decision).toBe("allow");
    expect(checkIp("10.1.2.3", [rule("range", "10.0.0.0/8", "block", { enabled: false })]).decision).toBe("allow");
    expect(checkIp("10.1.2.3", [rule("range", "10.0.0.0/8", "block", { channel: "phone" })]).decision).toBe("allow");
  });

  it("applies an IPv4 rule to the same address written as IPv6", () => {
    expect(checkIp("::ffff:203.0.113.7", [rule("exact", "203.0.113.7", "block")]).decision).toBe("block");
  });
});

describe("IP rules and masking", () => {
  it("stores rule values in canonical form", () => {
    expect(normalizeRuleValue("ip", "exact", " 2001:0DB8::0001 ")).toEqual({ ok: true, value: "2001:db8::1" });
    expect(normalizeRuleValue("ip", "range", "203.0.113.77/24")).toEqual({ ok: true, value: "203.0.113.0/24" });
    expect(normalizeRuleValue("ip", "exact", "203.0.113.0/24")).toMatchObject({ ok: false });
    expect(normalizeRuleValue("ip", "range", "203.0.113.7")).toMatchObject({ ok: false });
    expect(normalizeRuleValue("ip", "country", "GB")).toMatchObject({ ok: false });
  });

  it("hides the end of an address", () => {
    expect(maskIp("203.0.113.7")).toBe("203.0.113.*");
    expect(maskIp("2001:db8:abcd:12::1")).toBe("2001:db8:abcd:*");
    expect(maskIp("::1")).toBe("0:0:0:*");
    expect(maskIp("garbage")).toBe("***");
  });
});
