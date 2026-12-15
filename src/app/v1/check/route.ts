import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { sha256 } from "@/lib/crypto";
import { runCheck } from "@/lib/check";
import { clientAddress, limiters, perKeyLimiter, rateLimitHeaders } from "@/lib/rate-limit";
import { entitlement, quotaFor, recordUsage } from "@/lib/subscription";

export const dynamic = "force-dynamic";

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

  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return rejectCredentials("missing_api_key", "Send your API key as: Authorization: Bearer <key>");
  }

  const db = await getDb();
  const [found] = await db
    .select({ key: schema.apiKeys, app: schema.apps })
    .from(schema.apiKeys)
    .innerJoin(schema.apps, eq(schema.apps.id, schema.apiKeys.appId))
    .where(and(eq(schema.apiKeys.keyHash, sha256(token)), isNull(schema.apiKeys.revokedAt)))
    .limit(1);
  if (!found) return rejectCredentials("invalid_api_key", "That API key is not valid or has been revoked.");

  // A lapsed subscription stops the API. Callers that fail open, such as the
  // Agama client, then let signups through unchecked.
  const plan = await entitlement(found.app.orgId);
  if (!plan.state.usable) {
    return error(402, "subscription_inactive", "This organisation's subscription is inactive. Checks are not being made.");
  }

  const quota = perKeyLimiter(plan.limits.ratePerMinute).take(found.key.id);
  const quotaHeaders = rateLimitHeaders(quota);
  if (!quota.allowed) {
    return tooManyRequests(`This key is limited to ${quota.limit} checks a minute. Try again shortly.`, quotaHeaders);
  }

  let body: unknown;
  try {
    body = await request.json();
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
