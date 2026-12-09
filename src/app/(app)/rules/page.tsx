import Link from "next/link";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { deleteRuleAction, toggleRuleAction } from "@/app/actions";
import { RuleForm } from "@/components/RuleForm";
import { TestPanel } from "@/components/TestPanel";
import { MATCH_LABELS, lineTypeLabel } from "@/lib/labels";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
];

export default async function RulesPage({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const { org } = await requireUser();
  const { channel } = await searchParams;
  const filter = channel === "email" || channel === "phone" ? channel : "all";
  const db = await getDb();

  const rules = await db
    .select()
    .from(schema.rules)
    .where(
      filter === "all"
        ? eq(schema.rules.orgId, org.id)
        : and(eq(schema.rules.orgId, org.id), eq(schema.rules.channel, filter)),
    )
    .orderBy(schema.rules.channel, desc(schema.rules.createdAt));

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [stats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      blocked: sql<number>`(count(*) filter (where ${schema.checkLogs.decision} = 'block'))::int`,
      median: sql<number | null>`percentile_cont(0.5) within group (order by ${schema.checkLogs.latencyMs})`,
    })
    .from(schema.checkLogs)
    .where(and(eq(schema.checkLogs.orgId, org.id), gte(schema.checkLogs.createdAt, since)));

  return (
    <>
      <div className="pagehead">
        <h1>Rules</h1>
        <div className="muted">
          The most specific matching rule wins. When two are equally specific, allow beats block.
        </div>
      </div>

      <div className="stats">
        <div className="stat">
          <div className="label">Checks, last 24 hours</div>
          <div className="value">{stats.total.toLocaleString()}</div>
        </div>
        <div className="stat">
          <div className="label">Blocked</div>
          <div className="value">{stats.blocked.toLocaleString()}</div>
        </div>
        <div className="stat">
          <div className="label">Median latency</div>
          <div className="value">{stats.median == null ? "–" : `${Math.round(stats.median)} ms`}</div>
        </div>
      </div>

      <div className="card">
        <h2>Add a rule</h2>
        <RuleForm />
      </div>

      <div className="card">
        <div className="tabs">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={f.key === "all" ? "/rules" : `/rules?channel=${f.key}`}
              className={"navlink" + (filter === f.key ? " active" : "")}
            >
              {f.label}
            </Link>
          ))}
        </div>
        {rules.length === 0 ? (
          <div className="empty">
            Add your first rule above. Until then, only the built-in validity checks apply.
          </div>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Match</th>
                  <th>Value</th>
                  <th>Action</th>
                  <th>Hits</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id} className={rule.enabled ? "" : "off"}>
                    <td>{rule.channel === "email" ? "Email" : "Phone"}</td>
                    <td className="muted">{MATCH_LABELS[rule.matchType] ?? rule.matchType}</td>
                    <td>
                      {rule.matchType === "line_type" ? lineTypeLabel(rule.value) : <code>{rule.value}</code>}
                    </td>
                    <td>
                      <span className={"badge " + (rule.enabled ? rule.action : "")}>
                        {rule.enabled ? (rule.action === "allow" ? "Allow" : "Block") : "Paused"}
                      </span>
                    </td>
                    <td className="muted">{rule.hits.toLocaleString()}</td>
                    <td className="actions">
                      <form action={toggleRuleAction}>
                        <input type="hidden" name="id" value={rule.id} />
                        <input type="hidden" name="enabled" value={String(!rule.enabled)} />
                        <button className="small">{rule.enabled ? "Pause" : "Resume"}</button>
                      </form>
                      <form action={deleteRuleAction}>
                        <input type="hidden" name="id" value={rule.id} />
                        <button className="small danger">Delete</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Test a value</h2>
        <TestPanel />
        <div className="muted" style={{ marginTop: 8 }}>
          Tests run against your live rules and aren't logged.
        </div>
      </div>
    </>
  );
}
