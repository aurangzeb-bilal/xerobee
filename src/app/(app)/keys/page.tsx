import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { revokeKeyAction } from "@/app/actions";
import { KeyForm } from "@/components/KeyForm";
import { currentApp } from "@/lib/app";
import { can } from "@/lib/roles";

const SIGNING_EXAMPLE = `BODY='{"email": "someone@example.com", "phone": "+447400123456", "context": "registration"}'
TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$XEROBEE_SECRET" -hex | sed 's/^.* //')

curl -X POST $XEROBEE_URL/v1/check \\
  -H "Content-Type: application/json" \\
  -H "X-Xerobee-Key: $XEROBEE_KEY_ID" \\
  -H "X-Xerobee-Timestamp: $TS" \\
  -H "X-Xerobee-Signature: $SIG" \\
  -d "$BODY"`;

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
          Each key is an ID plus a secret. The secret signs every request and is never sent itself.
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
                  <th>Key ID</th>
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
                      <code>{key.keyId}</code>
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
        <h2>Signing a request</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Sign the Unix timestamp, a dot, and the exact request body with HMAC-SHA256 using the secret,
          and send the result as hex. Requests more than five minutes old are rejected.
        </p>
        <pre>
          <code>{SIGNING_EXAMPLE}</code>
        </pre>
      </div>
    </>
  );
}
