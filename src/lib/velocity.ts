import { and, count, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { VelocityLimit } from "@/db/schema";
import {
  LONGEST_WINDOW_SECONDS,
  limitChannel,
  limitKey,
  limitOutcome,
  type LimitOutcome,
  type LimitSubject,
} from "@/engine/velocity";
import { keyedHash } from "./crypto";

export async function enabledLimits(appId: string): Promise<VelocityLimit[]> {
  const db = await getDb();
  return db
    .select()
    .from(schema.velocityLimits)
    .where(and(eq(schema.velocityLimits.appId, appId), eq(schema.velocityLimits.enabled, true)));
}

// Counts the earlier checks that fall under each limit this value matches, and
// says which limits it goes over. With record set, this check is counted too,
// whatever its outcome, so a burst that keeps coming stays over the limit.
export async function evaluateLimits(
  limits: VelocityLimit[],
  channel: "email" | "phone" | "ip",
  subject: LimitSubject,
  record: boolean,
): Promise<LimitOutcome> {
  const matched = limits
    .filter((limit) => limitChannel(limit.scope) === channel)
    .map((limit) => ({ limit, key: limitKey(limit, subject) }))
    .filter((m): m is { limit: VelocityLimit; key: string } => m.key !== null)
    .map((m) => ({ limit: m.limit, keyHash: keyedHash(`${m.limit.id}:${m.key}`) }));
  if (matched.length === 0) return { blockedBy: null, previewBy: null, exceeded: [] };

  const db = await getDb();
  const now = Date.now();
  const counts = await Promise.all(
    matched.map(async ({ limit, keyHash }) => {
      const [row] = await db
        .select({ n: count() })
        .from(schema.velocityEvents)
        .where(
          and(
            eq(schema.velocityEvents.limitId, limit.id),
            eq(schema.velocityEvents.keyHash, keyHash),
            gt(schema.velocityEvents.createdAt, new Date(now - limit.windowSeconds * 1000)),
          ),
        );
      return { limit, count: row.n };
    }),
  );
  const outcome = limitOutcome(counts);

  if (record) {
    await db.insert(schema.velocityEvents).values(matched.map(({ limit, keyHash }) => ({ limitId: limit.id, keyHash })));
    if (outcome.exceeded.length > 0) {
      await db
        .update(schema.velocityLimits)
        .set({ hits: sql`${schema.velocityLimits.hits} + 1` })
        .where(inArray(schema.velocityLimits.id, outcome.exceeded.map((limit) => limit.id)));
    }
    // Now and then, clear out counts that no window can still include.
    if (Math.random() < 0.01) {
      await db
        .delete(schema.velocityEvents)
        .where(lt(schema.velocityEvents.createdAt, new Date(now - LONGEST_WINDOW_SECONDS * 1000)));
    }
  }
  return outcome;
}
