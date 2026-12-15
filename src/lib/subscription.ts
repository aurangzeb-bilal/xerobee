import { and, eq, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Plan, PlanOverride, Subscription } from "@/db/schema";
import {
  effectiveLimits,
  monthKey,
  quotaState,
  subscriptionState,
  type Limits,
  type QuotaState,
  type SubscriptionState,
} from "@/engine/subscription";
import { can, deniedMessage, type Permission } from "./roles";

export interface Entitlement {
  plan: Plan | null;
  subscription: Subscription | null;
  overrides: PlanOverride[];
  // The plan's limits with unexpired overrides applied.
  limits: Limits;
  state: SubscriptionState;
}

interface Cached {
  plan: Plan | null;
  subscription: Subscription | null;
  overrides: PlanOverride[];
  loadedAt: number;
}

// Every API check needs the subscription, so the rows are kept for a few
// seconds. Dates are re-evaluated on each call, and back-office changes clear
// the entry, so the only thing that can be briefly stale is a change made by
// another process.
const CACHE_MS = 15_000;
const globalStore = globalThis as unknown as { __xerobeeEntitlements?: Map<string, Cached> };
const cache = (globalStore.__xerobeeEntitlements ??= new Map<string, Cached>());

export function forgetEntitlement(orgId: string) {
  cache.delete(orgId);
}

export function forgetAllEntitlements() {
  cache.clear();
}

export async function entitlement(orgId: string): Promise<Entitlement> {
  let rows = cache.get(orgId);
  if (!rows || Date.now() - rows.loadedAt > CACHE_MS) {
    const db = await getDb();
    const [found] = await db
      .select({ subscription: schema.subscriptions, plan: schema.plans })
      .from(schema.subscriptions)
      .innerJoin(schema.plans, eq(schema.plans.id, schema.subscriptions.planId))
      .where(eq(schema.subscriptions.orgId, orgId))
      .limit(1);
    const overrides = await db.select().from(schema.planOverrides).where(eq(schema.planOverrides.orgId, orgId));
    rows = { plan: found?.plan ?? null, subscription: found?.subscription ?? null, overrides, loadedAt: Date.now() };
    if (cache.size > 10_000) cache.clear();
    cache.set(orgId, rows);
  }
  const now = new Date();
  return {
    plan: rows.plan,
    subscription: rows.subscription,
    overrides: rows.overrides,
    limits: effectiveLimits(rows.plan, rows.overrides, now),
    state: subscriptionState(rows.subscription, now),
  };
}

export async function usageThisMonth(orgId: string): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ checks: schema.usageMonths.checks })
    .from(schema.usageMonths)
    .where(and(eq(schema.usageMonths.orgId, orgId), eq(schema.usageMonths.month, monthKey(new Date()))))
    .limit(1);
  return row?.checks ?? 0;
}

export async function quotaFor(orgId: string, limits: Limits): Promise<QuotaState> {
  return quotaState(await usageThisMonth(orgId), limits.monthlyChecks);
}

// Counts one live check towards this month, and now and then clears logs older
// than the plan keeps.
export async function recordUsage(orgId: string, limits: Limits) {
  const db = await getDb();
  await db
    .insert(schema.usageMonths)
    .values({ orgId, month: monthKey(new Date()), checks: 1 })
    .onConflictDoUpdate({
      target: [schema.usageMonths.orgId, schema.usageMonths.month],
      set: { checks: sql`${schema.usageMonths.checks} + 1` },
    });
  if (Math.random() < 0.005) {
    const cutoff = new Date(Date.now() - limits.logRetentionDays * 24 * 60 * 60 * 1000);
    await db.delete(schema.checkLogs).where(and(eq(schema.checkLogs.orgId, orgId), lt(schema.checkLogs.createdAt, cutoff)));
  }
}

export const INACTIVE_MESSAGE =
  "This organisation's subscription is inactive, so the dashboard is read-only. Contact us to reactivate it.";

// Why the signed-in person may not make this change, or null when they may:
// their role must hold the permission and the subscription must be usable.
export async function writeDenied(
  session: { user: { role: string }; org: { id: string } },
  permission: Permission,
): Promise<string | null> {
  if (!can(session.user.role, permission)) return deniedMessage(session.user.role);
  const { state } = await entitlement(session.org.id);
  return state.usable ? null : INACTIVE_MESSAGE;
}

export function planLimitMessage(what: string, max: number): string {
  return `Your plan allows up to ${max.toLocaleString("en")} ${what}. Contact us to raise it.`;
}
