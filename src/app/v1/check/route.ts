import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { sha256 } from "@/lib/crypto";
import { runCheck } from "@/lib/check";

export const dynamic = "force-dynamic";

function error(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return error(401, "missing_api_key", "Send your API key as: Authorization: Bearer <key>");
  }

  const db = await getDb();
  const [found] = await db
    .select({ key: schema.apiKeys, org: schema.orgs })
    .from(schema.apiKeys)
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.apiKeys.orgId))
    .where(and(eq(schema.apiKeys.keyHash, sha256(token)), isNull(schema.apiKeys.revokedAt)))
    .limit(1);
  if (!found) return error(401, "invalid_api_key", "That API key is not valid or has been revoked.");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, "invalid_json", "The request body must be JSON.");
  }
  const { email, phone, context } = (body ?? {}) as Record<string, unknown>;

  const isText = (v: unknown, max: number) => typeof v === "string" && v.trim() !== "" && v.length <= max;
  if (email !== undefined && !isText(email, 320)) {
    return error(400, "invalid_email_field", "email must be a non-empty string.");
  }
  if (phone !== undefined && !isText(phone, 40)) {
    return error(400, "invalid_phone_field", "phone must be a non-empty string.");
  }
  if (context !== undefined && typeof context !== "string") {
    return error(400, "invalid_context_field", "context must be a string.");
  }
  if (email === undefined && phone === undefined) {
    return error(400, "nothing_to_check", "Send an email, a phone, or both.");
  }

  const result = await runCheck(
    found.org,
    { email: email as string | undefined, phone: phone as string | undefined, context: context as string | undefined },
    { record: found.key.env === "live", apiKeyId: found.key.id },
  );

  await db.update(schema.apiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.apiKeys.id, found.key.id));

  // The same outcome is repeated in headers so callers without a JSON parser
  // (such as Agama flow code) can read it directly.
  const headers: Record<string, string> = {
    "X-Xerobee-Decision": result.decision,
    "X-Xerobee-Would-Block": String(result.would_block),
  };
  if (result.email) headers["X-Xerobee-Email-Reason"] = result.email.reason;
  if (result.phone) headers["X-Xerobee-Phone-Reason"] = result.phone.reason;

  return Response.json(result, { headers });
}
