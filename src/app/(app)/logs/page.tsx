import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { REASON_LABELS, wouldBlockLabel } from "@/lib/labels";
import { currentApp } from "@/lib/app";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});

function reasonText(reason: string | null, wouldBlock: boolean): string {
  if (!reason) return "";
  // On a "would block" row, a field that passed still says so; only the previewed reason is reworded.
  return wouldBlock && reason !== "ok" && reason !== "rule_allowed" ? wouldBlockLabel(reason) : (REASON_LABELS[reason] ?? reason);
}

export default async function LogsPage() {
  const { org } = await requireUser();
  const { current: app } = await currentApp(org.id);
  const db = await getDb();
  const logs = await db
    .select()
    .from(schema.checkLogs)
    .where(eq(schema.checkLogs.appId, app.id))
    .orderBy(desc(schema.checkLogs.createdAt))
    .limit(200);

  return (
    <>
      <div className="pagehead">
        <h1>Logs for {app.name}</h1>
        <div className="muted">
          The latest 200 checks made with this app's live API keys. Emails, phone numbers, and IP addresses are stored masked.
        </div>
      </div>
      <div className="card">
        {logs.length === 0 ? (
          <div className="empty">Checks will appear here once a flow calls the API with a live key.</div>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Decision</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>IP</th>
                  <th>Context</th>
                  <th>Latency</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{dateFormat.format(log.createdAt)}</td>
                    <td>
                      <span className={"badge " + (log.wouldBlock ? "preview" : log.decision)}>
                        {log.wouldBlock ? "Would block" : log.decision === "allow" ? "Allow" : "Block"}
                      </span>
                    </td>
                    <td>
                      {log.emailMasked ? (
                        <>
                          <code>{log.emailMasked}</code>
                          <div className="muted">{reasonText(log.emailReason, log.wouldBlock)}</div>
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>
                      {log.phoneMasked ? (
                        <>
                          <code>{log.phoneMasked}</code>
                          <div className="muted">{reasonText(log.phoneReason, log.wouldBlock)}</div>
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>
                      {log.ipMasked ? (
                        <>
                          <code>{log.ipMasked}</code>
                          {log.ipReason && log.ipReason !== "ok" && (
                            <div className="muted">{reasonText(log.ipReason, log.wouldBlock)}</div>
                          )}
                        </>
                      ) : (
                        <span className="muted">{log.ipReason === "invalid_ip" ? "Unreadable" : "–"}</span>
                      )}
                    </td>
                    <td className="muted">{log.context || "–"}</td>
                    <td className="muted">{log.latencyMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
