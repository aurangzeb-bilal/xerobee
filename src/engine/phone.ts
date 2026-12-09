import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import type { EngineRule, PhoneResult } from "./types";

// Reduces input to "+" and digits: "+44 7911-123456" and "0044 7911 123456" both become "+447911123456".
// Numbers are expected in international format; a missing "+" is added.
export function stripPhone(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, "");
  return "+" + (trimmed.startsWith("00") ? digits.slice(2) : digits);
}

interface ParsedPhone {
  e164: string;
  country: string | null;
  lineType: string | null;
}

function specificity(rule: EngineRule, phone: ParsedPhone): number {
  switch (rule.matchType) {
    case "exact":
      return rule.value === phone.e164 ? 10_000 : -1;
    case "prefix":
      return phone.e164.startsWith(rule.value) ? 5_000 + rule.value.length : -1;
    case "line_type":
      return phone.lineType === rule.value ? 2_000 : -1;
    case "country":
      return phone.country === rule.value ? 1_000 : -1;
    default:
      return -1;
  }
}

export function matchPhoneRule(rules: EngineRule[], phone: ParsedPhone): EngineRule | null {
  let best: EngineRule | null = null;
  let bestScore = -1;
  for (const rule of rules) {
    if (!rule.enabled || rule.channel !== "phone") continue;
    const score = specificity(rule, phone);
    if (score < 0) continue;
    if (score > bestScore || (score === bestScore && rule.action === "allow" && best?.action !== "allow")) {
      best = rule;
      bestScore = score;
    }
  }
  return best;
}

export function checkPhone(input: string, rules: EngineRule[]): PhoneResult {
  const stripped = stripPhone(input);
  const parsed = parsePhoneNumberFromString(stripped);

  if (!parsed || !parsed.isValid()) {
    // Prefix and exact block rules still apply to numbers the library rejects,
    // so the response names the rule when one matches.
    const raw: ParsedPhone = { e164: stripped, country: null, lineType: null };
    const rule = matchPhoneRule(
      rules.filter((r) => r.matchType === "prefix" || r.matchType === "exact"),
      raw,
    );
    return {
      valid: false,
      decision: "block",
      reason: rule?.action === "block" ? "rule_blocked" : "invalid_number",
      rule_id: rule?.action === "block" ? rule.id : null,
      e164: null,
      country: null,
      line_type: null,
    };
  }

  const phone: ParsedPhone = {
    e164: parsed.number,
    country: parsed.country ?? null,
    lineType: parsed.getType()?.toLowerCase() ?? null,
  };
  const base = { valid: true, e164: phone.e164, country: phone.country, line_type: phone.lineType };
  const rule = matchPhoneRule(rules, phone);

  if (rule?.action === "block") {
    return { ...base, decision: "block", reason: "rule_blocked", rule_id: rule.id };
  }
  if (rule) {
    return { ...base, decision: "allow", reason: "rule_allowed", rule_id: rule.id };
  }
  return { ...base, decision: "allow", reason: "ok", rule_id: null };
}
