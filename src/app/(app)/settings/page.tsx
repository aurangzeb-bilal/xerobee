import { requireUser } from "@/lib/session";
import { SettingsForm } from "@/components/SettingsForm";
import { DomainLookup } from "@/components/DomainLookup";
import { TwoFactorCard } from "@/components/TwoFactorCard";
import { builtInMode } from "@/lib/check";
import { disposableCount } from "@/lib/lookups";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export default async function SettingsPage() {
  const { org, user } = await requireUser();
  let recoveryCodesLeft = 0;
  try {
    recoveryCodesLeft = (JSON.parse(user.recoveryCodeHashes ?? "[]") as unknown[]).length;
  } catch {
    recoveryCodesLeft = 0;
  }
  return (
    <>
      <div className="pagehead">
        <h1>Settings</h1>
        <div className="muted">Signed in as {user.email}</div>
      </div>
      <div className="card">
        <h2>Built-in checks</h2>
        <SettingsForm
          name={org.name}
          disposable={builtInMode(org.blockDisposable, org.previewDisposable)}
          mx={builtInMode(org.checkMx, org.previewMx)}
        />
      </div>
      <div className="card">
        <h2>Two-step sign-in</h2>
        <TwoFactorCard
          enabled={!!user.totpEnabledAt}
          enabledOn={user.totpEnabledAt ? dateFormat.format(user.totpEnabledAt) : null}
          recoveryCodesLeft={recoveryCodesLeft}
        />
      </div>
      <div className="card">
        <h2>Disposable domain list</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          The built-in list holds {disposableCount.toLocaleString("en")} throwaway mail domains. Look one up to
          see whether it's covered.
        </p>
        <DomainLookup />
      </div>
    </>
  );
}
