import { cookies } from "next/headers";
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { App } from "@/db/schema";

// The dashboard shows one app at a time; this cookie remembers which.
const COOKIE = "xb_app";

// Every organisation starts with one app, which can be renamed.
export const DEFAULT_APP_NAME = "Default app";

export async function listApps(orgId: string): Promise<App[]> {
  const db = await getDb();
  return db
    .select()
    .from(schema.apps)
    .where(eq(schema.apps.orgId, orgId))
    .orderBy(asc(schema.apps.createdAt), asc(schema.apps.id));
}

// Returns the app the dashboard is showing, plus all of the organisation's apps.
// Falls back to the oldest app when nothing valid is remembered.
export async function currentApp(orgId: string): Promise<{ current: App; all: App[] }> {
  const all = await listApps(orgId);
  if (all.length === 0) throw new Error("This organisation has no apps");
  const remembered = (await cookies()).get(COOKIE)?.value;
  return { current: all.find((app) => app.id === remembered) ?? all[0], all };
}

// Only callable from a server action or route handler.
export async function rememberApp(appId: string) {
  (await cookies()).set(COOKIE, appId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}
