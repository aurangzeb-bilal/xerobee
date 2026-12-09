import { requireUser } from "@/lib/session";
import { SettingsForm } from "@/components/SettingsForm";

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
        <SettingsForm name={org.name} blockDisposable={org.blockDisposable} checkMx={org.checkMx} />
      </div>
    </>
  );
}
