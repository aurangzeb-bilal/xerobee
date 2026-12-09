import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Org } from "@/db/schema";
import { checkEmail } from "@/engine/email";
import { checkPhone } from "@/engine/phone";
import { maskEmail, maskPhone } from "@/engine/mask";
import type { EmailResult, PhoneResult } from "@/engine/types";
import { isDisposable, resolveMx } from "./lookups";

export interface CheckInput {
  email?: string;
  phone?: string;
  context?: string;
}

export interface CheckOutput {
  decision: "allow" | "block";
  email?: EmailResult;
  phone?: PhoneResult;
}

interface RunOptions {
  // When false (dashboard test box, test-mode keys) nothing is logged or counted.
  record: boolean;
  apiKeyId?: string;
}

export async function runCheck(org: Org, input: CheckInput, options: RunOptions): Promise<CheckOutput> {
  const started = Date.now();
  const db = await getDb();
  const rules = await db
    .select()
    .from(schema.rules)
    .where(and(eq(schema.rules.orgId, org.id), eq(schema.rules.enabled, true)));

  const email = input.email
    ? await checkEmail(input.email, rules, {
        blockDisposable: org.blockDisposable,
        checkMx: org.checkMx,
        isDisposable,
        resolveMx,
      })
    : undefined;
  const phone = input.phone ? checkPhone(input.phone, rules) : undefined;

  const decision = email?.decision === "block" || phone?.decision === "block" ? "block" : "allow";
  const output: CheckOutput = { decision, ...(email && { email }), ...(phone && { phone }) };

  if (options.record) {
    const hitIds = [email?.rule_id, phone?.rule_id].filter((id): id is string => !!id);
    if (hitIds.length > 0) {
      await db
        .update(schema.rules)
        .set({ hits: sql`${schema.rules.hits} + 1` })
        .where(inArray(schema.rules.id, hitIds));
    }
    await db.insert(schema.checkLogs).values({
      orgId: org.id,
      apiKeyId: options.apiKeyId ?? null,
      context: (input.context ?? "").slice(0, 64),
      decision,
      emailMasked: input.email ? maskEmail(email?.normalized ?? input.email.trim().slice(0, 254)) : null,
      emailReason: email?.reason ?? null,
      phoneMasked: input.phone ? maskPhone(phone?.e164 ?? input.phone.trim().slice(0, 32)) : null,
      phoneReason: phone?.reason ?? null,
      latencyMs: Date.now() - started,
    });
  }

  return output;
}
