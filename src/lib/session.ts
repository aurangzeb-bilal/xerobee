import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { sha256, signToken, verifyToken } from "./crypto";

const COOKIE = "xb_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

interface SessionPayload {
  uid: string;
  exp: number;
  // Fingerprint of the password the session was started with. A session stops
  // working as soon as the password changes.
  pv?: string;
  // Absent on a full session. "2fa" marks the short-lived token issued after the
  // password step, which must never be accepted as a session.
  typ?: "2fa";
}

const PENDING_COOKIE = "xb_2fa";
const PENDING_MAX_AGE_SECONDS = 5 * 60;

const passwordVersion = (passwordHash: string) => sha256(passwordHash).slice(0, 16);

export async function startSession(user: { id: string; passwordHash: string }) {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS;
  const payload: SessionPayload = { uid: user.id, exp, pv: passwordVersion(user.passwordHash) };
  (await cookies()).set(COOKIE, signToken(payload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

// After a correct password, a user with two-step sign-in gets this marker instead of a session.
export async function startPendingTwoFactor(userId: string) {
  const exp = Math.floor(Date.now() / 1000) + PENDING_MAX_AGE_SECONDS;
  (await cookies()).set(PENDING_COOKIE, signToken({ uid: userId, exp, typ: "2fa" } satisfies SessionPayload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: PENDING_MAX_AGE_SECONDS,
  });
}

export async function pendingTwoFactorUserId(): Promise<string | null> {
  const payload = verifyToken<SessionPayload>((await cookies()).get(PENDING_COOKIE)?.value);
  if (!payload || payload.typ !== "2fa" || payload.exp < Date.now() / 1000) return null;
  return payload.uid;
}

export async function clearPendingTwoFactor() {
  (await cookies()).delete(PENDING_COOKIE);
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser() {
  const payload = verifyToken<SessionPayload>((await cookies()).get(COOKIE)?.value);
  if (!payload || payload.typ || payload.exp < Date.now() / 1000) return null;
  const db = await getDb();
  const [row] = await db
    .select({ user: schema.users, org: schema.orgs })
    .from(schema.users)
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.users.orgId))
    .where(eq(schema.users.id, payload.uid))
    .limit(1);
  if (!row || payload.pv !== passwordVersion(row.user.passwordHash)) return null;
  return row;
}

// For pages and actions behind the login. Every query after this is scoped to the returned org.
export async function requireUser() {
  const session = await currentUser();
  if (!session) redirect("/login");
  return session;
}

export async function hasAnyUser(): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
  return rows.length > 0;
}

// For the back office. Anyone who is not platform staff gets "not found", so the
// area's existence isn't advertised. Staff must have two-step sign-in on before
// they can use it; ready is false until they do.
export async function requirePlatformAdmin() {
  const session = await requireUser();
  if (!session.user.platformAdmin) notFound();
  return { ...session, ready: !!session.user.totpEnabledAt };
}
