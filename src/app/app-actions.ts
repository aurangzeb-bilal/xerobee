"use server";

import { and, count, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb, schema } from "@/db";
import { currentApp, listApps, rememberApp } from "@/lib/app";
import { requireUser } from "@/lib/session";
import { entitlement, planLimitMessage, writeDenied } from "@/lib/subscription";

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

export interface AppState {
  error?: string;
  ok?: boolean;
}

function nameProblem(name: string): string | null {
  if (!name) return "Enter a name for the app.";
  if (name.length > 40) return "Keep the name to 40 characters or fewer.";
  return null;
}

// Changes which app the dashboard shows.
export async function switchAppAction(form: FormData) {
  const { org } = await requireUser();
  const all = await listApps(org.id);
  const target = all.find((app) => app.id === text(form, "appId"));
  if (target) await rememberApp(target.id);
  revalidatePath("/", "layout");
}

export async function createAppAction(_prev: AppState, form: FormData): Promise<AppState> {
  const session = await requireUser();
  const { org } = session;
  const denied = await writeDenied(session, "apps.manage");
  if (denied) return { error: denied };
  const name = text(form, "name");
  const problem = nameProblem(name);
  if (problem) return { error: problem };

  const all = await listApps(org.id);
  if (all.some((app) => app.name.toLowerCase() === name.toLowerCase())) {
    return { error: "You already have an app with that name." };
  }
  const { limits } = await entitlement(org.id);
  if (all.length >= limits.maxApps) return { error: planLimitMessage("apps", limits.maxApps) };

  const db = await getDb();
  const [created] = await db.insert(schema.apps).values({ orgId: org.id, name }).returning();
  // The dashboard moves to the new app so its rules and keys can be set up straight away.
  await rememberApp(created.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function renameAppAction(_prev: AppState, form: FormData): Promise<AppState> {
  const session = await requireUser();
  const { org } = session;
  const denied = await writeDenied(session, "apps.manage");
  if (denied) return { error: denied };
  const name = text(form, "name");
  const problem = nameProblem(name);
  if (problem) return { error: problem };

  const all = await listApps(org.id);
  const target = all.find((app) => app.id === text(form, "appId"));
  if (!target) return { error: "That app no longer exists." };
  if (all.some((app) => app.id !== target.id && app.name.toLowerCase() === name.toLowerCase())) {
    return { error: "You already have an app with that name." };
  }

  const db = await getDb();
  await db.update(schema.apps).set({ name }).where(eq(schema.apps.id, target.id));
  revalidatePath("/", "layout");
  return { ok: true };
}

// Deletes an app with its rules and logs. Refused while the app still has working keys,
// so a flow that is calling the API cannot be cut off by accident.
export async function deleteAppAction(_prev: AppState, form: FormData): Promise<AppState> {
  const session = await requireUser();
  const { org } = session;
  const denied = await writeDenied(session, "apps.manage");
  if (denied) return { error: denied };
  const { all, current } = await currentApp(org.id);
  const target = all.find((app) => app.id === text(form, "appId"));
  if (!target) return { error: "That app no longer exists." };
  if (all.length === 1) return { error: "You need at least one app." };

  const db = await getDb();
  const [{ active }] = await db
    .select({ active: count() })
    .from(schema.apiKeys)
    .where(and(eq(schema.apiKeys.appId, target.id), isNull(schema.apiKeys.revokedAt)));
  if (active > 0) {
    return {
      error: `${target.name} still has ${active} active API ${active === 1 ? "key" : "keys"}. Revoke ${active === 1 ? "it" : "them"} first.`,
    };
  }

  await db.delete(schema.checkLogs).where(eq(schema.checkLogs.appId, target.id));
  // Rules and revoked keys go with the app.
  await db.delete(schema.apps).where(eq(schema.apps.id, target.id));
  if (current.id === target.id) {
    const next = all.find((app) => app.id !== target.id);
    if (next) await rememberApp(next.id);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
