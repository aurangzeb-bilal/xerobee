"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { getDb, schema } from "@/db";
import type { users } from "@/db/schema";
import { decryptSecret, encryptSecret, sha256 } from "@/lib/crypto";
import { addressFromHeaders, limiters } from "@/lib/rate-limit";
import { clearPendingTwoFactor, pendingTwoFactorUserId, requireUser, startSession } from "@/lib/session";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUri,
  verifyTotp,
} from "@/lib/totp";

type User = typeof users.$inferSelect;

function recoveryHashes(user: User): string[] {
  try {
    const parsed: unknown = JSON.parse(user.recoveryCodeHashes ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

// Checks an authenticator code or a recovery code and records its use, so neither
// can be accepted a second time. Returns false and changes nothing when it is wrong.
async function consumeCode(user: User, input: string): Promise<boolean> {
  const db = await getDb();
  const digits = input.replace(/\s/g, "");

  if (/^\d{6}$/.test(digits)) {
    const secret = user.totpSecretEnc ? decryptSecret(user.totpSecretEnc) : null;
    if (!secret) return false;
    const step = verifyTotp(secret, digits, user.totpLastStep);
    if (step === null) return false;
    await db.update(schema.users).set({ totpLastStep: step }).where(eq(schema.users.id, user.id));
    return true;
  }

  const hash = sha256(normalizeRecoveryCode(input));
  const hashes = recoveryHashes(user);
  if (!hashes.includes(hash)) return false;
  await db
    .update(schema.users)
    .set({ recoveryCodeHashes: JSON.stringify(hashes.filter((h) => h !== hash)) })
    .where(eq(schema.users.id, user.id));
  return true;
}

// Failed codes share the failed sign-in allowance for the client's address.
async function attemptGate() {
  const { failedLoginPerIp } = limiters();
  const address = addressFromHeaders(await headers());
  const gate = failedLoginPerIp.peek(address);
  const minutes = Math.ceil(gate.retryAfterSeconds / 60);
  return {
    blocked: gate.allowed
      ? null
      : `Too many attempts. Try again in about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
    recordFailure: () => void failedLoginPerIp.take(address),
  };
}

export interface CodeState {
  error?: string;
}

// Second step of sign-in, after the password was accepted.
export async function verifyTwoFactorAction(_prev: CodeState, form: FormData): Promise<CodeState> {
  const gate = await attemptGate();
  if (gate.blocked) return { error: gate.blocked };

  const userId = await pendingTwoFactorUserId();
  if (!userId) redirect("/login");

  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (!user || !user.totpEnabledAt) redirect("/login");

  if (!(await consumeCode(user, String(form.get("code") ?? "")))) {
    gate.recordFailure();
    return { error: "That code isn't right. Check the app and try again." };
  }

  await clearPendingTwoFactor();
  await startSession(user.id);
  redirect("/rules");
}

export interface SetupState {
  error?: string;
  // Present while setup is in progress.
  secret?: string;
  qrDataUrl?: string;
}

// Creates a new authenticator secret and shows it. Nothing is enforced until a code confirms it.
export async function beginTwoFactorSetupAction(_prev: SetupState, _form: FormData): Promise<SetupState> {
  const { user } = await requireUser();
  if (user.totpEnabledAt) return { error: "Two-step sign-in is already on." };

  const secret = generateTotpSecret();
  const db = await getDb();
  await db
    .update(schema.users)
    .set({ totpSecretEnc: encryptSecret(secret), totpLastStep: null })
    .where(eq(schema.users.id, user.id));

  const qrDataUrl = await QRCode.toDataURL(otpauthUri(secret, user.email), { margin: 1, width: 220 });
  return { secret, qrDataUrl };
}

export interface ConfirmState {
  error?: string;
  // Shown once, when two-step sign-in is switched on.
  recoveryCodes?: string[];
}

export async function confirmTwoFactorAction(_prev: ConfirmState, form: FormData): Promise<ConfirmState> {
  const { user } = await requireUser();
  if (user.totpEnabledAt) return { error: "Two-step sign-in is already on." };

  const secret = user.totpSecretEnc ? decryptSecret(user.totpSecretEnc) : null;
  if (!secret) return { error: "Start setup again." };

  const step = verifyTotp(secret, String(form.get("code") ?? "").replace(/\s/g, ""), null);
  if (step === null) return { error: "That code isn't right. Check the app and try again." };

  const recoveryCodes = generateRecoveryCodes();
  const db = await getDb();
  await db
    .update(schema.users)
    .set({
      totpEnabledAt: new Date(),
      totpLastStep: step,
      recoveryCodeHashes: JSON.stringify(recoveryCodes.map(sha256)),
    })
    .where(eq(schema.users.id, user.id));
  revalidatePath("/settings");
  return { recoveryCodes };
}

export async function disableTwoFactorAction(_prev: CodeState, form: FormData): Promise<CodeState> {
  const { user } = await requireUser();
  if (!user.totpEnabledAt) return {};

  const gate = await attemptGate();
  if (gate.blocked) return { error: gate.blocked };

  if (!(await consumeCode(user, String(form.get("code") ?? "")))) {
    gate.recordFailure();
    return { error: "That code isn't right. Check the app and try again." };
  }

  const db = await getDb();
  await db
    .update(schema.users)
    .set({ totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: null })
    .where(eq(schema.users.id, user.id));
  revalidatePath("/settings");
  return {};
}
