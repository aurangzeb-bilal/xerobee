import type { EmailOptions, EmailResult, EngineRule } from "./types";

const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export const DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function isEmailSyntaxValid(email: string): boolean {
  if (email.length > 254 || !EMAIL_RE.test(email)) return false;
  const local = email.slice(0, email.lastIndexOf("@"));
  if (local.length > 64) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  return true;
}

function domainMatches(domain: string, ruleDomain: string): boolean {
  return domain === ruleDomain || domain.endsWith("." + ruleDomain);
}

export function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp("^" + escaped + "$");
}

// Higher score = more specific. Exact address beats a pattern, which beats a domain.
function specificity(rule: EngineRule, email: string, domain: string): number {
  switch (rule.matchType) {
    case "exact":
      return rule.value === email ? 10_000 : -1;
    case "pattern":
      return wildcardToRegExp(rule.value).test(email)
        ? 5_000 + rule.value.replace(/\*/g, "").length
        : -1;
    case "domain":
      return domainMatches(domain, rule.value) ? 1_000 + rule.value.length : -1;
    default:
      return -1;
  }
}

export function matchEmailRule(
  rules: EngineRule[],
  email: string,
  domain: string,
): EngineRule | null {
  let best: EngineRule | null = null;
  let bestScore = -1;
  for (const rule of rules) {
    if (!rule.enabled || rule.channel !== "email") continue;
    const score = specificity(rule, email, domain);
    if (score < 0) continue;
    // On a tie, allow wins over block.
    if (score > bestScore || (score === bestScore && rule.action === "allow" && best?.action !== "allow")) {
      best = rule;
      bestScore = score;
    }
  }
  return best;
}

export async function checkEmail(
  input: string,
  rules: EngineRule[],
  options: EmailOptions,
): Promise<EmailResult> {
  const email = normalizeEmail(input);

  if (!isEmailSyntaxValid(email)) {
    return {
      valid: false,
      decision: "block",
      reason: "invalid_syntax",
      rule_id: null,
      normalized: null,
      domain: null,
    };
  }

  const domain = email.slice(email.lastIndexOf("@") + 1);
  const base = { normalized: email, domain };
  const rule = matchEmailRule(rules, email, domain);

  if (rule?.action === "block") {
    return { ...base, valid: true, decision: "block", reason: "rule_blocked", rule_id: rule.id };
  }

  // An explicit allow rule skips the built-in disposable list.
  if (
    !rule &&
    options.blockDisposable &&
    !options.skipDisposable?.(email, domain) &&
    options.isDisposable(domain)
  ) {
    return { ...base, valid: true, decision: "block", reason: "disposable_domain", rule_id: null };
  }

  // A domain that cannot receive mail is invalid whatever the rules say.
  // A DNS failure ("unknown") never blocks.
  if (options.checkMx && (await options.resolveMx(domain)) === "missing") {
    return { ...base, valid: false, decision: "block", reason: "no_mail_server", rule_id: null };
  }

  if (rule) {
    return { ...base, valid: true, decision: "allow", reason: "rule_allowed", rule_id: rule.id };
  }
  return { ...base, valid: true, decision: "allow", reason: "ok", rule_id: null };
}
