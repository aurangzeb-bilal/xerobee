import Link from "next/link";
import { desc } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requirePlatformAdmin } from "@/lib/session";

const timeFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

export default async function ActivityPage() {
  const { ready } = await requirePlatformAdmin();
  if (!ready) return null;
  const db = await getDb();
  const events = await db.select().from(schema.adminEvents).orderBy(desc(schema.adminEvents.createdAt)).limit(200);

  return (
    <>
      <div className="pagehead">
        <h1>Activity</h1>
        <div className="muted">The latest 200 changes made in the back office, newest first.</div>
      </div>
      <div className="card">
        {events.length === 0 ? (
          <div className="empty">Changes made in the back office will be listed here.</div>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Client</th>
                  <th>Change</th>
                  <th>Detail</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id}>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{timeFormat.format(event.createdAt)}</td>
                    <td>
                      {event.orgId ? (
                        <Link href={`/admin/clients/${event.orgId}`} className="link">
                          {event.orgName}
                        </Link>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>{event.action}</td>
                    <td className="muted">{event.detail}</td>
                    <td className="muted">{event.actor}</td>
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
