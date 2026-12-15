import { isSupportedCountry, parsePhoneNumberFromString } from "libphonenumber-js/max";
import { DOMAIN_RE, isEmailSyntaxValid } from "./email";
import { stripPhone } from "./phone";
import { formatIp, formatRange, parseIp, parseRange } from "./ip";
import { EMAIL_MATCH_TYPES, IP_MATCH_TYPES, LINE_TYPES, PHONE_MATCH_TYPES } from "./types";

export type NormalizedRule =
  | { ok: true; value: string }
  | { ok: false; error: string };

// Validates a rule as entered in the dashboard and returns the canonical value to store.
export function normalizeRuleValue(channel: string, matchType: string, raw: string): NormalizedRule {
  const value = raw.trim();
  if (!value) return { ok: false, error: "Enter a value." };
  if (value.length > 254) return { ok: false, error: "That value is too long." };

  if (channel === "email") {
    if (!(EMAIL_MATCH_TYPES as string[]).includes(matchType)) {
      return { ok: false, error: "Pick a match type for email." };
    }
    const lower = value.toLowerCase();
    if (matchType === "domain") {
      const domain = lower.replace(/^@/, "");
      return DOMAIN_RE.test(domain)
        ? { ok: true, value: domain }
        : { ok: false, error: "Enter a domain like mail.ru." };
    }
    if (matchType === "exact") {
      return isEmailSyntaxValid(lower)
        ? { ok: true, value: lower }
        : { ok: false, error: "Enter a full email address." };
    }
    if (/\s/.test(lower) || !lower.includes("*")) {
      return { ok: false, error: "A pattern needs at least one * and no spaces, like *+*@gmail.com." };
    }
    return { ok: true, value: lower };
  }

  if (channel === "phone") {
    if (!(PHONE_MATCH_TYPES as string[]).includes(matchType)) {
      return { ok: false, error: "Pick a match type for phone." };
    }
    if (matchType === "prefix") {
      const prefix = stripPhone(value);
      return /^\+\d{1,15}$/.test(prefix)
        ? { ok: true, value: prefix }
        : { ok: false, error: "Enter a prefix in international format, like +445428." };
    }
    if (matchType === "exact") {
      const parsed = parsePhoneNumberFromString(stripPhone(value));
      return parsed?.isValid()
        ? { ok: true, value: parsed.number }
        : { ok: false, error: "Enter a full number in international format, like +447911123456." };
    }
    if (matchType === "country") {
      const code = value.toUpperCase();
      return isSupportedCountry(code)
        ? { ok: true, value: code }
        : { ok: false, error: "Enter a two-letter country code, like GB." };
    }
    const type = value.toLowerCase().replace(/[\s-]+/g, "_");
    return (LINE_TYPES as readonly string[]).includes(type)
      ? { ok: true, value: type }
      : { ok: false, error: "Pick a line type from the list." };
  }

  if (channel === "ip") {
    if (!(IP_MATCH_TYPES as string[]).includes(matchType)) {
      return { ok: false, error: "Pick a match type for IP." };
    }
    if (matchType === "exact") {
      const ip = value.includes("/") ? null : parseIp(value);
      return ip
        ? { ok: true, value: formatIp(ip) }
        : { ok: false, error: "Enter one IP address, like 203.0.113.7. For several, use a range." };
    }
    const range = parseRange(value);
    return range
      ? { ok: true, value: formatRange(range) }
      : { ok: false, error: "Enter a range like 203.0.113.0/24 or 2001:db8::/32." };
  }

  return { ok: false, error: "Pick email, phone, or IP." };
}
