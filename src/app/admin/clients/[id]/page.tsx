import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  activateAction,
  addTrialDaysAction,
  cancelAction,
  changePlanAction,
  inviteOwnerAction,
  removeOverrideAction,
  saveNotesAction,
  setOverrideAction,
  suspendAction,
} from "@/app/admin-actions";
import { ActionForm } from "@/components/ActionForm";
import { StatusBadge, formatDay, statusText } from "@/components/StatusBadge";
import { GRACE_DAYS, LIMIT_KEYS, LIMIT_LABELS, causeText, isLimitKey } from "@/engine/subscription";
import { getClient, recentUsage } from "@/lib/admin";
import { ROLE_LABELS, asRole } from "@/lib/roles";
import { requirePlatformAdmin } from "@/lib/session";

const timeFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { ready } = await requirePlatformAdmin();
  if (!ready) return null;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const client = await getClient(id);
  if (!client) notFound();

  const { org, subscription, plan, state, quota, limits, overrides } = client;
  const db = await getDb();
  const now = new Date();
  const plans = await db.select().from(schema.plans).orderBy(schema.plans.monthlyChecks);
  const members = await db.select().from(schema.users).where(eq(schema.users.orgId, org.id)).orderBy(schema.users.createdAt);
  const invites = await db.select().from(schema.invites).where(eq(schema.invites.orgId, org.id));
  const apps = await db.select().from(schema.apps).where(eq(schema.apps.orgId, org.id));
  const events = await db.select().from(schema.adminEvents).where(eq(schema.adminEvents.orgId, org.id)).orderBy(desc(schema.adminEvents.createdAt)).limit(30);
  const usage = await recentUsage(org.id);
  const trialRunning = state.phase === "trial";
  const hidden = <input type="hidden" name="orgId" value={org.id} />;

  return (
    <>
      <div className="pagehead">
        <div className="muted">
          <Link href="/admin" className="link">Clients</Link> / {org.name}
        </div>
        <h1>
          {org.name} <StatusBadge state={state} />
        </h1>
        <div className="muted">
          {statusText(state)}. Client since {formatDay(org.createdAt)}.
          {state.phase === "grace" && ` Everything still works because ${causeText(state.cause)} less than ${GRACE_DAYS} days ago.`}
          {state.phase === "inactive" && ` The API refuses this client's checks and their dashboard is read-only, because ${causeText(state.cause)}.`}
        </div>
      </div>

      <div className="card">
        <h2>Usage this month</h2>
        <div className={"meter " + quota.level} role="img" aria-label={`${quota.percent}% of the monthly allowance used`}>
          <span style={{ width: `${Math.min(100, quota.percent)}%` }} />
        </div>
        <p style={{ marginBottom: 0 }}>
          {quota.used.toLocaleString("en")} of {quota.allowed.toLocaleString("en")} checks ({quota.percent}%).{" "}
          <span className="muted">
            {quota.level === "blocked"
              ? "Checks are refused until next month or until the allowance is raised."
              : `Checks are served up to ${quota.hardLimit.toLocaleString("en")}, then refused.`}
          </span>
        </p>
        {usage.length > 1 && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Earlier: {usage.slice(1).map((u) => `${u.month} ${u.checks.toLocaleString("en")}`).join(" · ")}
          </p>
        )}
      </div>

      <div className="card">
        <h2>Subscription</h2>
        <dl className="facts" style={{ marginBottom: 16 }}>
          <div>
            <dt>Plan</dt>
            <dd>{plan?.name ?? "None"}</dd>
          </div>
          <div>
            <dt>Trial ends</dt>
            <dd>{subscription?.status === "trialing" ? formatDay(subscription.trialEndsAt) : "–"}</dd>
          </div>
          <div>
            <dt>Paid until</dt>
            <dd>{subscription?.status === "active" ? (subscription.paidUntil ? formatDay(subscription.paidUntil) : "No end date") : "–"}</dd>
          </div>
          <div>
            <dt>Trials given</dt>
            <dd>{subscription?.trialsGranted ?? 0}</dd>
          </div>
        </dl>

        <ActionForm action={changePlanAction} okText="Plan changed" style={{ marginBottom: 12 }}>
          {hidden}
          <div className="field">
            <label htmlFor="planId">Plan</label>
            <div className="row" style={{ alignItems: "center" }}>
              <select id="planId" name="planId" defaultValue={plan?.id} style={{ maxWidth: 260 }}>
                {plans.filter((p) => !p.archived || p.id === plan?.id).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}: {p.monthlyChecks.toLocaleString("en")} checks a month{p.archived ? " (archived)" : ""}
                  </option>
                ))}
              </select>
              <button>Change plan</button>
            </div>
          </div>
        </ActionForm>

        <ActionForm action={addTrialDaysAction} okText={trialRunning ? "Trial extended" : "Trial started"} style={{ marginBottom: 12 }}>
          {hidden}
          <div className="field">
            <label htmlFor="days">{trialRunning ? "Extend the trial by" : "Start a new trial of"}</label>
            <div className="row" style={{ alignItems: "center" }}>
              <input id="days" name="days" type="text" inputMode="numeric" defaultValue={trialRunning ? "7" : String(plan?.trialDays || 14)} style={{ maxWidth: 90 }} required />
              <span className="muted">days</span>
              <button>{trialRunning ? "Extend trial" : "Start trial"}</button>
            </div>
            {!trialRunning && subscription?.status === "active" && (
              <div className="muted">This replaces the active subscription with a trial.</div>
            )}
          </div>
        </ActionForm>

        <ActionForm action={activateAction} okText="Marked as active" style={{ marginBottom: 12 }}>
          {hidden}
          <div className="field">
            <label htmlFor="paidUntil">Mark as paying, until (leave empty for no end date)</label>
            <div className="row" style={{ alignItems: "center" }}>
              <input
                id="paidUntil"
                name="paidUntil"
                type="date"
                defaultValue={subscription?.status === "active" && subscription.paidUntil ? subscription.paidUntil.toISOString().slice(0, 10) : ""}
                style={{ maxWidth: 180 }}
              />
              <button>{subscription?.status === "active" ? "Update" : "Activate"}</button>
            </div>
          </div>
        </ActionForm>

        <div className="row" style={{ alignItems: "flex-start" }}>
          {subscription?.status !== "suspended" && (
            <ActionForm
              action={suspendAction}
              okText="Suspended"
              confirm={`Suspend ${org.name}? Their checks are refused straight away and their dashboard becomes read-only.`}
            >
              {hidden}
              <button className="danger">Suspend</button>
            </ActionForm>
          )}
          {subscription?.status !== "cancelled" && (
            <ActionForm
              action={cancelAction}
              okText="Cancelled"
              confirm={`Cancel ${org.name}'s subscription? Their checks are refused straight away. Their data is kept.`}
            >
              {hidden}
              <button className="danger">Cancel subscription</button>
            </ActionForm>
          )}
        </div>
        {(subscription?.status === "suspended" || subscription?.status === "cancelled") && (
          <p className="muted" style={{ marginBottom: 0 }}>To bring this client back, start a trial or mark them as paying.</p>
        )}
      </div>

      <div className="card">
        <h2>Limits and overrides</h2>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Limit</th>
                <th>Plan</th>
                <th>In effect</th>
                <th>Override</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {LIMIT_KEYS.map((key) => {
                const override = overrides.find((o) => o.key === key);
                const expired = !!override?.expiresAt && override.expiresAt <= now;
                return (
                  <tr key={key}>
                    <td>{LIMIT_LABELS[key]}</td>
                    <td className="muted">{plan ? plan[key].toLocaleString("en") : "–"}</td>
                    <td>{limits[key].toLocaleString("en")}</td>
                    <td className="muted">
                      {override
                        ? `${override.value.toLocaleString("en")}${override.expiresAt ? (expired ? `, expired ${formatDay(override.expiresAt)}` : ` until ${formatDay(override.expiresAt)}`) : ", no expiry"}${override.note ? ` · ${override.note}` : ""}`
                        : "–"}
                    </td>
                    <td className="actions">
                      {override && (
                        <form action={removeOverrideAction}>
                          {hidden}
                          <input type="hidden" name="id" value={override.id} />
                          <button className="small danger">Remove</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ActionForm action={setOverrideAction} okText="Override saved" style={{ marginTop: 16 }}>
          {hidden}
          <div className="row">
            <div className="field">
              <label htmlFor="key">Override</label>
              <select id="key" name="key" defaultValue="monthlyChecks">
                {LIMIT_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {LIMIT_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: "0 1 130px" }}>
              <label htmlFor="value">New limit</label>
              <input id="value" name="value" type="text" inputMode="numeric" placeholder="50000" required />
            </div>
            <div className="field" style={{ flex: "0 1 170px" }}>
              <label htmlFor="expiresAt">Until (optional)</label>
              <input id="expiresAt" name="expiresAt" type="date" />
            </div>
            <div className="field grow">
              <label htmlFor="note">Note (optional)</label>
              <input id="note" name="note" type="text" placeholder="Launch month" maxLength={200} />
            </div>
            <button>Save override</button>
          </div>
        </ActionForm>
        <div className="muted" style={{ marginTop: 8 }}>
          An override replaces the plan's number for this client only. Saving one for a limit that already has
          an override replaces it. When it expires the plan's number applies again.
        </div>
      </div>

      <div className="card">
        <h2>People</h2>
        {members.length === 0 && <p className="muted" style={{ marginTop: 0 }}>Nobody has joined yet.</p>}
        {members.map((member) => (
          <div className="approw" key={member.id}>
            <div style={{ flex: 1, overflowWrap: "anywhere" }}>{member.email}</div>
            <span className="muted" style={{ fontSize: 12 }}>
              Joined {formatDay(member.createdAt)} · Two-step sign-in {member.totpEnabledAt ? "on" : "off"}
            </span>
            <span className="badge">{ROLE_LABELS[asRole(member.role)]}</span>
          </div>
        ))}
        {invites.map((invite) => (
          <div className="approw" key={invite.id}>
            <div style={{ flex: 1, overflowWrap: "anywhere" }}>{invite.email}</div>
            <span className="muted" style={{ fontSize: 12 }}>
              Invited · {invite.expiresAt < now ? "link expired" : `link expires ${formatDay(invite.expiresAt)}`}
            </span>
            <span className="badge">{ROLE_LABELS[asRole(invite.role)]}</span>
          </div>
        ))}
        <ActionForm action={inviteOwnerAction} style={{ marginTop: 16 }}>
          {hidden}
          <div className="field">
            <label htmlFor="owner-email">New owner invite link</label>
            <div className="row" style={{ alignItems: "center" }}>
              <input id="owner-email" name="email" type="email" placeholder="owner@acme.com" defaultValue={members.length === 0 ? invites[0]?.email : ""} style={{ maxWidth: 300 }} required />
              <button>Create link</button>
            </div>
          </div>
        </ActionForm>
        <p className="muted" style={{ marginBottom: 0 }}>
          {apps.length} {apps.length === 1 ? "app" : "apps"}: {apps.map((a) => a.name).join(", ")}. You can't see a client's rules or logs from here.
        </p>
      </div>

      <div className="card">
        <h2>Private notes</h2>
        <ActionForm action={saveNotesAction} okText="Notes saved">
          {hidden}
          <div className="field">
            <label htmlFor="notes">Only platform staff see these</label>
            <textarea id="notes" name="notes" defaultValue={subscription?.notes ?? ""} maxLength={2000} rows={3} />
          </div>
          <div style={{ marginTop: 8 }}>
            <button>Save notes</button>
          </div>
        </ActionForm>
      </div>

      <div className="card">
        <h2>Back-office history</h2>
        {events.length === 0 ? (
          <div className="muted">Nothing recorded yet.</div>
        ) : (
          <div className="tablewrap">
            <table>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id}>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{timeFormat.format(event.createdAt)}</td>
                    <td>{event.action}</td>
                    <td className="muted">{isLimitKey(event.detail) ? LIMIT_LABELS[event.detail] : event.detail}</td>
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
