import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { revokeKeyAction } from "@/app/actions";
import { KeyForm } from "@/components/KeyForm";
import { currentApp } from "@/lib/app";
import { can } from "@/lib/roles";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export default async function KeysPage() {
  const { org, user } = await requireUser();
  const canManage = can(user.role, "keys.manage");
  const { current: app } = await currentApp(org.id);
  const db = await getDb();
  const keys = await db
    .select()
    .from(schema.apiKeys)
    .where(eq(schema.apiKeys.appId, app.id))
    .orderBy(desc(schema.apiKeys.createdAt));

  return (
    <>
      <div className="pagehead">
        <h1>API keys for {app.name}</h1>
        <div className="muted">
          Every key here checks against this app's rules. To replace a key, create a new one, move your
          flow to it, then revoke the old one; the rules stay as they are. Test keys run the same rules
          but aren't logged or counted.
        </div>
      </div>

      {canManage && (
        <div className="card">
          <h2>Create a key</h2>
          <KeyForm appId={app.id} />
        </div>
      )}

      <div className="card">
        {keys.length === 0 ? (
          <div className="empty">
            {canManage
              ? `Create a key above so a flow can check against ${app.name}'s rules.`
              : `${app.name} has no API keys yet. An owner or admin can create one.`}
          </div>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Key</th>
                  <th>Mode</th>
                  <th>Created</th>
                  <th>Last used</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {keys.map((key) => (
                  <tr key={key.id} className={key.revokedAt ? "off" : ""}>
                    <td>{key.name}</td>
                    <td>
                      <code>{key.prefix}…</code>
                    </td>
                    <td>
                      <span className="badge">{key.revokedAt ? "Revoked" : key.env === "live" ? "Live" : "Test"}</span>
                    </td>
                    <td className="muted">{dateFormat.format(key.createdAt)}</td>
                    <td className="muted">{key.lastUsedAt ? dateFormat.format(key.lastUsedAt) : "Never"}</td>
                    <td className="actions">
                      {canManage && !key.revokedAt && (
                        <form action={revokeKeyAction}>
                          <input type="hidden" name="id" value={key.id} />
                          <button className="small danger">Revoke</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Calling the API</h2>
        <pre>
          <code>{`curl -X POST $XEROBEE_URL/v1/check \\
  -H "Authorization: Bearer $XEROBEE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"email": "someone@example.com", "phone": "+447400123456", "context": "registration"}'`}</code>
        </pre>
      </div>
    </>
  );
}
