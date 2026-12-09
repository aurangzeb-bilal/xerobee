export const MATCH_LABELS: Record<string, string> = {
  domain: "Domain",
  exact: "Exact",
  pattern: "Pattern",
  prefix: "Prefix",
  country: "Country",
  line_type: "Line type",
};

export const REASON_LABELS: Record<string, string> = {
  ok: "Passed all checks",
  rule_allowed: "Allowed by a rule",
  rule_blocked: "Blocked by a rule",
  invalid_syntax: "Not a valid email address",
  disposable_domain: "Disposable email domain",
  no_mail_server: "Domain can't receive mail",
  invalid_number: "Not a valid phone number",
};

export function lineTypeLabel(value: string): string {
  const text = value.replace(/_/g, " ");
  return text === "voip" ? "VoIP" : text === "uan" ? "UAN" : text.charAt(0).toUpperCase() + text.slice(1);
}
