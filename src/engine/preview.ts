import { checkEmail, matchEmailRule } from "./email";
import { checkIp } from "./ip";
import { checkPhone } from "./phone";
import type { CheckMode, EmailResult, EngineRule, IpResult, MxStatus, PhoneResult, WouldBlock } from "./types";

export interface PreviewEmailOptions {
  disposable: CheckMode;
  mx: CheckMode;
  isDisposable: (domain: string) => boolean;
  resolveMx: (domain: string) => Promise<MxStatus>;
}

// Each value is evaluated twice: once with only what is enforced, and once as if
// everything in preview were enforced too. A preview rule therefore never overrides
// an enforced rule, even when it is more specific.
//
// The one thing a preview rule does change is the built-in disposable list: any rule
// that matches an address, enforced or in preview, takes over from the list. So a
// block rule in preview on a listed domain lets that domain through (flagged as
// "would block") until the rule is enforced.

export async function checkEmailWithPreview(
  input: string,
  rules: EngineRule[],
  options: PreviewEmailOptions,
): Promise<EmailResult & { would_block: WouldBlock | null }> {
  const { isDisposable, resolveMx } = options;
  const previewRules = rules.filter((r) => r.preview);
  const enforced = await checkEmail(input, rules.filter((r) => !r.preview), {
    blockDisposable: options.disposable === "block",
    checkMx: options.mx === "block",
    isDisposable,
    resolveMx,
    skipDisposable: (email, domain) => matchEmailRule(previewRules, email, domain) !== null,
  });

  const anyPreview =
    options.disposable === "preview" || options.mx === "preview" || rules.some((r) => r.enabled && r.preview);
  if (enforced.decision === "block" || !anyPreview) return { ...enforced, would_block: null };

  const hypothetical = await checkEmail(input, rules, {
    blockDisposable: options.disposable !== "off",
    checkMx: options.mx !== "off",
    isDisposable,
    resolveMx,
  });
  return {
    ...enforced,
    would_block:
      hypothetical.decision === "block" ? { reason: hypothetical.reason, rule_id: hypothetical.rule_id } : null,
  };
}

export function checkPhoneWithPreview(
  input: string,
  rules: EngineRule[],
): PhoneResult & { would_block: WouldBlock | null } {
  const enforced = checkPhone(input, rules.filter((r) => !r.preview));
  if (enforced.decision === "block" || !rules.some((r) => r.enabled && r.preview)) {
    return { ...enforced, would_block: null };
  }
  const hypothetical = checkPhone(input, rules);
  return {
    ...enforced,
    would_block:
      hypothetical.decision === "block" ? { reason: hypothetical.reason, rule_id: hypothetical.rule_id } : null,
  };
}

export function checkIpWithPreview(input: string, rules: EngineRule[]): IpResult & { would_block: WouldBlock | null } {
  const enforced = checkIp(input, rules.filter((r) => !r.preview));
  if (enforced.decision === "block" || !rules.some((r) => r.enabled && r.preview)) {
    return { ...enforced, would_block: null };
  }
  const hypothetical = checkIp(input, rules);
  return {
    ...enforced,
    would_block:
      hypothetical.decision === "block" ? { reason: hypothetical.reason, rule_id: hypothetical.rule_id } : null,
  };
}
