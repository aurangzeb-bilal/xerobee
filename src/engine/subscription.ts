// What a subscription allows at a given moment. Pure functions: the database
// rows go in, the answer comes out.

export const LIMIT_KEYS = [
  "monthlyChecks",
  "maxApps",
  "maxMembers",
  "maxRules",
  "maxLimits",
  "ratePerMinute",
  "logRetentionDays",
] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];
export type Limits = Record<LimitKey, number>;

export const LIMIT_LABELS: Record<LimitKey, string> = {
  monthlyChecks: "Checks per month",
  maxApps: "Apps",
  maxMembers: "Team members",
  maxRules: "Rules per app",
  maxLimits: "Velocity limits per app",
  ratePerMinute: "Checks per key per minute",
  logRetentionDays: "Days of logs kept",
};

export function isLimitKey(value: string): value is LimitKey {
  return (LIMIT_KEYS as readonly string[]).includes(value);
}

// After a trial or a paid period ends, everything keeps working for this long.
export const GRACE_DAYS = 7;
// Checks keep being served up to this share of the monthly allowance.
export const HARD_QUOTA_RATIO = 1.2;
export const WARN_QUOTA_RATIO = 0.8;

// Used when an organisation has no subscription row at all, which should not
// happen; nothing is cut off because of missing data.
export const FALLBACK_LIMITS: Limits = {
  monthlyChecks: 1_000_000,
  maxApps: 25,
  maxMembers: 50,
  maxRules: 2000,
  maxLimits: 50,
  ratePerMinute: 300,
  logRetentionDays: 365,
};

export interface SubscriptionRow {
  status: string;
  trialEndsAt: Date | null;
  paidUntil: Date | null;
}

export type Phase =
  | "trial" // inside a trial
  | "active" // paid, or active with no end date
  | "grace" // trial or paid period ended less than GRACE_DAYS ago
  | "inactive"; // ended, suspended, or cancelled

export interface SubscriptionState {
  phase: Phase;
  // Why it is in grace or inactive.
  cause: "trial_ended" | "payment_due" | "suspended" | "cancelled" | null;
  // When the current phase ends, if it has an end: the trial, the paid period, or the grace period.
  endsAt: Date | null;
  // Whole days until endsAt, rounded up. 0 once it has passed.
  daysLeft: number | null;
  // False once the API stops answering and the dashboard is read-only.
  usable: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.ceil((to.getTime() - from.getTime()) / DAY_MS));
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function ended(cause: "trial_ended" | "payment_due", endedAt: Date, now: Date): SubscriptionState {
  const graceEnds = addDays(endedAt, GRACE_DAYS);
  if (now < graceEnds) {
    return { phase: "grace", cause, endsAt: graceEnds, daysLeft: daysBetween(now, graceEnds), usable: true };
  }
  return { phase: "inactive", cause, endsAt: null, daysLeft: null, usable: false };
}

export function subscriptionState(sub: SubscriptionRow | null, now: Date): SubscriptionState {
  if (!sub) return { phase: "active", cause: null, endsAt: null, daysLeft: null, usable: true };
  if (sub.status === "suspended" || sub.status === "cancelled") {
    return { phase: "inactive", cause: sub.status, endsAt: null, daysLeft: null, usable: false };
  }
  if (sub.status === "trialing") {
    // A trial with no end date would never finish, so it is treated as ended.
    const end = sub.trialEndsAt ?? new Date(0);
    if (now < end) return { phase: "trial", cause: null, endsAt: end, daysLeft: daysBetween(now, end), usable: true };
    return ended("trial_ended", end, now);
  }
  if (!sub.paidUntil || now < sub.paidUntil) {
    return {
      phase: "active",
      cause: null,
      endsAt: sub.paidUntil,
      daysLeft: sub.paidUntil ? daysBetween(now, sub.paidUntil) : null,
      usable: true,
    };
  }
  return ended("payment_due", sub.paidUntil, now);
}

export interface OverrideRow {
  key: string;
  value: number;
  expiresAt: Date | null;
}

// The plan's limits with this organisation's unexpired overrides applied on top.
export function effectiveLimits(plan: Limits | null, overrides: OverrideRow[], now: Date): Limits {
  const limits: Limits = { ...(plan ?? FALLBACK_LIMITS) };
  for (const override of overrides) {
    if (!isLimitKey(override.key)) continue;
    if (override.expiresAt && override.expiresAt <= now) continue;
    limits[override.key] = override.value;
  }
  return limits;
}

export type QuotaLevel = "ok" | "warning" | "over" | "blocked";

export interface QuotaState {
  level: QuotaLevel;
  used: number;
  allowed: number;
  // The count at which checks stop being served.
  hardLimit: number;
  percent: number;
}

// "used" is the number of checks already made this month, before the one being decided.
export function quotaState(used: number, allowed: number): QuotaState {
  const hardLimit = Math.floor(allowed * HARD_QUOTA_RATIO);
  const level: QuotaLevel =
    used >= hardLimit ? "blocked" : used >= allowed ? "over" : used >= allowed * WARN_QUOTA_RATIO ? "warning" : "ok";
  return { level, used, allowed, hardLimit, percent: allowed > 0 ? Math.round((used / allowed) * 100) : 100 };
}

export function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

// The new trial end when staff add days. Days are added to what is left of a
// running trial, or counted from now when the trial is over.
export function extendedTrialEnd(current: Date | null, days: number, now: Date): Date {
  const base = current && current > now ? current : now;
  return addDays(base, days);
}

export const PHASE_LABELS: Record<Phase, string> = {
  trial: "Trial",
  active: "Active",
  grace: "Grace period",
  inactive: "Inactive",
};

export function causeText(cause: SubscriptionState["cause"]): string {
  switch (cause) {
    case "trial_ended":
      return "the trial has ended";
    case "payment_due":
      return "the paid period has ended";
    case "suspended":
      return "the subscription is suspended";
    case "cancelled":
      return "the subscription was cancelled";
    default:
      return "";
  }
}
