import { and, count, eq, max } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  effectiveLimits,
  monthKey,
  quotaState,
  subscriptionState,
  type Limits,
  type QuotaState,
  type SubscriptionState,
} from "@/engine/subscription";
import type { Org, Plan, PlanOverride, Subscription } from "@/db/schema";

export interface ClientRow {
  org: Org;
  subscription: Subscription | null;
  plan: Plan | null;
  overrides: PlanOverride[];
  limits: Limits;
  state: SubscriptionState;
  quota: QuotaState;
  members: number;
  lastCheckAt: Date | null;
}

// Every organisation with its plan, subscription state, and this month's usage.
export async function listClients(): Promise<ClientRow[]> {
  const db = await getDb();
  const now = new Date();
  const rows = await db
    .select({ org: schema.orgs, subscription: schema.subscriptions, plan: schema.plans })
    .from(schema.orgs)
    .leftJoin(schema.subscriptions, eq(schema.subscriptions.orgId, schema.orgs.id))
    .leftJoin(schema.plans, eq(schema.plans.id, schema.subscriptions.planId))
    .orderBy(schema.orgs.name);
  const overrides = await db.select().from(schema.planOverrides);
  const usage = await db.select().from(schema.usageMonths).where(eq(schema.usageMonths.month, monthKey(now)));
  const members = await db.select({ orgId: schema.users.orgId, n: count() }).from(schema.users).groupBy(schema.users.orgId);
  const lastUsed = await db
    .select({ orgId: schema.apiKeys.orgId, at: max(schema.apiKeys.lastUsedAt) })
    .from(schema.apiKeys)
    .groupBy(schema.apiKeys.orgId);

  return rows.map(({ org, subscription, plan }) => {
    const own = overrides.filter((o) => o.orgId === org.id);
    const limits = effectiveLimits(plan, own, now);
    return {
      org,
      subscription,
      plan,
      overrides: own,
      limits,
      state: subscriptionState(subscription, now),
      quota: quotaState(usage.find((u) => u.orgId === org.id)?.checks ?? 0, limits.monthlyChecks),
      members: members.find((m) => m.orgId === org.id)?.n ?? 0,
      lastCheckAt: lastUsed.find((l) => l.orgId === org.id)?.at ?? null,
    };
  });
}

export async function getClient(orgId: string): Promise<ClientRow | null> {
  return (await listClients()).find((client) => client.org.id === orgId) ?? null;
}

export async function recentUsage(orgId: string, months = 6) {
  const db = await getDb();
  const rows = await db.select().from(schema.usageMonths).where(and(eq(schema.usageMonths.orgId, orgId)));
  return rows.sort((a, b) => b.month.localeCompare(a.month)).slice(0, months);
}

// Whether a client needs someone to look at it.
export function needsAttention(client: ClientRow): boolean {
  return client.state.phase === "grace" || client.state.phase === "inactive" || client.quota.level === "over" || client.quota.level === "blocked";
}

export function trialEndingSoon(client: ClientRow): boolean {
  return client.state.phase === "trial" && (client.state.daysLeft ?? 99) <= 7;
}
