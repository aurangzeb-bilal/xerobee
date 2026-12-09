import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { decryptSecret } from "@/lib/crypto";
import { verifySignature } from "@/lib/signing";
import { runCheck } from "@/lib/check";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4096;

function error(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  const keyId = request.headers.get("x-xerobee-key")?.trim() ?? "";
  const timestamp = request.headers.get("x-xerobee-timestamp")?.trim() ?? "";
  const signature = request.headers.get("x-xerobee-signature")?.trim() ?? "";
  if (!keyId || !timestamp || !signature) {
    return error(
      401,
      "missing_signature",
      "Send the X-Xerobee-Key, X-Xerobee-Timestamp, and X-Xerobee-Signature headers.",
    );
  }

  // The signature covers the body exactly as sent, so it is read as text before parsing.
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) return error(413, "body_too_large", "The request body is too large.");

  const db = await getDb();
  const [found] = await db
    .select({ key: schema.apiKeys, org: schema.orgs })
    .from(schema.apiKeys)
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.apiKeys.orgId))
    .where(and(eq(schema.apiKeys.keyId, keyId), isNull(schema.apiKeys.revokedAt)))
    .limit(1);
  const secret = found ? decryptSecret(found.key.secretEnc) : null;
  if (!found || !secret) return error(401, "invalid_key", "That key ID is not valid or has been revoked.");

  const verdict = verifySignature(secret, timestamp, rawBody, signature);
  if (verdict === "bad_timestamp" || verdict === "expired") {
    return error(
      401,
      "timestamp_out_of_range",
      "X-Xerobee-Timestamp must be the current Unix time in seconds, within five minutes of the server's clock.",
    );
  }
  if (verdict !== "ok") {
    return error(
      401,
      "invalid_signature",
      "The signature doesn't match. Sign '<timestamp>.<body>' with HMAC-SHA256 and send it as hex.",
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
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
