"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb, schema } from "@/db";
import { currentApp } from "@/lib/app";
import { entitlement, planLimitMessage, writeDenied } from "@/lib/subscription";
import { requireUser } from "@/lib/session";
import { LIMIT_WINDOWS, MAX_LIMIT_COUNT, describeLimit, normalizeLimitValue } from "@/engine/velocity";

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

export interface LimitState {
  error?: string;
  ok?: boolean;
}


export async function createLimitAction(_prev: LimitState, form: FormData): Promise<LimitState> {
  const session = await requireUser();
  const { org } = session;
  const denied = await writeDenied(session, "rules.edit");
  if (denied) return { error: denied };

  const scope = text(form, "scope");
  const normalized = normalizeLimitValue(scope, text(form, "value"));
  if (!normalized.ok) return { error: normalized.error };

  const maxText = text(form, "maxCount");
  const maxCount = Number(maxText);
  if (!/^\d+$/.test(maxText) || maxCount < 1 || maxCount > MAX_LIMIT_COUNT) {
    return { error: `Enter how many checks to allow, from 1 to ${MAX_LIMIT_COUNT.toLocaleString("en")}.` };
  }
  const windowSeconds = Number(text(form, "window"));
  if (!(LIMIT_WINDOWS as readonly number[]).includes(windowSeconds)) return { error: "Pick a time window." };
  const choice = text(form, "action");
  if (choice !== "block" && choice !== "preview") return { error: "Pick an action." };

  const { current: app } = await currentApp(org.id);
  const db = await getDb();
  const existing = await db.select().from(schema.velocityLimits).where(eq(schema.velocityLimits.appId, app.id));
  const { limits } = await entitlement(org.id);
  if (existing.length >= limits.maxLimits) return { error: planLimitMessage("velocity limits in an app", limits.maxLimits) };
  if (existing.some((l) => l.scope === scope && l.value === normalized.value && l.windowSeconds === windowSeconds)) {
    return { error: `${app.name} already has a limit for "${describeLimit(scope, normalized.value)}" over that window.` };
  }

  await db.insert(schema.velocityLimits).values({
    orgId: org.id,
    appId: app.id,
    scope,
    value: normalized.value,
    maxCount,
    windowSeconds,
    preview: choice === "preview",
  });
  revalidatePath("/limits");
  return { ok: true };
}

// The limit named in the form, if the signed-in person may change it.
async function editableLimit(form: FormData) {
  const session = await requireUser();
  if (await writeDenied(session, "rules.edit")) return null;
  const { org } = session;
  return and(eq(schema.velocityLimits.id, text(form, "id")), eq(schema.velocityLimits.orgId, org.id));
}

export async function toggleLimitAction(form: FormData) {
  const where = await editableLimit(form);
  if (!where) return;
  const db = await getDb();
  await db.update(schema.velocityLimits).set({ enabled: text(form, "enabled") === "true" }).where(where);
  revalidatePath("/limits");
}

export async function setLimitPreviewAction(form: FormData) {
  const where = await editableLimit(form);
  if (!where) return;
  const db = await getDb();
  await db.update(schema.velocityLimits).set({ preview: text(form, "preview") === "true" }).where(where);
  revalidatePath("/limits");
}

// Deleting a limit also clears what it has counted.
export async function deleteLimitAction(form: FormData) {
  const where = await editableLimit(form);
  if (!where) return;
  const db = await getDb();
  await db.delete(schema.velocityLimits).where(where);
  revalidatePath("/limits");
}
