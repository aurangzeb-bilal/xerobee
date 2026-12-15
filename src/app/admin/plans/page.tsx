import { count, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { archivePlanAction, savePlanAction } from "@/app/admin-actions";
import { ActionForm } from "@/components/ActionForm";
import { LIMIT_KEYS, LIMIT_LABELS } from "@/engine/subscription";
import type { Plan } from "@/db/schema";
import { requirePlatformAdmin } from "@/lib/session";

const FIELDS = [...LIMIT_KEYS.map((key) => ({ key, label: LIMIT_LABELS[key] })), { key: "trialDays" as const, label: "Trial days" }];

function PlanFields({ plan, prefix }: { plan?: Plan; prefix: string }) {
  return (
    <div className="facts">
      <div className="field">
        <label htmlFor={`${prefix}-name`}>Name</label>
        <input id={`${prefix}-name`} name="name" type="text" defaultValue={plan?.name} maxLength={40} required />
      </div>
      {FIELDS.map((field) => (
        <div className="field" key={field.key}>
          <label htmlFor={`${prefix}-${field.key}`}>{field.label}</label>
          <input id={`${prefix}-${field.key}`} name={field.key} type="text" inputMode="numeric" defaultValue={plan ? String(plan[field.key]) : ""} required />
        </div>
      ))}
    </div>
  );
}

export default async function PlansPage() {
  const { ready } = await requirePlatformAdmin();
  if (!ready) return null;
  const db = await getDb();
  const plans = await db.select().from(schema.plans).orderBy(schema.plans.archived, schema.plans.monthlyChecks);
  const used = await db.select({ planId: schema.subscriptions.planId, n: count() }).from(schema.subscriptions).groupBy(schema.subscriptions.planId);
  const open = plans.filter((p) => !p.archived).length;

  return (
    <>
      <div className="pagehead">
        <h1>Plans</h1>
        <div className="muted">
          A plan is a set of limits. Editing one changes it for every client on it straight away; to change one
          client only, use an override on their page.
        </div>
      </div>

      {plans.map((plan) => {
        const clients = used.find((u) => u.planId === plan.id)?.n ?? 0;
        return (
          <div className="card" key={plan.id}>
            <h2>
              {plan.name} {plan.archived && <span className="badge">Archived</span>}{" "}
              <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>
                {clients} {clients === 1 ? "client" : "clients"}
              </span>
            </h2>
            <ActionForm action={savePlanAction} okText="Plan saved">
              <input type="hidden" name="id" value={plan.id} />
              <PlanFields plan={plan} prefix={plan.id} />
              <div style={{ marginTop: 12 }}>
                <button>Save {plan.name}</button>
              </div>
            </ActionForm>
            {(plan.archived || open > 1) && (
              <form action={archivePlanAction} style={{ marginTop: 8 }}>
                <input type="hidden" name="id" value={plan.id} />
                <input type="hidden" name="archived" value={String(!plan.archived)} />
                <button className="small">{plan.archived ? "Restore" : "Archive"}</button>
                <span className="muted" style={{ marginLeft: 8, fontSize: 12 }}>
                  {plan.archived ? "Makes it available for new clients again." : "Hides it from new clients. Clients already on it keep it."}
                </span>
              </form>
            )}
          </div>
        );
      })}

      <div className="card">
        <h2>New plan</h2>
        <ActionForm action={savePlanAction} okText="Plan created">
          <PlanFields prefix="new" />
          <div style={{ marginTop: 12 }}>
            <button className="primary">Create plan</button>
          </div>
        </ActionForm>
      </div>
    </>
  );
}
