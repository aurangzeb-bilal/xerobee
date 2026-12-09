import { Resolver } from "node:dns/promises";
import disposableDomains from "disposable-email-domains/index.json";
import type { MxStatus } from "@/engine/types";

const disposable = new Set<string>(disposableDomains as string[]);

export const disposableCount = disposable.size;

// The list entry that covers this domain (the domain itself or a parent of it), if any.
export function disposableMatch(domain: string): string | null {
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join(".");
    if (disposable.has(candidate)) return candidate;
  }
  return null;
}

// True for a listed domain or any subdomain of one.
export function isDisposable(domain: string): boolean {
  return disposableMatch(domain) !== null;
}

const resolver = new Resolver({ timeout: 1500, tries: 1 });
const MX_TTL_MS = 10 * 60 * 1000;
const MX_CACHE_MAX = 5000;
const mxCache = new Map<string, { status: MxStatus; expires: number }>();

const NOT_THERE = new Set(["ENOTFOUND", "ENODATA"]);

async function lookupMx(domain: string): Promise<MxStatus> {
  try {
    const records = await resolver.resolveMx(domain);
    // A single record pointing at "." is the standard way to say "this domain takes no mail".
    const usable = records.filter((r) => r.exchange && r.exchange !== ".");
    if (usable.length > 0) return "ok";
    if (records.length > 0) return "missing";
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "";
    // The domain itself doesn't exist, so there is nothing more to look up.
    if (code === "ENOTFOUND") return "missing";
    if (code !== "ENODATA") return "unknown";
  }
  // The domain exists but has no MX records: mail falls back to its address record.
  try {
    return (await resolver.resolve4(domain)).length > 0 ? "ok" : "missing";
  } catch (err) {
    return NOT_THERE.has((err as NodeJS.ErrnoException).code ?? "") ? "missing" : "unknown";
  }
}

export async function resolveMx(domain: string): Promise<MxStatus> {
  const cached = mxCache.get(domain);
  if (cached && cached.expires > Date.now()) return cached.status;
  const status = await lookupMx(domain);
  // DNS failures are not cached so the next request tries again.
  if (status !== "unknown") {
    if (mxCache.size >= MX_CACHE_MAX) mxCache.clear();
    mxCache.set(domain, { status, expires: Date.now() + MX_TTL_MS });
  }
  return status;
}
