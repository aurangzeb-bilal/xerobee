"use server";

import crypto from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, schema, type Db } from "@/db";
import type { User } from "@/db/schema";
import { findInvite, findResetUser } from "@/lib/team";
import { hashPassword, sha256, verifyPassword } from "@/lib/crypto";
import { isEmailSyntaxValid, normalizeEmail } from "@/engine/email";
import { addressFromHeaders, limiters } from "@/lib/rate-limit";
import { ROLE_LABELS, asRole, assignableRoles, can, canManageMember, deniedMessage, isRole } from "@/lib/roles";
import { requireUser, startSession } from "@/lib/session";
import { entitlement, planLimitMessage, writeDenied } from "@/lib/subscription";

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

const INVITE_DAYS = 7;
const RESET_HOURS = 24;
const MIN_PASSWORD = 10;

function newToken() {
  const token = crypto.randomBytes(32).toString("base64url");
  return { token, hash: sha256(token) };
}

export interface LinkState {
  error?: string;
  // Path of a one-time link, shown once to the person who created it.
  link?: string;
  email?: string;
}

export interface TeamState {
  error?: string;
  ok?: boolean;
}

export async function inviteAction(_prev: LinkState, form: FormData): Promise<LinkState> {
  const session = await requireUser();
  const { org, user } = session;
  const denied = await writeDenied(session, "team.manage");
  if (denied) return { error: denied };

  const email = normalizeEmail(text(form, "email"));
  const role = text(form, "role");
  if (!isEmailSyntaxValid(email)) return { error: "Enter a valid email address." };
  if (!isRole(role) || !assignableRoles(user.role).includes(role)) {
    return { error: "Pick a role you're allowed to give." };
  }

  const db = await getDb();
  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (existing) return { error: "That email already has an account." };

  const [pending] = await db.select().from(schema.invites).where(eq(schema.invites.email, email)).limit(1);
  if (pending && pending.orgId !== org.id) return { error: "That email already has an account." };
  // An earlier invite can only be replaced by someone who could have sent it.
  if (pending && !canManageMember(user.role, pending.role)) {
    return { error: `${email} already has an invite as ${ROLE_LABELS[asRole(pending.role)]}, which only an owner can change.` };
  }

  const [{ members }] = await db.select({ members: count() }).from(schema.users).where(eq(schema.users.orgId, org.id));
  const [{ invited }] = await db.select({ invited: count() }).from(schema.invites).where(eq(schema.invites.orgId, org.id));
  const { limits } = await entitlement(org.id);
  if (!pending && members + invited >= limits.maxMembers) return { error: planLimitMessage("team members, counting open invites", limits.maxMembers) };

  const { token, hash } = newToken();
  if (pending) await db.delete(schema.invites).where(eq(schema.invites.id, pending.id));
  await db.insert(schema.invites).values({
    orgId: org.id,
    email,
    role,
    tokenHash: hash,
    invitedBy: user.email,
    expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
  });
  revalidatePath("/team");
  return { link: `/invite/${token}`, email };
}

export async function cancelInviteAction(form: FormData) {
  const { org, user } = await requireUser();
  const db = await getDb();
  const [invite] = await db
    .select()
    .from(schema.invites)
    .where(and(eq(schema.invites.id, text(form, "id")), eq(schema.invites.orgId, org.id)))
    .limit(1);
  if (!invite || !canManageMember(user.role, invite.role)) return;
  await db.delete(schema.invites).where(eq(schema.invites.id, invite.id));
  revalidatePath("/team");
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Loads the signed-in person and the member they want to change inside a
// transaction that holds the organisation's member rows, so two people changing
// each other at the same moment cannot leave the organisation without an owner.
async function changeMember(
  form: FormData,
  change: (tx: Tx, target: User, actor: User) => Promise<string | null>,
): Promise<TeamState> {
  const session = await requireUser();
  const db = await getDb();
  const error = await db.transaction(async (tx) => {
    const members = await tx.select().from(schema.users).where(eq(schema.users.orgId, session.org.id)).for("update");
    const actor = members.find((m) => m.id === session.user.id);
    const target = members.find((m) => m.id === text(form, "userId"));
    if (!actor) return "Sign in again.";
    if (!target) return "That person is no longer on the team.";
    if (target.id === actor.id) return "You can't change your own access. Ask another owner.";
    if (!canManageMember(actor.role, target.role)) return deniedMessage(actor.role);
    return change(tx, target, actor);
  });
  if (error) return { error };
  revalidatePath("/team");
  return { ok: true };
}

export async function changeRoleAction(_prev: TeamState, form: FormData): Promise<TeamState> {
  const role = text(form, "role");
  return changeMember(form, async (tx, target, actor) => {
    if (!isRole(role) || !assignableRoles(actor.role).includes(role)) return "Pick a role you're allowed to give.";
    await tx.update(schema.users).set({ role }).where(eq(schema.users.id, target.id));
    return null;
  });
}

export async function removeMemberAction(_prev: TeamState, form: FormData): Promise<TeamState> {
  return changeMember(form, async (tx, target) => {
    await tx.delete(schema.users).where(eq(schema.users.id, target.id));
    return null;
  });
}

// For a member who has lost their authenticator and recovery codes.
export async function resetMemberTwoFactorAction(_prev: TeamState, form: FormData): Promise<TeamState> {
  return changeMember(form, async (tx, target) => {
    await tx
      .update(schema.users)
      .set({ totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: null })
      .where(eq(schema.users.id, target.id));
    return null;
  });
}

// Creates a one-time link that lets a member choose a new password.
export async function createResetLinkAction(_prev: LinkState, form: FormData): Promise<LinkState> {
  const { token, hash } = newToken();
  let email = "";
  const result = await changeMember(form, async (tx, target) => {
    email = target.email;
    await tx
      .update(schema.users)
      .set({ resetTokenHash: hash, resetExpiresAt: new Date(Date.now() + RESET_HOURS * 60 * 60 * 1000) })
      .where(eq(schema.users.id, target.id));
    return null;
  });
  if (result.error) return { error: result.error };
  return { link: `/reset/${token}`, email };
}

export interface PasswordState {
  error?: string;
  ok?: boolean;
}

function passwordProblem(form: FormData): string | null {
  const password = String(form.get("password") ?? "");
  if (password.length < MIN_PASSWORD) return `Use a password of at least ${MIN_PASSWORD} characters.`;
  if (password !== String(form.get("confirm") ?? "")) return "The two passwords don't match.";
  return null;
}

export async function acceptInviteAction(_prev: PasswordState, form: FormData): Promise<PasswordState> {
  const found = await findInvite(text(form, "token"));
  if (!found) return { error: "This invite has expired or was cancelled. Ask for a new one." };
  const problem = passwordProblem(form);
  if (problem) return { error: problem };

  const db = await getDb();
  const user = await db.transaction(async (tx) => {
    // Deleting first means a link opened twice can only create one account.
    const removed = await tx.delete(schema.invites).where(eq(schema.invites.id, found.invite.id)).returning();
    if (removed.length === 0) return null;
    const [created] = await tx
      .insert(schema.users)
      .values({
        orgId: found.invite.orgId,
        email: found.invite.email,
        passwordHash: hashPassword(String(form.get("password"))),
        role: asRole(found.invite.role),
      })
      .onConflictDoNothing()
      .returning();
    return created ?? null;
  });
  if (!user) return { error: "This invite has already been used. Sign in instead." };
  await startSession(user);
  redirect("/rules");
}

export async function resetPasswordAction(_prev: PasswordState, form: FormData): Promise<PasswordState> {
  const user = await findResetUser(text(form, "token"));
  if (!user) return { error: "This link has expired or was already used. Ask for a new one." };
  const problem = passwordProblem(form);
  if (problem) return { error: problem };

  const db = await getDb();
  await db
    .update(schema.users)
    .set({ passwordHash: hashPassword(String(form.get("password"))), resetTokenHash: null, resetExpiresAt: null })
    .where(eq(schema.users.id, user.id));
  // Two-step sign-in, when on, still applies at the next sign-in.
  redirect("/login?reset=1");
}

export async function changePasswordAction(_prev: PasswordState, form: FormData): Promise<PasswordState> {
  const { user } = await requireUser();
  const { failedLoginPerIp } = limiters();
  const address = addressFromHeaders(await headers());
  const gate = failedLoginPerIp.peek(address);
  if (!gate.allowed) {
    const minutes = Math.ceil(gate.retryAfterSeconds / 60);
    return { error: `Too many attempts. Try again in about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.` };
  }
  if (!verifyPassword(String(form.get("current") ?? ""), user.passwordHash)) {
    failedLoginPerIp.take(address);
    return { error: "Your current password isn't right." };
  }
  const problem = passwordProblem(form);
  if (problem) return { error: problem };

  const passwordHash = hashPassword(String(form.get("password")));
  const db = await getDb();
  await db
    .update(schema.users)
    .set({ passwordHash, resetTokenHash: null, resetExpiresAt: null })
    .where(eq(schema.users.id, user.id));
  // Other devices are signed out by the change; this one stays signed in.
  await startSession({ id: user.id, passwordHash });
  return { ok: true };
}
