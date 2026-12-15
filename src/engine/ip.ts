import type { EngineRule, IpResult } from "./types";

// IP addresses are parsed here, without node:net, so the same code can run
// wherever the rest of the engine does.

export interface ParsedIp {
  version: 4 | 6;
  // 4 bytes for IPv4, 16 for IPv6.
  bytes: number[];
}

function parseV4(input: string): number[] | null {
  const parts = input.split(".");
  if (parts.length !== 4) return null;
  const bytes: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    bytes.push(n);
  }
  return bytes;
}

function parseV6(input: string): number[] | null {
  let text = input;
  // An IPv4 tail, as in ::ffff:192.0.2.1, stands for the last two groups.
  let tail: number[] = [];
  const lastColon = text.lastIndexOf(":");
  if (text.includes(".")) {
    const v4 = parseV4(text.slice(lastColon + 1));
    if (!v4) return null;
    tail = v4;
    text = text.slice(0, lastColon + 1) + "0:0";
  }

  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groupsOf = (s: string) => (s === "" ? [] : s.split(":"));
  const head = groupsOf(halves[0]);
  const rest = halves.length === 2 ? groupsOf(halves[1]) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;

  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  const bytes: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    const n = parseInt(group, 16);
    bytes.push(n >> 8, n & 0xff);
  }
  if (tail.length === 4) bytes.splice(12, 4, ...tail);
  return bytes;
}

// Accepts IPv4 and IPv6. An IPv4 address written in IPv6 form (::ffff:192.0.2.1)
// is treated as the IPv4 address it stands for, so one rule covers both spellings.
export function parseIp(input: string): ParsedIp | null {
  const text = input.trim();
  if (!text || text.length > 45) return null;
  if (!text.includes(":")) {
    const bytes = parseV4(text);
    return bytes ? { version: 4, bytes } : null;
  }
  const bytes = parseV6(text);
  if (!bytes) return null;
  const mapped = bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
  return mapped ? { version: 4, bytes: bytes.slice(12) } : { version: 6, bytes };
}

export function formatIp(ip: ParsedIp): string {
  if (ip.version === 4) return ip.bytes.join(".");
  const groups: number[] = [];
  for (let i = 0; i < 16; i += 2) groups.push((ip.bytes[i] << 8) | ip.bytes[i + 1]);

  // Shorten the longest run of two or more zero groups to "::".
  let bestStart = -1;
  let bestLength = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLength) {
      bestStart = i;
      bestLength = j - i;
    }
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestLength < 2) return hex.join(":");
  return hex.slice(0, bestStart).join(":") + "::" + hex.slice(bestStart + bestLength).join(":");
}

export interface ParsedRange {
  version: 4 | 6;
  bytes: number[];
  prefix: number;
}

// Parses a range such as 203.0.113.0/24 or 2001:db8::/32. Bits beyond the prefix are cleared.
export function parseRange(input: string): ParsedRange | null {
  const slash = input.indexOf("/");
  if (slash < 0) return null;
  const ip = parseIp(input.slice(0, slash));
  const prefixText = input.slice(slash + 1).trim();
  if (!ip || !/^\d{1,3}$/.test(prefixText)) return null;
  // A range written against an IPv4-in-IPv6 address would be ambiguous, so it must be plain.
  if (ip.version === 4 && input.includes(":")) return null;
  const prefix = Number(prefixText);
  if (prefix > ip.bytes.length * 8) return null;
  const bytes = ip.bytes.map((byte, i) => {
    const bitsKept = Math.min(8, Math.max(0, prefix - i * 8));
    return byte & (0xff << (8 - bitsKept)) & 0xff;
  });
  return { version: ip.version, bytes, prefix };
}

export function formatRange(range: ParsedRange): string {
  return formatIp(range) + "/" + range.prefix;
}

export function inRange(ip: ParsedIp, range: ParsedRange): boolean {
  if (ip.version !== range.version) return false;
  for (let i = 0; i < ip.bytes.length; i++) {
    const bitsKept = Math.min(8, Math.max(0, range.prefix - i * 8));
    if (bitsKept === 0) return true;
    const mask = (0xff << (8 - bitsKept)) & 0xff;
    if ((ip.bytes[i] & mask) !== range.bytes[i]) return false;
  }
  return true;
}

// An exact address beats any range, and a narrower range beats a wider one.
function specificity(rule: EngineRule, ip: ParsedIp, text: string): number {
  if (rule.matchType === "exact") return rule.value === text ? 10_000 : -1;
  if (rule.matchType === "range") {
    const range = parseRange(rule.value);
    return range && inRange(ip, range) ? 1_000 + range.prefix : -1;
  }
  return -1;
}

export function matchIpRule(rules: EngineRule[], ip: ParsedIp): EngineRule | null {
  const text = formatIp(ip);
  let best: EngineRule | null = null;
  let bestScore = -1;
  for (const rule of rules) {
    if (!rule.enabled || rule.channel !== "ip") continue;
    const score = specificity(rule, ip, text);
    if (score < 0) continue;
    if (score > bestScore || (score === bestScore && rule.action === "allow" && best?.action !== "allow")) {
      best = rule;
      bestScore = score;
    }
  }
  return best;
}

// The IP is a signal about the caller, not something the person typed, so an
// address that cannot be read is reported and never blocks the check.
export function checkIp(input: string, rules: EngineRule[]): IpResult {
  const ip = parseIp(input);
  if (!ip) return { valid: false, decision: "allow", reason: "invalid_ip", rule_id: null, normalized: null };

  const base = { valid: true, normalized: formatIp(ip) };
  const rule = matchIpRule(rules, ip);
  if (rule?.action === "block") return { ...base, decision: "block", reason: "rule_blocked", rule_id: rule.id };
  if (rule) return { ...base, decision: "allow", reason: "rule_allowed", rule_id: rule.id };
  return { ...base, decision: "allow", reason: "ok", rule_id: null };
}
