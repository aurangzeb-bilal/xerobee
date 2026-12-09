import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { signToken, verifyToken } from "./crypto";

const COOKIE = "xb_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

interface SessionPayload {
  uid: string;
  exp: number;
}

export async function startSession(userId: string) {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS;
  (await cookies()).set(COOKIE, signToken({ uid: userId, exp } satisfies SessionPayload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser() {
  const payload = verifyToken<SessionPayload>((await cookies()).get(COOKIE)?.value);
  if (!payload || payload.exp < Date.now() / 1000) return null;
  const db = await getDb();
  const [row] = await db
    .select({ user: schema.users, org: schema.orgs })
    .from(schema.users)
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.users.orgId))
    .where(eq(schema.users.id, payload.uid))
    .limit(1);
  return row ?? null;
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
