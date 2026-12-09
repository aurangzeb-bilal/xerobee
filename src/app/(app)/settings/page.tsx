import { requireUser } from "@/lib/session";
import { SettingsForm } from "@/components/SettingsForm";
import { DomainLookup } from "@/components/DomainLookup";
import { builtInMode } from "@/lib/check";
import { disposableCount } from "@/lib/lookups";

export default async function SettingsPage() {
  const { org, user } = await requireUser();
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
