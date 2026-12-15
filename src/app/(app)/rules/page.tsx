import Link from "next/link";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { deleteRuleAction, setRulePreviewAction, toggleRuleAction } from "@/app/actions";
import { RuleForm } from "@/components/RuleForm";
import { TestPanel } from "@/components/TestPanel";
import { CHANNEL_LABELS, MATCH_LABELS, lineTypeLabel } from "@/lib/labels";
import { builtInMode } from "@/lib/check";
import { disposableMatch } from "@/lib/lookups";
import { currentApp } from "@/lib/app";
import { can } from "@/lib/roles";
import { COUNTRIES, countryName } from "@/lib/countries";
import { overriddenListEntry } from "@/engine/overrides";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "ip", label: "IP" },
];

export default async function RulesPage({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const { org, user } = await requireUser();
  const canEdit = can(user.role, "rules.edit");
  const { current: app } = await currentApp(org.id);
  const { channel } = await searchParams;
  const filter = channel === "email" || channel === "phone" || channel === "ip" ? channel : "all";
  const db = await getDb();

  const rules = await db
    .select()
    .from(schema.rules)
    .where(
      filter === "all"
        ? eq(schema.rules.appId, app.id)
        : and(eq(schema.rules.appId, app.id), eq(schema.rules.channel, filter)),
    )
    .orderBy(schema.rules.channel, desc(schema.rules.createdAt));

  // Rules that let through a domain the built-in disposable list would block.
  const listBlocks = builtInMode(app.blockDisposable, app.previewDisposable) === "block";
  const overridden = new Map(
    rules.map((rule) => [rule.id, overriddenListEntry(rule, listBlocks, disposableMatch)] as const),
  );

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [stats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      blocked: sql<number>`(count(*) filter (where ${schema.checkLogs.decision} = 'block'))::int`,
      wouldBlock: sql<number>`(count(*) filter (where ${schema.checkLogs.wouldBlock}))::int`,
      median: sql<number | null>`percentile_cont(0.5) within group (order by ${schema.checkLogs.latencyMs})`,
    })
    .from(schema.checkLogs)
    .where(and(eq(schema.checkLogs.appId, app.id), gte(schema.checkLogs.createdAt, since)));

  return (
    <>
      <div className="pagehead">
        <h1>Rules for {app.name}</h1>
        <div className="muted">
          The most specific matching rule wins. When two are equally specific, allow beats block. A rule
          in preview is counted and logged but doesn't block, and it takes over from the built-in
          disposable list for the addresses it matches.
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
          <div className="label">Would block (preview)</div>
          <div className="value">{stats.wouldBlock.toLocaleString()}</div>
        </div>
        <div className="stat">
          <div className="label">Median latency</div>
          <div className="value">{stats.median == null ? "–" : `${Math.round(stats.median)} ms`}</div>
        </div>
      </div>

      {canEdit && (
        <div className="card">
          <h2>Add a rule</h2>
          <RuleForm countries={COUNTRIES} />
        </div>
      )}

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
            {canEdit ? "Add your first rule above. Until then, only" : "No rules yet. Only"} the built-in validity checks apply.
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
                    <td>{CHANNEL_LABELS[rule.channel] ?? rule.channel}</td>
                    <td className="muted">{MATCH_LABELS[rule.matchType] ?? rule.matchType}</td>
                    <td>
                      {rule.matchType === "line_type" ? (
                        lineTypeLabel(rule.value)
                      ) : rule.matchType === "country" ? (
                        <>
                          {countryName(rule.value)} <code>{rule.value}</code>
                        </>
                      ) : (
                        <code>{rule.value}</code>
                      )}
                      {overridden.get(rule.id) && (
                        <div className="notice inline">
                          Overrides the built-in list, which blocks {overridden.get(rule.id)}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={"badge " + (!rule.enabled ? "" : rule.preview ? "preview" : rule.action)}>
                        {!rule.enabled ? "Paused" : rule.preview ? "Preview" : rule.action === "allow" ? "Allow" : "Block"}
                      </span>
                    </td>
                    <td className="muted">{rule.hits.toLocaleString()}</td>
                    <td className="actions">
                      {canEdit && (
                        <>
                      {rule.action === "block" && (
                        <form action={setRulePreviewAction}>
                          <input type="hidden" name="id" value={rule.id} />
                          <input type="hidden" name="preview" value={String(!rule.preview)} />
                          <button className="small">{rule.preview ? "Enforce" : "Preview"}</button>
                        </form>
                      )}
                      <form action={toggleRuleAction}>
                        <input type="hidden" name="id" value={rule.id} />
                        <input type="hidden" name="enabled" value={String(!rule.enabled)} />
                        <button className="small">{rule.enabled ? "Pause" : "Resume"}</button>
                      </form>
                      <form action={deleteRuleAction}>
                        <input type="hidden" name="id" value={rule.id} />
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
