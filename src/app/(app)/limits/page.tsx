import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { deleteLimitAction, setLimitPreviewAction, toggleLimitAction } from "@/app/limit-actions";
import { LimitForm } from "@/components/LimitForm";
import { describeLimit, windowLabel } from "@/engine/velocity";
import { currentApp } from "@/lib/app";
import { can } from "@/lib/roles";
import { requireUser } from "@/lib/session";

export default async function LimitsPage() {
  const { org, user } = await requireUser();
  const canEdit = can(user.role, "rules.edit");
  const { current: app } = await currentApp(org.id);
  const db = await getDb();
  const limits = await db
    .select()
    .from(schema.velocityLimits)
    .where(eq(schema.velocityLimits.appId, app.id))
    .orderBy(asc(schema.velocityLimits.scope), asc(schema.velocityLimits.createdAt));

  return (
    <>
      <div className="pagehead">
        <h1>Velocity limits for {app.name}</h1>
        <div className="muted">
          A limit stops a burst: once the allowed number of checks share the same number, prefix, country,
          address, domain, or IP inside the window, further ones are blocked until earlier checks age out. Blocked
          checks still count, so a burst that keeps coming stays blocked. Anything an allow rule lets through is
          neither counted nor limited.
        </div>
      </div>

      {canEdit && (
        <div className="card">
          <h2>Add a limit</h2>
          <LimitForm />
          <div className="muted" style={{ marginTop: 8 }}>
            Start in preview to see how often a limit would trip before it blocks anyone. A limit on each
            domain or each country also covers the big ones, such as gmail.com, so set it well above normal
            traffic.
          </div>
        </div>
      )}

      <div className="card">
        {limits.length === 0 ? (
          <div className="empty">
            {canEdit
              ? "No limits yet. A common first one: phone numbers in each country, 30 in any 10 minutes, in preview."
              : "No limits yet. An editor, admin, or owner can add one."}
          </div>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Counts</th>
                  <th>Allows</th>
                  <th>Action</th>
                  <th>Times over</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {limits.map((limit) => (
                  <tr key={limit.id} className={limit.enabled ? "" : "off"}>
                    <td>{describeLimit(limit.scope, limit.value)}</td>
                    <td className="muted">
                      {limit.maxCount.toLocaleString("en")} in any {windowLabel(limit.windowSeconds)}
                    </td>
                    <td>
                      <span className={"badge " + (!limit.enabled ? "" : limit.preview ? "preview" : "block")}>
                        {!limit.enabled ? "Paused" : limit.preview ? "Preview" : "Block"}
                      </span>
                    </td>
                    <td className="muted">{limit.hits.toLocaleString("en")}</td>
                    <td className="actions">
                      {canEdit && (
                        <>
                          <form action={setLimitPreviewAction}>
                            <input type="hidden" name="id" value={limit.id} />
                            <input type="hidden" name="preview" value={String(!limit.preview)} />
                            <button className="small">{limit.preview ? "Enforce" : "Preview"}</button>
                          </form>
                          <form action={toggleLimitAction}>
                            <input type="hidden" name="id" value={limit.id} />
                            <input type="hidden" name="enabled" value={String(!limit.enabled)} />
                            <button className="small">{limit.enabled ? "Pause" : "Resume"}</button>
                          </form>
                          <form action={deleteLimitAction}>
                            <input type="hidden" name="id" value={limit.id} />
                            <button className="small danger">Delete</button>
                          </form>
                        </>
                      )}
                    </td>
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
