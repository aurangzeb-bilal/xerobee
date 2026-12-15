import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { decryptSecret } from "@/lib/crypto";
import { verifySignature } from "@/lib/signing";
import { runCheck } from "@/lib/check";
import { clientAddress, limiters, perKeyLimiter, rateLimitHeaders } from "@/lib/rate-limit";
import { entitlement, quotaFor, recordUsage } from "@/lib/subscription";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4096;

function error(status: number, code: string, message: string, headers?: Record<string, string>) {
  return Response.json({ error: { code, message } }, { status, headers });
}

function tooManyRequests(message: string, headers: Record<string, string>) {
  return error(429, "rate_limited", message, headers);
}

export async function POST(request: Request) {
  const { failedAuthPerIp } = limiters();
  const address = clientAddress(request);

  // Only rejected credentials count against the address, so a valid key keeps
  // working even when something else at the same address is misconfigured.
  const rejectCredentials = (code: string, message: string) => {
    const attempts = failedAuthPerIp.take(address);
    return attempts.allowed
      ? error(401, code, message)
      : tooManyRequests("Too many rejected requests from this address. Try again shortly.", rateLimitHeaders(attempts));
  };

  const keyId = request.headers.get("x-xerobee-key")?.trim() ?? "";
  const timestamp = request.headers.get("x-xerobee-timestamp")?.trim() ?? "";
  const signature = request.headers.get("x-xerobee-signature")?.trim() ?? "";
  if (!keyId || !timestamp || !signature) {
    return rejectCredentials(
      "missing_signature",
      "Send the X-Xerobee-Key, X-Xerobee-Timestamp, and X-Xerobee-Signature headers.",
    );
  }

  // The signature covers the body exactly as sent, so it is read as text before parsing.
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) return error(413, "body_too_large", "The request body is too large.");

  const db = await getDb();
  const [found] = await db
    .select({ key: schema.apiKeys, app: schema.apps })
    .from(schema.apiKeys)
    .innerJoin(schema.apps, eq(schema.apps.id, schema.apiKeys.appId))
    .where(and(eq(schema.apiKeys.keyId, keyId), isNull(schema.apiKeys.revokedAt)))
    .limit(1);
  const secret = found ? decryptSecret(found.key.secretEnc) : null;
  if (!found || !secret) return rejectCredentials("invalid_key", "That key ID is not valid or has been revoked.");

  const verdict = verifySignature(secret, timestamp, rawBody, signature);
  if (verdict === "bad_timestamp" || verdict === "expired") {
    return rejectCredentials(
      "timestamp_out_of_range",
      "X-Xerobee-Timestamp must be the current Unix time in seconds, within five minutes of the server's clock.",
    );
  }
  if (verdict !== "ok") {
    return rejectCredentials(
      "invalid_signature",
      "The signature doesn't match. Sign '<timestamp>.<body>' with HMAC-SHA256 and send it as hex.",
    );
  }

  // A lapsed subscription stops the API. Callers that fail open, such as the
  // Agama client, then let signups through unchecked.
  const plan = await entitlement(found.app.orgId);
  if (!plan.state.usable) {
    return error(402, "subscription_inactive", "This organisation's subscription is inactive. Checks are not being made.");
  }

  // The key's quota is only spent once the signature is verified, so a request
  // that merely names a key ID cannot use up that key's allowance.
  const quota = perKeyLimiter(plan.limits.ratePerMinute).take(found.key.id);
  const quotaHeaders = rateLimitHeaders(quota);
  if (!quota.allowed) {
    return tooManyRequests(`This key is limited to ${quota.limit} checks a minute. Try again shortly.`, quotaHeaders);
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return error(400, "invalid_json", "The request body must be JSON.");
  }
  const { email, phone, ip, context } = (body ?? {}) as Record<string, unknown>;

  const isText = (v: unknown, max: number) => typeof v === "string" && v.trim() !== "" && v.length <= max;
  if (email !== undefined && !isText(email, 320)) {
    return error(400, "invalid_email_field", "email must be a non-empty string.");
  }
  if (phone !== undefined && !isText(phone, 40)) {
    return error(400, "invalid_phone_field", "phone must be a non-empty string.");
  }
  // An empty or missing ip is fine: flows send it only when they could read one.
  if (ip !== undefined && ip !== null && (typeof ip !== "string" || ip.length > 64)) {
    return error(400, "invalid_ip_field", "ip must be a string.");
  }
  if (context !== undefined && typeof context !== "string") {
    return error(400, "invalid_context_field", "context must be a string.");
  }
  const hasIp = typeof ip === "string" && ip.trim() !== "";
  if (email === undefined && phone === undefined && !hasIp) {
    return error(400, "nothing_to_check", "Send an email, a phone, an ip, or a combination.");
  }

  const live = found.key.env === "live";
  if (live) {
    const month = await quotaFor(found.app.orgId, plan.limits);
    if (month.level === "blocked") {
      return error(
        402,
        "quota_exceeded",
        `This month's allowance of ${month.allowed} checks, and the margin above it, is used up. Checks are not being made.`,
        quotaHeaders,
      );
    }
  }

  const result = await runCheck(
    found.app,
    {
      email: email as string | undefined,
      phone: phone as string | undefined,
      ip: hasIp ? (ip as string) : undefined,
      context: context as string | undefined,
    },
    { record: live, apiKeyId: found.key.id },
  );

  await db.update(schema.apiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.apiKeys.id, found.key.id));
  if (live) await recordUsage(found.app.orgId, plan.limits);

  // The same outcome is repeated in headers so callers without a JSON parser
  // (such as Agama flow code) can read it directly.
  const headers: Record<string, string> = {
    ...quotaHeaders,
    "X-Xerobee-Decision": result.decision,
    "X-Xerobee-Would-Block": String(result.would_block),
  };
  if (result.email) headers["X-Xerobee-Email-Reason"] = result.email.reason;
  if (result.phone) headers["X-Xerobee-Phone-Reason"] = result.phone.reason;
  if (result.ip) headers["X-Xerobee-Ip-Reason"] = result.ip.reason;

  return Response.json(result, { headers });
}
