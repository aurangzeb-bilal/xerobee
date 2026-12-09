// Works out when one of the org's own rules disagrees with the built-in
// disposable list, so the dashboard can point it out.

interface RuleLike {
  channel: string;
  matchType: string;
  value: string;
  action: string;
  enabled: boolean;
  preview?: boolean;
}

// The domain an email rule is tied to, when it names one outright.
export function ruleDomain(rule: Pick<RuleLike, "channel" | "matchType" | "value">): string | null {
  if (rule.channel !== "email") return null;
  if (rule.matchType === "domain") return rule.value;
  const at = rule.value.lastIndexOf("@");
  if (at < 0) return null;
  const domain = rule.value.slice(at + 1);
  // A pattern only names a domain when that part has no wildcard in it.
  return domain && !domain.includes("*") ? domain : null;
}

// Returns the list entry this rule overrides, or null when there is no conflict.
// A rule conflicts when it lets through a domain the list would block: an allow
// rule, or a block rule that is still in preview. An enforced block agrees with
// the list, and a paused rule does nothing.
export function overriddenListEntry(
  rule: RuleLike,
  listBlocks: boolean,
  listMatch: (domain: string) => string | null,
): string | null {
  if (!listBlocks || !rule.enabled) return null;
  if (rule.action !== "allow" && !rule.preview) return null;
  const domain = ruleDomain(rule);
  return domain ? listMatch(domain) : null;
}
