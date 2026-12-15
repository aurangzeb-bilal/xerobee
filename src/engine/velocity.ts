import { normalizeRuleValue } from "./rules";

// Velocity limits cap how many checks may share something in a short time:
// the same number, a number prefix, a country, the same address, a domain, or
// the same IP address.
// They exist mainly to stop SMS pumping, where a bot requests codes for many
// numbers in one range, before any message is sent.

export const LIMIT_SCOPES = [
  "phone_number",
  "phone_prefix",
  "phone_country",
  "email_address",
  "email_domain",
  "ip_address",
] as const;
export type LimitScope = (typeof LIMIT_SCOPES)[number];

export const LIMIT_WINDOWS = [60, 600, 3600, 86400] as const;
export const LONGEST_WINDOW_SECONDS = 86400;
export const MAX_LIMIT_COUNT = 100000;

export interface EngineLimit {
  id: string;
  scope: string;
  value: string;
  maxCount: number;
  windowSeconds: number;
  enabled: boolean;
  preview: boolean;
}

export function isLimitScope(value: string): value is LimitScope {
  return (LIMIT_SCOPES as readonly string[]).includes(value);
}

export function limitChannel(scope: string): "email" | "phone" | "ip" {
  return scope.startsWith("email") ? "email" : scope.startsWith("ip") ? "ip" : "phone";
}

type Normalized = { ok: true; value: string } | { ok: false; error: string };

// Checks and tidies the value a limit is for. Country and domain may be left
// empty, which counts every country or domain separately.
export function normalizeLimitValue(scope: string, raw: string): Normalized {
  const value = raw.trim();
  if (!isLimitScope(scope)) return { ok: false, error: "Pick what to count." };
  if (scope === "phone_number" || scope === "email_address" || scope === "ip_address") return { ok: true, value: "" };
  if (scope === "phone_prefix") {
    return value ? normalizeRuleValue("phone", "prefix", value) : { ok: false, error: "Enter a prefix, like +923." };
  }
  if (!value) return { ok: true, value: "" };
  return scope === "phone_country"
    ? normalizeRuleValue("phone", "country", value)
    : normalizeRuleValue("email", "domain", value);
}

export interface LimitSubject {
  email?: { normalized: string | null; domain: string | null };
  phone?: { e164: string | null; country: string | null };
  ip?: { normalized: string | null };
}

// The counter a check falls under for this limit, or null when the limit does
// not apply to it. Two checks with the same key are counted together.
export function limitKey(limit: EngineLimit, subject: LimitSubject): string | null {
  if (!limit.enabled) return null;
  const { email, phone, ip } = subject;
  switch (limit.scope) {
    case "phone_number":
      return phone?.e164 ?? null;
    case "phone_prefix":
      return phone?.e164 && limit.value && phone.e164.startsWith(limit.value) ? limit.value : null;
    case "phone_country":
      if (!phone?.country) return null;
      return limit.value ? (phone.country === limit.value ? limit.value : null) : phone.country;
    case "email_address":
      return email?.normalized ?? null;
    case "email_domain": {
      const domain = email?.domain;
      if (!domain) return null;
      if (!limit.value) return domain;
      return domain === limit.value || domain.endsWith("." + limit.value) ? limit.value : null;
    }
    case "ip_address":
      return ip?.normalized ?? null;
    default:
      return null;
  }
}

export interface LimitCount {
  limit: EngineLimit;
  // Checks already counted under the same key inside the limit's window.
  count: number;
}

export interface LimitOutcome {
  // The enforced limit this check goes over, if any.
  blockedBy: EngineLimit | null;
  // A limit in preview this check goes over, when nothing enforced blocks it.
  previewBy: EngineLimit | null;
  // Every limit the check went over, for counting hits.
  exceeded: EngineLimit[];
}

// A limit of N lets N checks through in the window and stops the next one.
export function limitOutcome(counts: LimitCount[]): LimitOutcome {
  const exceeded = counts.filter((c) => c.count >= c.limit.maxCount).map((c) => c.limit);
  const blockedBy = exceeded.find((limit) => !limit.preview) ?? null;
  return { blockedBy, previewBy: blockedBy ? null : (exceeded.find((limit) => limit.preview) ?? null), exceeded };
}

const WINDOW_LABELS: Record<number, string> = { 60: "minute", 600: "10 minutes", 3600: "hour", 86400: "24 hours" };

export function windowLabel(seconds: number): string {
  return WINDOW_LABELS[seconds] ?? `${seconds} seconds`;
}

// A sentence for what a limit counts, for the dashboard.
export function describeLimit(scope: string, value: string): string {
  switch (scope) {
    case "phone_number":
      return "Checks of the same phone number";
    case "phone_prefix":
      return `Phone numbers starting ${value}`;
    case "phone_country":
      return value ? `Phone numbers in ${value}` : "Phone numbers in any one country";
    case "email_address":
      return "Checks of the same email address";
    case "email_domain":
      return value ? `Email addresses on ${value}` : "Email addresses on any one domain";
    case "ip_address":
      return "Checks from the same IP address";
    default:
      return scope;
  }
}
