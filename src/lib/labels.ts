export const MATCH_LABELS: Record<string, string> = {
  domain: "Domain",
  exact: "Exact",
  pattern: "Pattern",
  prefix: "Prefix",
  country: "Country",
  line_type: "Line type",
  range: "Range",
};

export const CHANNEL_LABELS: Record<string, string> = { email: "Email", phone: "Phone", ip: "IP" };

export const REASON_LABELS: Record<string, string> = {
  ok: "Passed all checks",
  rule_allowed: "Allowed by a rule",
  rule_blocked: "Blocked by a rule",
  invalid_syntax: "Not a valid email address",
  disposable_domain: "Disposable email domain",
  no_mail_server: "Domain can't receive mail",
  invalid_number: "Not a valid phone number",
  velocity_limit: "Over a velocity limit",
  invalid_ip: "Not a readable IP address (ignored)",
};

// Wording for a block that was only previewed.
export function wouldBlockLabel(reason: string): string {
  return reason === "rule_blocked" ? "Matches a rule in preview" : (REASON_LABELS[reason] ?? reason);
}

export function lineTypeLabel(value: string): string {
  const text = value.replace(/_/g, " ");
  return text === "voip" ? "VoIP" : text === "uan" ? "UAN" : text.charAt(0).toUpperCase() + text.slice(1);
}
