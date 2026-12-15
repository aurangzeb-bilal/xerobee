import { describe, expect, it } from "vitest";
import {
  FALLBACK_LIMITS,
  addDays,
  effectiveLimits,
  extendedTrialEnd,
  monthKey,
  quotaState,
  subscriptionState,
  type Limits,
} from "./subscription";

const now = new Date("2026-12-15T12:00:00Z");
const sub = (status: string, trialEndsAt: Date | null = null, paidUntil: Date | null = null) => ({ status, trialEndsAt, paidUntil });
const plan: Limits = { monthlyChecks: 10000, maxApps: 2, maxMembers: 3, maxRules: 100, maxLimits: 5, ratePerMinute: 120, logRetentionDays: 30 };

describe("subscriptionState", () => {
  it("runs a trial until its end date", () => {
    const state = subscriptionState(sub("trialing", addDays(now, 3)), now);
    expect(state).toMatchObject({ phase: "trial", daysLeft: 3, usable: true });
  });

  it("gives seven days of grace after a trial, then goes inactive", () => {
    expect(subscriptionState(sub("trialing", addDays(now, -1)), now)).toMatchObject({ phase: "grace", cause: "trial_ended", daysLeft: 6, usable: true });
    expect(subscriptionState(sub("trialing", addDays(now, -6.5)), now)).toMatchObject({ phase: "grace", daysLeft: 1 });
    expect(subscriptionState(sub("trialing", addDays(now, -7)), now)).toMatchObject({ phase: "inactive", cause: "trial_ended", usable: false });
  });

  it("treats a trial with no end date as ended", () => {
    expect(subscriptionState(sub("trialing"), now).usable).toBe(false);
  });

  it("keeps an active subscription with no end date going", () => {
    expect(subscriptionState(sub("active"), now)).toMatchObject({ phase: "active", endsAt: null, usable: true });
  });

  it("follows the paid-until date, with the same grace", () => {
    expect(subscriptionState(sub("active", null, addDays(now, 20)), now)).toMatchObject({ phase: "active", daysLeft: 20 });
    expect(subscriptionState(sub("active", null, addDays(now, -2)), now)).toMatchObject({ phase: "grace", cause: "payment_due", daysLeft: 5 });
    expect(subscriptionState(sub("active", null, addDays(now, -8)), now)).toMatchObject({ phase: "inactive", cause: "payment_due" });
  });

  it("stops at once when suspended or cancelled, whatever the dates say", () => {
    expect(subscriptionState(sub("suspended", addDays(now, 10), addDays(now, 10)), now)).toMatchObject({ phase: "inactive", cause: "suspended", usable: false });
    expect(subscriptionState(sub("cancelled"), now)).toMatchObject({ phase: "inactive", cause: "cancelled" });
  });

  it("does not cut anything off when the subscription row is missing", () => {
    expect(subscriptionState(null, now).usable).toBe(true);
  });
});

describe("effectiveLimits", () => {
  it("applies overrides on top of the plan", () => {
    const limits = effectiveLimits(plan, [{ key: "monthlyChecks", value: 60000, expiresAt: null }], now);
    expect(limits.monthlyChecks).toBe(60000);
    expect(limits.maxApps).toBe(2);
  });

  it("ignores expired overrides and unknown keys", () => {
    const limits = effectiveLimits(
      plan,
      [
        { key: "monthlyChecks", value: 60000, expiresAt: addDays(now, -1) },
        { key: "maxApps", value: 9, expiresAt: addDays(now, 1) },
        { key: "freeLunch", value: 1, expiresAt: null },
      ],
      now,
    );
    expect(limits.monthlyChecks).toBe(10000);
    expect(limits.maxApps).toBe(9);
    expect(Object.keys(limits)).toHaveLength(7);
  });

  it("falls back to generous limits without a plan, and never changes the plan it was given", () => {
    expect(effectiveLimits(null, [], now)).toEqual(FALLBACK_LIMITS);
    effectiveLimits(plan, [{ key: "maxApps", value: 99, expiresAt: null }], now);
    expect(plan.maxApps).toBe(2);
  });
});

describe("quotaState", () => {
  it("warns at 80%, flags at 100%, and blocks at 120%", () => {
    expect(quotaState(7999, 10000).level).toBe("ok");
    expect(quotaState(8000, 10000).level).toBe("warning");
    expect(quotaState(9999, 10000).level).toBe("warning");
    expect(quotaState(10000, 10000).level).toBe("over");
    expect(quotaState(11999, 10000).level).toBe("over");
    expect(quotaState(12000, 10000)).toMatchObject({ level: "blocked", hardLimit: 12000, percent: 120 });
  });

  it("blocks everything on an allowance of zero", () => {
    expect(quotaState(0, 0).level).toBe("blocked");
  });
});

describe("dates", () => {
  it("names the month in UTC", () => {
    expect(monthKey(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
    expect(monthKey(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
  });

  it("adds trial days to what is left, or from now when the trial is over", () => {
    expect(extendedTrialEnd(addDays(now, 3), 7, now)).toEqual(addDays(now, 10));
    expect(extendedTrialEnd(addDays(now, -30), 7, now)).toEqual(addDays(now, 7));
    expect(extendedTrialEnd(null, 14, now)).toEqual(addDays(now, 14));
  });
});
