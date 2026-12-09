"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db";
import { encryptSecret, generateApiKey, hashPassword, verifyPassword } from "@/lib/crypto";
import { endSession, hasAnyUser, requireUser, startSession } from "@/lib/session";
import { runCheck, type CheckOutput } from "@/lib/check";
import { normalizeRuleValue } from "@/engine/rules";
import { isEmailSyntaxValid, normalizeEmail } from "@/engine/email";

export interface FormState {
  error?: string;
  ok?: boolean;
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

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
  const [user] = await db
    .insert(schema.users)
    .values({ orgId: org.id, email, passwordHash: hashPassword(password) })
    .returning();
  await startSession(user.id);
  redirect("/rules");
}

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  const email = normalizeEmail(text(form, "email"));
  const password = String(form.get("password") ?? "");
  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return { error: "That email or password isn't right." };
  }
  await startSession(user.id);
  redirect("/rules");
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}

export async function createRuleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const { org } = await requireUser();
  const channel = text(form, "channel");
  const matchType = text(form, "matchType");
  const action = text(form, "action");
  if (action !== "allow" && action !== "block") return { error: "Pick allow or block." };

  const normalized = normalizeRuleValue(channel, matchType, text(form, "value"));
  if (!normalized.ok) return { error: normalized.error };

  const db = await getDb();
  const [existing] = await db
    .select({ id: schema.rules.id })
    .from(schema.rules)
    .where(
      and(
        eq(schema.rules.orgId, org.id),
        eq(schema.rules.channel, channel),
        eq(schema.rules.matchType, matchType),
        eq(schema.rules.value, normalized.value),
        eq(schema.rules.action, action),
      ),
    )
    .limit(1);
  if (existing) return { error: "That rule already exists." };

  await db.insert(schema.rules).values({
    orgId: org.id,
    channel,
    matchType,
    value: normalized.value,
    action,
    note: text(form, "note").slice(0, 200),
  });
  revalidatePath("/rules");
  return { ok: true };
}

export async function toggleRuleAction(form: FormData) {
  const { org } = await requireUser();
  const db = await getDb();
  await db
    .update(schema.rules)
    .set({ enabled: text(form, "enabled") === "true" })
    .where(and(eq(schema.rules.id, text(form, "id")), eq(schema.rules.orgId, org.id)));
  revalidatePath("/rules");
}

export async function deleteRuleAction(form: FormData) {
  const { org } = await requireUser();
  const db = await getDb();
  await db
    .delete(schema.rules)
    .where(and(eq(schema.rules.id, text(form, "id")), eq(schema.rules.orgId, org.id)));
  revalidatePath("/rules");
}

export interface TestState {
  error?: string;
  result?: CheckOutput;
}

export async function testCheckAction(_prev: TestState, form: FormData): Promise<TestState> {
  const { org } = await requireUser();
  const email = text(form, "email");
  const phone = text(form, "phone");
  if (!email && !phone) return { error: "Enter an email, a phone number, or both." };
  const result = await runCheck(org, { email: email || undefined, phone: phone || undefined }, { record: false });
  return { result };
}

export interface KeyState {
  error?: string;
  keyId?: string;
  secret?: string;
}

export async function createKeyAction(_prev: KeyState, form: FormData): Promise<KeyState> {
  const { org } = await requireUser();
  const name = text(form, "name");
  const env = text(form, "env") === "test" ? "test" : "live";
  if (!name) return { error: "Give the key a name, like the flow that will use it." };

  const { keyId, secret } = generateApiKey(env);
  const db = await getDb();
  await db
    .insert(schema.apiKeys)
    .values({ orgId: org.id, name: name.slice(0, 80), env, keyId, secretEnc: encryptSecret(secret) });
  revalidatePath("/keys");
  return { keyId, secret };
}

export async function revokeKeyAction(form: FormData) {
  const { org } = await requireUser();
  const db = await getDb();
  await db
    .update(schema.apiKeys)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(schema.apiKeys.id, text(form, "id")), eq(schema.apiKeys.orgId, org.id), isNull(schema.apiKeys.revokedAt)),
    );
  revalidatePath("/keys");
}

export async function saveSettingsAction(_prev: FormState, form: FormData): Promise<FormState> {
  const { org } = await requireUser();
  const name = text(form, "name");
  if (!name) return { error: "Enter your organisation's name." };
  const db = await getDb();
  await db
    .update(schema.orgs)
    .set({
      name: name.slice(0, 80),
      blockDisposable: form.get("blockDisposable") === "on",
      checkMx: form.get("checkMx") === "on",
    })
    .where(eq(schema.orgs.id, org.id));
  revalidatePath("/", "layout");
  return { ok: true };
}
