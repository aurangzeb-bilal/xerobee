import { and, count, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { currentApp } from "@/lib/app";
import { SettingsForm } from "@/components/SettingsForm";
import { AppsCard } from "@/components/AppsCard";
import { OrgForm } from "@/components/OrgForm";
import { DomainLookup } from "@/components/DomainLookup";
import { TwoFactorCard } from "@/components/TwoFactorCard";
import { builtInMode } from "@/lib/check";
import { disposableCount } from "@/lib/lookups";
import { ROLE_LABELS, asRole, can } from "@/lib/roles";
import { PasswordForm } from "@/components/PasswordForm";
import { changePasswordAction } from "@/app/team-actions";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export default async function SettingsPage() {
  const { org, user } = await requireUser();
  const { current: app, all } = await currentApp(org.id);

  const db = await getDb();
  const ruleCounts = await db
    .select({ appId: schema.rules.appId, n: count() })
    .from(schema.rules)
    .where(eq(schema.rules.orgId, org.id))
    .groupBy(schema.rules.appId);
  const keyCounts = await db
    .select({ appId: schema.apiKeys.appId, n: count() })
    .from(schema.apiKeys)
    .where(and(eq(schema.apiKeys.orgId, org.id), isNull(schema.apiKeys.revokedAt)))
    .groupBy(schema.apiKeys.appId);
  const countFor = (rows: { appId: string; n: number }[], id: string) => rows.find((r) => r.appId === id)?.n ?? 0;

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
        <div className="muted">
          Signed in as {user.email} ({ROLE_LABELS[asRole(user.role)]})
        </div>
      </div>
      <div className="card">
        <h2>Built-in checks for {app.name}</h2>
        <SettingsForm
          // Re-created when the app changes, so the menus show that app's settings.
          key={app.id}
          disposable={builtInMode(app.blockDisposable, app.previewDisposable)}
          mx={builtInMode(app.checkMx, app.previewMx)}
          readOnly={!can(user.role, "checks.edit")}
        />
      </div>
      {can(user.role, "apps.manage") && (
        <div className="card">
          <h2>Apps</h2>
          <AppsCard
            apps={all.map((a) => ({
              id: a.id,
              name: a.name,
              current: a.id === app.id,
              rules: countFor(ruleCounts, a.id),
              activeKeys: countFor(keyCounts, a.id),
            }))}
          />
        </div>
      )}
      {can(user.role, "org.edit") && (
        <div className="card">
          <h2>Organisation</h2>
          <OrgForm name={org.name} />
        </div>
      )}
      <div className="card">
        <h2>Password</h2>
        <PasswordForm action={changePasswordAction} submitLabel="Change password" />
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
