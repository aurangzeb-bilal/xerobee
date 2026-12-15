"use server";

import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db";
import { encryptSecret, generateApiKey, hashPassword, verifyPassword } from "@/lib/crypto";
import { endSession, hasAnyUser, requireUser, startPendingTwoFactor, startSession } from "@/lib/session";
import { builtInMode, runCheck, type CheckOutput } from "@/lib/check";
import { DEFAULT_APP_NAME, currentApp } from "@/lib/app";
import { normalizeRuleValue } from "@/engine/rules";
import { DOMAIN_RE, isEmailSyntaxValid, normalizeEmail } from "@/engine/email";
import { overriddenListEntry } from "@/engine/overrides";
import { disposableMatch } from "@/lib/lookups";
import { addressFromHeaders, limiters } from "@/lib/rate-limit";
import type { Permission } from "@/lib/roles";
import { entitlement, planLimitMessage, writeDenied } from "@/lib/subscription";

export interface FormState {
  error?: string;
  ok?: boolean;
  // Extra information about a change that succeeded.
  notice?: string;
  // What was added, when one save can add several things.
  added?: string;
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

// The signed-in person, plus the refusal to show when their role lacks the permission.
async function requirePermission(permission: Permission) {
  const session = await requireUser();
  return { ...session, denied: await writeDenied(session, permission) };
}

export async function setupAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (await hasAnyUser()) return { error: "Setup is already done. Sign in instead." };

  const orgName = text(form, "org");
  const email = normalizeEmail(text(form, "email"));
  const password = String(form.get("password") ?? "");
  if (!orgName) return { error: "Enter your organisation's name." };
  if (!isEmailSyntaxValid(email)) return { error: "Enter a valid email address." };
  if (password.length < 10) return { error: "Use a password of at least 10 characters." };

  const db = await getDb();
  const [org] = await db.insert(schema.orgs).values({ name: orgName.slice(0, 80) }).returning();
  await db.insert(schema.apps).values({ orgId: org.id, name: DEFAULT_APP_NAME });
  // The first organisation runs the platform: its subscription has no end date
  // and its owner gets the back office.
  const [largest] = await db.select().from(schema.plans).orderBy(desc(schema.plans.monthlyChecks)).limit(1);
  if (largest) await db.insert(schema.subscriptions).values({ orgId: org.id, planId: largest.id, status: "active" });
  const [user] = await db
    .insert(schema.users)
    .values({ orgId: org.id, email, passwordHash: hashPassword(password), role: "owner", platformAdmin: true })
    .returning();
  await startSession(user);
  redirect("/rules");
}

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  // Too many failed attempts from this address: refuse before checking the
  // password at all, so even a correct guess gets nowhere until the limit eases.
  const { failedLoginPerIp } = limiters();
  const address = addressFromHeaders(await headers());
  const gate = failedLoginPerIp.peek(address);
  if (!gate.allowed) {
    const minutes = Math.ceil(gate.retryAfterSeconds / 60);
    return { error: `Too many sign-in attempts. Try again in about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.` };
  }

  const email = normalizeEmail(text(form, "email"));
  const password = String(form.get("password") ?? "");
  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    failedLoginPerIp.take(address);
    return { error: "That email or password isn't right." };
  }
  // With two-step sign-in on, the password alone does not start a session.
  if (user.totpEnabledAt) {
    await startPendingTwoFactor(user.id);
    redirect("/login/verify");
  }
  await startSession(user);
  redirect("/rules");
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}

export async function createRuleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const { org, denied } = await requirePermission("rules.edit");
  if (denied) return { error: denied };
  const channel = text(form, "channel");
  const matchType = text(form, "matchType");
  // "preview" is a block rule that reports matches without blocking.
  const choice = text(form, "action");
  if (choice !== "allow" && choice !== "block" && choice !== "preview") return { error: "Pick an action." };
  const action = choice === "allow" ? "allow" : "block";
  const preview = choice === "preview";

  // Rules are added to the app the dashboard is showing.
  const { current: app } = await currentApp(org.id);
  const db = await getDb();

  const { limits } = await entitlement(org.id);
  const maxRules = limits.maxRules;
  const [{ ruleCount }] = await db.select({ ruleCount: count() }).from(schema.rules).where(eq(schema.rules.appId, app.id));

  // Several countries can be picked at once. Each becomes its own rule, so it
  // can be paused or removed separately and keeps its own hit count.
  if (channel === "phone" && matchType === "country") {
    const picked = [...new Set(form.getAll("value").map((v) => String(v).trim()).filter(Boolean))];
    if (picked.length === 0) return { error: "Pick at least one country." };
    if (picked.length > 250) return { error: "Pick fewer countries at a time." };
    const codes: string[] = [];
    for (const value of picked) {
      const one = normalizeRuleValue(channel, matchType, value);
      if (!one.ok) return { error: one.error };
      codes.push(one.value);
    }
    const already = await db
      .select({ value: schema.rules.value })
      .from(schema.rules)
      .where(
        and(
          eq(schema.rules.appId, app.id),
          eq(schema.rules.channel, channel),
          eq(schema.rules.matchType, matchType),
          eq(schema.rules.action, action),
          inArray(schema.rules.value, codes),
        ),
      );
    const have = new Set(already.map((r) => r.value));
    const fresh = codes.filter((code) => !have.has(code));
    if (fresh.length > 0 && ruleCount + fresh.length > maxRules) return { error: planLimitMessage("rules in an app", maxRules) };
    const skipped = codes.length - fresh.length;
    if (fresh.length === 0) {
      return { error: codes.length === 1 ? `That rule already exists in ${app.name}.` : `Those rules already exist in ${app.name}.` };
    }
    const note = text(form, "note").slice(0, 200);
    await db
      .insert(schema.rules)
      .values(fresh.map((value) => ({ orgId: org.id, appId: app.id, channel, matchType, value, action, preview, note })));
    revalidatePath("/rules");
    const addedText = `Added ${fresh.length} ${fresh.length === 1 ? "rule" : "rules"}.`;
    const skippedText = skipped === 0 ? "" : ` ${skipped} already existed.`;
    return { ok: true, added: addedText + skippedText };
  }

  const normalized = normalizeRuleValue(channel, matchType, text(form, "value"));
  if (!normalized.ok) return { error: normalized.error };

  const [existing] = await db
    .select({ id: schema.rules.id })
    .from(schema.rules)
    .where(
      and(
        eq(schema.rules.appId, app.id),
        eq(schema.rules.channel, channel),
        eq(schema.rules.matchType, matchType),
        eq(schema.rules.value, normalized.value),
        eq(schema.rules.action, action),
      ),
    )
    .limit(1);
  if (existing) return { error: `That rule already exists in ${app.name}.` };
  if (ruleCount >= maxRules) return { error: planLimitMessage("rules in an app", maxRules) };

  await db.insert(schema.rules).values({
    orgId: org.id,
    appId: app.id,
    channel,
    matchType,
    value: normalized.value,
    action,
    preview,
    note: text(form, "note").slice(0, 200),
  });
  revalidatePath("/rules");

  const overridden = overriddenListEntry(
    { channel, matchType, value: normalized.value, action, enabled: true, preview },
    builtInMode(app.blockDisposable, app.previewDisposable) === "block",
    disposableMatch,
  );
  const covered = matchType === "exact" ? "this address is" : "these addresses are";
  return {
    ok: true,
    ...(overridden && {
      notice: preview
        ? `${overridden} is on the built-in disposable list. While this rule is in preview, it takes priority and ${covered} allowed.`
        : `${overridden} is on the built-in disposable list. This rule takes priority, so ${covered} allowed.`,
    }),
  };
}

export async function toggleRuleAction(form: FormData) {
  const { org, denied } = await requirePermission("rules.edit");
  if (denied) return;
  const db = await getDb();
  await db
    .update(schema.rules)
    .set({ enabled: text(form, "enabled") === "true" })
    .where(and(eq(schema.rules.id, text(form, "id")), eq(schema.rules.orgId, org.id)));
  revalidatePath("/rules");
}

export async function setRulePreviewAction(form: FormData) {
  const { org, denied } = await requirePermission("rules.edit");
  if (denied) return;
  const db = await getDb();
  await db
    .update(schema.rules)
    .set({ preview: text(form, "preview") === "true" })
    .where(
      and(eq(schema.rules.id, text(form, "id")), eq(schema.rules.orgId, org.id), eq(schema.rules.action, "block")),
    );
  revalidatePath("/rules");
}

export async function deleteRuleAction(form: FormData) {
  const { org, denied } = await requirePermission("rules.edit");
  if (denied) return;
  const db = await getDb();
  await db
    .delete(schema.rules)
    .where(and(eq(schema.rules.id, text(form, "id")), eq(schema.rules.orgId, org.id)));
  revalidatePath("/rules");
}

export interface TestState {
  error?: string;
  result?: CheckOutput;
  // Set when the email was allowed even though the built-in list would block its domain.
  listOverridden?: string;
}

export async function testCheckAction(_prev: TestState, form: FormData): Promise<TestState> {
  const { org } = await requireUser();
  const email = text(form, "email");
  const phone = text(form, "phone");
  const ip = text(form, "ip");
  if (!email && !phone && !ip) return { error: "Enter an email, a phone number, an IP address, or a combination." };
  const { current: app } = await currentApp(org.id);
  const result = await runCheck(
    app,
    { email: email || undefined, phone: phone || undefined, ip: ip || undefined },
    { record: false },
  );

  const listBlocks = builtInMode(app.blockDisposable, app.previewDisposable) === "block";
  const listed = result.email?.decision === "allow" && result.email.domain ? disposableMatch(result.email.domain) : null;
  return { result, ...(listBlocks && listed && { listOverridden: listed }) };
}

export interface KeyState {
  error?: string;
  keyId?: string;
  secret?: string;
}

export async function createKeyAction(_prev: KeyState, form: FormData): Promise<KeyState> {
  const { org, denied } = await requirePermission("keys.manage");
  if (denied) return { error: denied };
  const name = text(form, "name");
  const env = text(form, "env") === "test" ? "test" : "live";
  if (!name) return { error: "Give the key a name, like the flow that will use it." };

  const { all } = await currentApp(org.id);
  const app = all.find((a) => a.id === text(form, "appId"));
  if (!app) return { error: "Pick an app for the key." };

  const { keyId, secret } = generateApiKey(env);
  const db = await getDb();
  await db
    .insert(schema.apiKeys)
    .values({ orgId: org.id, appId: app.id, name: name.slice(0, 80), env, keyId, secretEnc: encryptSecret(secret) });
  revalidatePath("/keys");
  return { keyId, secret };
}

export async function revokeKeyAction(form: FormData) {
  const { org, denied } = await requirePermission("keys.manage");
  if (denied) return;
  const db = await getDb();
  await db
    .update(schema.apiKeys)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(schema.apiKeys.id, text(form, "id")), eq(schema.apiKeys.orgId, org.id), isNull(schema.apiKeys.revokedAt)),
    );
  revalidatePath("/keys");
}

export async function saveOrgAction(_prev: FormState, form: FormData): Promise<FormState> {
  const { org, denied } = await requirePermission("org.edit");
  if (denied) return { error: denied };
  const name = text(form, "name");
  if (!name) return { error: "Enter your organisation's name." };
  const db = await getDb();
  await db.update(schema.orgs).set({ name: name.slice(0, 80) }).where(eq(schema.orgs.id, org.id));
  revalidatePath("/", "layout");
  return { ok: true };
}

// Saves the built-in check modes for the app the dashboard is showing.
export async function saveChecksAction(_prev: FormState, form: FormData): Promise<FormState> {
  const { org, denied } = await requirePermission("checks.edit");
  if (denied) return { error: denied };
  const disposable = text(form, "disposable");
  const mx = text(form, "mx");
  const modes = ["off", "preview", "block"];
  if (!modes.includes(disposable) || !modes.includes(mx)) return { error: "Pick a mode for each check." };
  const { current: app } = await currentApp(org.id);
  const db = await getDb();
  await db
    .update(schema.apps)
    .set({
      blockDisposable: disposable !== "off",
      previewDisposable: disposable === "preview",
      checkMx: mx !== "off",
      previewMx: mx === "preview",
    })
    .where(eq(schema.apps.id, app.id));
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface DomainLookupState {
  error?: string;
  domain?: string;
  // The list entry that covers the domain, or null when it isn't listed.
  match?: string | null;
}

// Says whether a domain is on the built-in disposable list. Accepts a domain or a full address.
export async function lookupDomainAction(_prev: DomainLookupState, form: FormData): Promise<DomainLookupState> {
  await requireUser();
  const input = text(form, "domain").toLowerCase();
  const domain = input.slice(input.lastIndexOf("@") + 1).replace(/\.$/, "");
  if (!domain || domain.length > 253 || !DOMAIN_RE.test(domain)) {
    return { error: "Enter a domain like yopmail.com, or a full email address." };
  }
  return { domain, match: disposableMatch(domain) };
}
