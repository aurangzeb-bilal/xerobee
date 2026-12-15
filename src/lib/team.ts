import { and, eq, gt } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { sha256 } from "./crypto";

// Looks up an invite by the token in its link. Expired invites are not returned.
export async function findInvite(token: string) {
  const db = await getDb();
  const [row] = await db
    .select({ invite: schema.invites, org: schema.orgs })
    .from(schema.invites)
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.invites.orgId))
    .where(and(eq(schema.invites.tokenHash, sha256(token)), gt(schema.invites.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

// Looks up the member a password-reset link belongs to. Expired links return nothing.
export async function findResetUser(token: string) {
  const db = await getDb();
  const [user] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.resetTokenHash, sha256(token)), gt(schema.users.resetExpiresAt, new Date())))
    .limit(1);
  return user ?? null;
}
