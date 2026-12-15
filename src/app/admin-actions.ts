"use server";

import crypto from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb, schema } from "@/db";
import type { ActionState } from "@/components/ActionForm";
import { isEmailSyntaxValid, normalizeEmail } from "@/engine/email";
import { LIMIT_KEYS, LIMIT_LABELS, addDays, extendedTrialEnd, isLimitKey, subscriptionState } from "@/engine/subscription";
import { DEFAULT_APP_NAME } from "@/lib/app";
import { sha256 } from "@/lib/crypto";
import { requirePlatformAdmin } from "@/lib/session";
import { forgetAllEntitlements, forgetEntitlement } from "@/lib/subscription";

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

const INVITE_DAYS = 7;
const NEED_TWO_FACTOR = "Turn on two-step sign-in under Settings before using the back office.";

async function staff() {
  const session = await requirePlatformAdmin();
  return { actor: session.user.email, problem: session.ready ? null : NEED_TWO_FACTOR };
}

async function record(actor: string, org: { id: string; name: string } | null, action: string, detail = "") {
  const db = await getDb();
  await db.insert(schema.adminEvents).values({ actor, orgId: org?.id ?? null, orgName: org?.name ?? "", action, detail });
}

async function findOrg(id: string) {
  const db = await getDb();
  const [org] = await db.select().from(schema.orgs).where(eq(schema.orgs.id, id)).limit(1);
  return org ?? null;
}

function changed(orgId: string) {
  forgetEntitlement(orgId);
  revalidatePath("/admin", "layout");
}

// A whole number from a form field, or null when it isn't one in range.
function wholeNumber(form: FormData, name: string, min: number, max: number): number | null {
  const raw = text(form, name);
  if (!/^\d{1,9}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= max ? n : null;
}

// The end of the given day (UTC), from a date field. null when the field is empty; "bad" when unreadable.
function endOfDay(form: FormData, name: string): Date | null | "bad" {
  const raw = text(form, name);
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "bad";
  const date = new Date(raw + "T23:59:59.000Z");
  return Number.isNaN(date.getTime()) ? "bad" : date;
}

const dateText = (date: Date) => date.toISOString().slice(0, 10);

async function emailTaken(email: string): Promise<boolean> {
  const db = await getDb();
  const [user] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const [invite] = await db.select({ id: schema.invites.id }).from(schema.invites).where(eq(schema.invites.email, email)).limit(1);
  return !!user || !!invite;
}

function ownerInvite(orgId: string, email: string, invitedBy: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  return {
    token,
    row: {
      orgId,
      email,
      role: "owner",
      tokenHash: sha256(token),
      invitedBy,
      expiresAt: addDays(new Date(), INVITE_DAYS),
    },
  };
}

// Creates a client organisation with its first app and subscription, and an
// invite link for its owner.
export async function createClientAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { actor, problem } = await staff();
  if (problem) return { error: problem };

  const name = text(form, "name").slice(0, 80);
  const email = normalizeEmail(text(form, "email"));
  const start = text(form, "start");
  if (!name) return { error: "Enter the organisation's name." };
  if (!isEmailSyntaxValid(email)) return { error: "Enter the owner's email address." };
  if (start !== "trial" && start !== "active") return { error: "Pick how the client starts." };
  if (await emailTaken(email)) return { error: "That email already has an account or an open invite." };

  const db = await getDb();
  const [plan] = await db.select().from(schema.plans).where(eq(schema.plans.id, text(form, "planId"))).limit(1);
  if (!plan || plan.archived) return { error: "Pick a plan." };

  const now = new Date();
  const invite = ownerInvite("", email, actor);
  const org = await db.transaction(async (tx) => {
    const [created] = await tx.insert(schema.orgs).values({ name }).returning();
    await tx.insert(schema.apps).values({ orgId: created.id, name: DEFAULT_APP_NAME });
    await tx.insert(schema.subscriptions).values(
      start === "trial"
        ? { orgId: created.id, planId: plan.id, status: "trialing", trialEndsAt: addDays(now, plan.trialDays), trialsGranted: 1 }
        : { orgId: created.id, planId: plan.id, status: "active" },
    );
    await tx.insert(schema.invites).values({ ...invite.row, orgId: created.id });
    return created;
  });

  await record(actor, org, "Created client", `${plan.name}, ${start === "trial" ? `${plan.trialDays}-day trial` : "active"}, owner ${email}`);
  revalidatePath("/admin", "layout");
  return { ok: true, link: `/invite/${invite.token}`, email };
}

// A fresh owner invite, for a client whose first link expired or was lost.
export async function inviteOwnerAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { actor, problem } = await staff();
  if (problem) return { error: problem };
  const org = await findOrg(text(form, "orgId"));
  if (!org) return { error: "That client no longer exists." };
  const email = normalizeEmail(text(form, "email"));
  if (!isEmailSyntaxValid(email)) return { error: "Enter an email address." };

  const db = await getDb();
  const [user] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (user) return { error: "That email already has an account." };
  const [pending] = await db.select().from(schema.invites).where(eq(schema.invites.email, email)).limit(1);
  if (pending && pending.orgId !== org.id) return { error: "That email has an open invite to another organisation." };

  const invite = ownerInvite(org.id, email, actor);
  if (pending) await db.delete(schema.invites).where(eq(schema.invites.id, pending.id));
  await db.insert(schema.invites).values(invite.row);
  await record(actor, org, "Created owner invite", email);
  revalidatePath("/admin", "layout");
  return { ok: true, link: `/invite/${invite.token}`, email };
}

export async function changePlanAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { actor, problem } = await staff();
  if (problem) return { error: problem };
  const org = await findOrg(text(form, "orgId"));
  if (!org) return { error: "That client no longer exists." };
  const db = await getDb();
  const [plan] = await db.select().from(schema.plans).where(eq(schema.plans.id, text(form, "planId"))).limit(1);
  if (!plan) return { error: "Pick a plan." };
  const [sub] = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.orgId, org.id)).limit(1);
  if (sub?.planId === plan.id) return { error: `${org.name} is already on ${plan.name}.` };
  if (plan.archived) return { error: `${plan.name} is archived. Restore it first.` };

  if (sub) {
    await db.update(schema.subscriptions).set({ planId: plan.id, updatedAt: new Date() }).where(eq(schema.subscriptions.orgId, org.id));
  } else {
    await db.insert(schema.subscriptions).values({ orgId: org.id, planId: plan.id, status: "active" });
  }
  await record(actor, org, "Changed plan", plan.name);
  changed(org.id);
  return { ok: true };
}

// Adds days to a running trial, or starts a new trial when there is none running.
export async function addTrialDaysAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { actor, problem } = await staff();
  if (problem) return { error: problem };
  const org = await findOrg(text(form, "orgId"));
  if (!org) return { error: "That client no longer exists." };
  const days = wholeNumber(form, "days", 1, 365);
  if (days === null) return { error: "Enter a number of days from 1 to 365." };

  const db = await getDb();
  const [sub] = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.orgId, org.id)).limit(1);
  if (!sub) return { error: "Give this client a plan first." };

  const now = new Date();
  const running = sub.status === "trialing" && subscriptionState(sub, now).phase === "trial";
  const trialEndsAt = extendedTrialEnd(running ? sub.trialEndsAt : null, days, now);
  await db
    .update(schema.subscriptions)
    .set({
      status: "trialing",
      trialEndsAt,
      paidUntil: null,
      trialsGranted: running ? sub.trialsGranted : sub.trialsGranted + 1,
      updatedAt: now,
    })
    .where(eq(schema.subscriptions.orgId, org.id));
  await record(actor, org, running ? "Extended trial" : "Started a new trial", `${days} days, to ${dateText(trialEndsAt)}`);
  changed(org.id);
  return { ok: true };
}

// Marks a client as paying. With no date the subscription has no end.
export async function activateAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { actor, problem } = await staff();
  if (problem) return { error: problem };
  const org = await findOrg(text(form, "orgId"));
  if (!org) return { error: "That client no longer exists." };
  const paidUntil = endOfDay(form, "paidUntil");
  if (paidUntil === "bad") return { error: "Enter the date as YYYY-MM-DD." };
  if (paidUntil && paidUntil < new Date()) return { error: "Pick a date in the future, or leave it empty for no end date." };

  const db = await getDb();
  const updated = await db
    .update(schema.subscriptions)
    .set({ status: "active", paidUntil, updatedAt: new Date() })
    .where(eq(schema.subscriptions.orgId, org.id))
    .returning();
  if (updated.length === 0) return { error: "Give this client a plan first." };
  await record(actor, org, "Activated", paidUntil ? `paid until ${dateText(paidUntil)}` : "no end date");
  changed(org.id);
  return { ok: true };
}

async function setStatus(form: FormData, status: "suspended" | "cancelled", action: string): Promise<ActionState> {
  const { actor, problem } = await staff();
  if (problem) return { error: problem };
  const org = await findOrg(text(form, "orgId"));
  if (!org) return { error: "That client no longer exists." };
  const db = await getDb();
  await db.update(schema.subscriptions).set({ status, updatedAt: new Date() }).where(eq(schema.subscriptions.orgId, org.id));
  await record(actor, org, action);
  changed(org.id);
  return { ok: true };
}

export async function suspendAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return setStatus(form, "suspended", "Suspended");
}

export async function cancelAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return setStatus(form, "cancelled", "Cancelled");
}

export async function setOverrideAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { actor, problem } = await staff();
  if (problem) return { error: problem };
  const org = await findOrg(text(form, "orgId"));
  if (!org) return { error: "That client no longer exists." };
  const key = text(form, "key");
  if (!isLimitKey(key)) return { error: "Pick a limit to override." };
  const value = wholeNumber(form, "value", 0, 2_000_000_000);
  if (value === null) return { error: "Enter the new limit as a whole number." };
  const expiresAt = endOfDay(form, "expiresAt");
  if (expiresAt === "bad") return { error: "Enter the date as YYYY-MM-DD." };
  if (expiresAt && expiresAt < new Date()) return { error: "Pick an expiry date in the future, or leave it empty." };
  const note = text(form, "note").slice(0, 200);

  const db = await getDb();
  await db
    .insert(schema.planOverrides)
    .values({ orgId: org.id, key, value, expiresAt, note, createdBy: actor })
    .onConflictDoUpdate({
      target: [schema.planOverrides.orgId, schema.planOverrides.key],
      set: { value, expiresAt, note, createdBy: actor, createdAt: new Date() },
    });
  const until = expiresAt ? ` until ${dateText(expiresAt)}` : "";
  await record(actor, org, "Set override", `${LIMIT_LABELS[key]}: ${value.toLocaleString("en")}${until}${note ? ` (${note})` : ""}`);
  changed(org.id);
  return { ok: true };
}

export async function removeOverrideAction(form: FormData) {
  const { actor, problem } = await staff();
  if (problem) return;
  const org = await findOrg(text(form, "orgId"));
  if (!org) return;
  const db = await getDb();
  const removed = await db
    .delete(schema.planOverrides)
    .where(and(eq(schema.planOverrides.id, text(form, "id")), eq(schema.planOverrides.orgId, org.id)))
    .returning();
  if (removed[0] && isLimitKey(removed[0].key)) await record(actor, org, "Removed override", LIMIT_LABELS[removed[0].key]);
  changed(org.id);
}

export async function saveNotesAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { problem } = await staff();
  if (problem) return { error: problem };
  const org = await findOrg(text(form, "orgId"));
  if (!org) return { error: "That client no longer exists." };
  const db = await getDb();
  await db
    .update(schema.subscriptions)
    .set({ notes: text(form, "notes").slice(0, 2000) })
    .where(eq(schema.subscriptions.orgId, org.id));
  revalidatePath("/admin", "layout");
  return { ok: true };
}

const PLAN_RANGES: Record<(typeof LIMIT_KEYS)[number] | "trialDays", [number, number]> = {
  monthlyChecks: [0, 2_000_000_000],
  maxApps: [1, 1000],
  maxMembers: [1, 10_000],
  maxRules: [0, 100_000],
  maxLimits: [0, 1000],
  ratePerMinute: [1, 100_000],
  logRetentionDays: [1, 3650],
  trialDays: [0, 365],
};

// Creates a plan, or updates the one named by id. Changes reach every client on the plan.
export async function savePlanAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { actor, problem } = await staff();
  if (problem) return { error: problem };
  const name = text(form, "name").slice(0, 40);
  if (!name) return { error: "Give the plan a name." };

  const values: Record<string, number> = {};
  for (const [key, [min, max]] of Object.entries(PLAN_RANGES)) {
    const n = wholeNumber(form, key, min, max);
    if (n === null) {
      const label = key === "trialDays" ? "Trial days" : LIMIT_LABELS[key as (typeof LIMIT_KEYS)[number]];
      return { error: `${label} must be a whole number from ${min.toLocaleString("en")} to ${max.toLocaleString("en")}.` };
    }
    values[key] = n;
  }
  const fields = values as { [K in keyof typeof PLAN_RANGES]: number };

  const db = await getDb();
  const id = text(form, "id");
  const [sameName] = await db.select().from(schema.plans).where(eq(schema.plans.name, name)).limit(1);
  if (sameName && sameName.id !== id) return { error: "Another plan already has that name." };

  if (id) {
    const updated = await db.update(schema.plans).set({ name, ...fields }).where(eq(schema.plans.id, id)).returning();
    if (updated.length === 0) return { error: "That plan no longer exists." };
    await record(actor, null, "Edited plan", name);
  } else {
    await db.insert(schema.plans).values({ name, ...fields });
    await record(actor, null, "Created plan", name);
  }
  forgetAllEntitlements();
  revalidatePath("/admin", "layout");
  return { ok: true };
}

// Archiving hides a plan from new clients. Clients already on it are unaffected.
export async function archivePlanAction(form: FormData) {
  const { actor, problem } = await staff();
  if (problem) return;
  const db = await getDb();
  const archived = text(form, "archived") === "true";
  if (archived) {
    const [{ open }] = await db.select({ open: count() }).from(schema.plans).where(eq(schema.plans.archived, false));
    if (open <= 1) return;
  }
  const updated = await db.update(schema.plans).set({ archived }).where(eq(schema.plans.id, text(form, "id"))).returning();
  if (updated[0]) await record(actor, null, archived ? "Archived plan" : "Restored plan", updated[0].name);
  revalidatePath("/admin", "layout");
}
