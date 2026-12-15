import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { createClientAction } from "@/app/admin-actions";
import { ActionForm } from "@/components/ActionForm";
import { StatusBadge, formatDay, statusText } from "@/components/StatusBadge";
import { listClients, needsAttention, trialEndingSoon } from "@/lib/admin";
import { requirePlatformAdmin } from "@/lib/session";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "ending", label: "Trials ending in 7 days" },
  { key: "attention", label: "Needs attention" },
];

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { ready } = await requirePlatformAdmin();
  if (!ready) return null;
  const { show } = await searchParams;
  const filter = FILTERS.some((f) => f.key === show) ? show! : "all";

  const all = await listClients();
  const clients = all.filter((c) => (filter === "ending" ? trialEndingSoon(c) : filter === "attention" ? needsAttention(c) : true));
  const db = await getDb();
  const plans = await db.select().from(schema.plans).where(eq(schema.plans.archived, false)).orderBy(schema.plans.monthlyChecks);

  return (
    <>
      <div className="pagehead">
        <h1>Clients</h1>
        <div className="muted">
          {all.length} {all.length === 1 ? "organisation" : "organisations"}, {all.filter(trialEndingSoon).length} with a trial
          ending within 7 days, {all.filter(needsAttention).length} needing attention.
        </div>
      </div>

      <div className="card">
        <h2>Add a client</h2>
        <ActionForm action={createClientAction}>
          <div className="row">
            <div className="field grow">
              <label htmlFor="client-name">Organisation</label>
              <input id="client-name" name="name" type="text" placeholder="Acme Payments" maxLength={80} required />
            </div>
            <div className="field grow">
              <label htmlFor="client-email">Owner's email</label>
              <input id="client-email" name="email" type="email" placeholder="owner@acme.com" required />
            </div>
            <div className="field">
              <label htmlFor="client-plan">Plan</label>
              <select id="client-plan" name="planId" defaultValue={plans[0]?.id}>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="client-start">Starts as</label>
              <select id="client-start" name="start" defaultValue="trial">
                <option value="trial">Trial</option>
                <option value="active">Active, no end date</option>
              </select>
            </div>
            <button className="primary">Add client</button>
          </div>
        </ActionForm>
        <div className="muted" style={{ marginTop: 8 }}>
          A trial runs for the number of days set on the plan. Xerobee doesn't send email, so you pass the owner's
          invite link on yourself.
        </div>
      </div>

      <div className="card">
        <div className="tabs">
          {FILTERS.map((f) => (
            <Link key={f.key} href={f.key === "all" ? "/admin" : `/admin?show=${f.key}`} className={"navlink" + (filter === f.key ? " active" : "")}>
              {f.label}
            </Link>
          ))}
        </div>
        {clients.length === 0 ? (
          <div className="empty">{filter === "all" ? "No clients yet. Add the first one above." : "No clients match this filter."}</div>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Organisation</th>
                  <th>Plan</th>
                  <th>Status</th>
                  <th>Checks this month</th>
                  <th>Members</th>
                  <th>Last check</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((client) => (
                  <tr key={client.org.id}>
                    <td>
                      <Link href={`/admin/clients/${client.org.id}`} className="link">
                        {client.org.name}
                      </Link>
                    </td>
                    <td>
                      {client.plan?.name ?? "None"}
                      {client.overrides.length > 0 && <span className="muted"> + {client.overrides.length} override{client.overrides.length === 1 ? "" : "s"}</span>}
                    </td>
                    <td>
                      <StatusBadge state={client.state} />
                      <div className="muted" style={{ fontSize: 12 }}>{statusText(client.state)}</div>
                    </td>
                    <td>
                      {client.quota.used.toLocaleString("en")} of {client.quota.allowed.toLocaleString("en")}
                      <span className={client.quota.level === "ok" ? "muted" : ""}> ({client.quota.percent}%)</span>
                    </td>
                    <td className="muted">{client.members === 0 ? "Not joined yet" : client.members}</td>
                    <td className="muted">{client.lastCheckAt ? formatDay(client.lastCheckAt) : "Never"}</td>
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
