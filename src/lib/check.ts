import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { App } from "@/db/schema";
import { checkEmailWithPreview, checkIpWithPreview, checkPhoneWithPreview } from "@/engine/preview";
import { maskEmail, maskIp, maskPhone } from "@/engine/mask";
import type { CheckMode, EmailResult, IpResult, PhoneResult, WouldBlock } from "@/engine/types";
import { isDisposable, resolveMx } from "./lookups";
import { enabledLimits, evaluateLimits } from "./velocity";
import type { LimitOutcome } from "@/engine/velocity";

export interface CheckInput {
  email?: string;
  phone?: string;
  // The address of the person signing up, as seen by the calling flow.
  ip?: string;
  context?: string;
}

export interface CheckOutput {
  decision: "allow" | "block";
  // True when the check was allowed but something in preview would have blocked it.
  would_block: boolean;
  email?: EmailResult & Limited;
  phone?: PhoneResult & Limited;
  ip?: IpResult & Limited;
}

interface Limited {
  would_block: WouldBlock | null;
  // The velocity limit the value went over, when that is why it was blocked or flagged.
  limit_id?: string;
}

// Applies the outcome of the velocity limits to a value that passed everything else.
function withLimits<T extends { decision: "allow" | "block"; reason: string; rule_id: string | null } & Limited>(
  result: T,
  outcome: LimitOutcome,
): T {
  if (result.decision !== "allow") return result;
  if (outcome.blockedBy) {
    return { ...result, decision: "block", reason: "velocity_limit", rule_id: null, would_block: null, limit_id: outcome.blockedBy.id };
  }
  if (outcome.previewBy && !result.would_block) {
    return { ...result, would_block: { reason: "velocity_limit", rule_id: null }, limit_id: outcome.previewBy.id };
  }
  return result;
}

interface RunOptions {
  // When false (dashboard test box, test-mode keys) nothing is logged or counted.
  record: boolean;
  apiKeyId?: string;
}

export function builtInMode(enabled: boolean, preview: boolean): CheckMode {
  return !enabled ? "off" : preview ? "preview" : "block";
}

// Runs a check against one app's rules and built-in check settings.
export async function runCheck(app: App, input: CheckInput, options: RunOptions): Promise<CheckOutput> {
  const started = Date.now();
  const db = await getDb();
  const rules = await db
    .select()
    .from(schema.rules)
    .where(and(eq(schema.rules.appId, app.id), eq(schema.rules.enabled, true)));

  const limits = await enabledLimits(app.id);

  let email = input.email
    ? await checkEmailWithPreview(input.email, rules, {
        disposable: builtInMode(app.blockDisposable, app.previewDisposable),
        mx: builtInMode(app.checkMx, app.previewMx),
        isDisposable,
        resolveMx,
      })
    : undefined;
  let phone = input.phone ? checkPhoneWithPreview(input.phone, rules) : undefined;
  let ip = input.ip ? checkIpWithPreview(input.ip, rules) : undefined;

  // Velocity limits come last. A value an allow rule lets through is trusted and
  // is neither counted nor limited.
  if (email && email.reason !== "rule_allowed") {
    email = withLimits(email, await evaluateLimits(limits, "email", { email }, options.record));
  }
  if (phone && phone.reason !== "rule_allowed") {
    phone = withLimits(phone, await evaluateLimits(limits, "phone", { phone }, options.record));
  }
  if (ip && ip.valid && ip.reason !== "rule_allowed") {
    ip = withLimits(ip, await evaluateLimits(limits, "ip", { ip }, options.record));
  }

  const parts = [email, phone, ip];
  const decision = parts.some((part) => part?.decision === "block") ? "block" : "allow";
  const wouldBlock = decision === "allow" && parts.some((part) => !!part?.would_block);
  const output: CheckOutput = {
    decision,
    would_block: wouldBlock,
    ...(email && { email }),
    ...(phone && { phone }),
    ...(ip && { ip }),
  };

  if (options.record) {
    // Rules in preview count their hits too, so their impact is visible before they are enforced.
    const hitIds = parts
      .flatMap((part) => [part?.rule_id, part?.would_block?.rule_id])
      .filter((id): id is string => !!id);
    if (hitIds.length > 0) {
      await db
        .update(schema.rules)
        .set({ hits: sql`${schema.rules.hits} + 1` })
        .where(inArray(schema.rules.id, hitIds));
    }
    await db.insert(schema.checkLogs).values({
      orgId: app.orgId,
      appId: app.id,
      apiKeyId: options.apiKeyId ?? null,
      context: (input.context ?? "").slice(0, 64),
      decision,
      emailMasked: input.email ? maskEmail(email?.normalized ?? input.email.trim().slice(0, 254)) : null,
      // For a previewed block the log keeps the reason it would have been blocked for.
      emailReason: email?.would_block?.reason ?? email?.reason ?? null,
      phoneMasked: input.phone ? maskPhone(phone?.e164 ?? input.phone.trim().slice(0, 32)) : null,
      phoneReason: phone?.would_block?.reason ?? phone?.reason ?? null,
      ipMasked: ip?.normalized ? maskIp(ip.normalized) : null,
      ipReason: ip?.would_block?.reason ?? ip?.reason ?? null,
      wouldBlock,
      latencyMs: Date.now() - started,
    });
  }

  return output;
}
