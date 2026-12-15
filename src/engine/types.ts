export type Channel = "email" | "phone" | "ip";
export type Action = "allow" | "block";
export type EmailMatchType = "domain" | "exact" | "pattern";
export type PhoneMatchType = "prefix" | "exact" | "country" | "line_type";

export const EMAIL_MATCH_TYPES: EmailMatchType[] = ["domain", "exact", "pattern"];
export const PHONE_MATCH_TYPES: PhoneMatchType[] = ["prefix", "exact", "country", "line_type"];
export type IpMatchType = "exact" | "range";
export const IP_MATCH_TYPES: IpMatchType[] = ["exact", "range"];

export const LINE_TYPES = [
  "mobile",
  "fixed_line",
  "fixed_line_or_mobile",
  "voip",
  "premium_rate",
  "toll_free",
  "shared_cost",
  "personal_number",
  "pager",
  "uan",
  "voicemail",
] as const;

export interface EngineRule {
  id: string;
  channel: string;
  matchType: string;
  value: string;
  action: string;
  enabled: boolean;
  preview?: boolean;
}

// "preview" runs the check and reports the outcome without blocking.
export type CheckMode = "off" | "preview" | "block";

// Present when the value was allowed but something in preview would have blocked it.
export interface WouldBlock {
  reason: string;
  rule_id: string | null;
}

export type MxStatus = "ok" | "missing" | "unknown";

export interface EmailOptions {
  blockDisposable: boolean;
  checkMx: boolean;
  isDisposable: (domain: string) => boolean;
  resolveMx: (domain: string) => Promise<MxStatus>;
  // When this returns true the built-in disposable list is not applied to the address.
  skipDisposable?: (email: string, domain: string) => boolean;
}

export interface EmailResult {
  valid: boolean;
  decision: Action;
  reason:
    | "ok"
    | "rule_allowed"
    | "rule_blocked"
    | "invalid_syntax"
    | "disposable_domain"
    | "no_mail_server"
    | "velocity_limit";
  rule_id: string | null;
  normalized: string | null;
  domain: string | null;
}

export interface PhoneResult {
  valid: boolean;
  decision: Action;
  reason: "ok" | "rule_allowed" | "rule_blocked" | "invalid_number" | "velocity_limit";
  rule_id: string | null;
  e164: string | null;
  country: string | null;
  line_type: string | null;
}

export interface IpResult {
  valid: boolean;
  decision: Action;
  reason: "ok" | "rule_allowed" | "rule_blocked" | "invalid_ip" | "velocity_limit";
  rule_id: string | null;
  normalized: string | null;
}
