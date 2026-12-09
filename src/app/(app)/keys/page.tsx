import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { revokeKeyAction } from "@/app/actions";
import { KeyForm } from "@/components/KeyForm";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export default async function KeysPage() {
  const { org } = await requireUser();
  const db = await getDb();
  const keys = await db
    .select()
    .from(schema.apiKeys)
    .where(eq(schema.apiKeys.orgId, org.id))
    .orderBy(desc(schema.apiKeys.createdAt));

  return (
    <>
      <div className="pagehead">
        <h1>API keys</h1>
        <div className="muted">
          Create one key per flow so each can be revoked on its own. Test keys run the same rules but
          aren't logged or counted.
        </div>
      </div>

      <div className="card">
        <h2>Create a key</h2>
        <KeyForm />
      </div>

      <div className="card">
        {keys.length === 0 ? (
          <div className="empty">Create a key above to start calling the API.</div>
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
                      {!key.revokedAt && (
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
