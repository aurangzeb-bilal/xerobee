import { requireUser } from "@/lib/session";
import { logoutAction } from "@/app/actions";
import { NavLinks } from "@/components/NavLinks";
import { AppSwitcher } from "@/components/AppSwitcher";
import { currentApp } from "@/lib/app";
import Link from "next/link";
import { ROLE_LABELS, asRole } from "@/lib/roles";
import { entitlement, quotaFor } from "@/lib/subscription";
import { causeText, type QuotaState, type SubscriptionState } from "@/engine/subscription";

const days = (n: number | null) => (n === 1 ? "1 day" : `${n} days`);

// The one thing about the subscription a person most needs to know right now, if anything.
function notice(state: SubscriptionState, quota: QuotaState): { text: string; stop: boolean } | null {
  if (state.phase === "inactive") {
    return {
      stop: true,
      text: `Checks are not being made and the dashboard is read-only, because ${causeText(state.cause)}. Flows that call Xerobee are letting signups through unchecked. Contact us to reactivate.`,
    };
  }
  if (quota.level === "blocked") {
    return {
      stop: true,
      text: `This month's allowance of ${quota.allowed.toLocaleString("en")} checks and the margin above it are used up, so checks are not being made. Flows that call Xerobee are letting signups through unchecked. Contact us to raise it.`,
    };
  }
  if (state.phase === "grace") {
    return {
      stop: false,
      text: `Checks stop in ${days(state.daysLeft)}, because ${causeText(state.cause)}. Contact us to keep them running.`,
    };
  }
  if (quota.level === "over") {
    return {
      stop: false,
      text: `This month's allowance of ${quota.allowed.toLocaleString("en")} checks is used up. Checks keep running until ${quota.hardLimit.toLocaleString("en")}, then stop.`,
    };
  }
  if (state.phase === "trial" && (state.daysLeft ?? 99) <= 7) {
    return { stop: false, text: `Your trial ends in ${days(state.daysLeft)}.` };
  }
  if (quota.level === "warning") {
    return { stop: false, text: `${quota.percent}% of this month's ${quota.allowed.toLocaleString("en")} checks are used.` };
  }
  return null;
}

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { org, user } = await requireUser();
  const { current, all } = await currentApp(org.id);
  const plan = await entitlement(org.id);
  const banner = notice(plan.state, await quotaFor(org.id, plan.limits));
  return (
    <>
      <header className="topbar">
        <span className="brand">Xerobee</span>
        <NavLinks />
        <AppSwitcher apps={all.map((app) => ({ id: app.id, name: app.name }))} currentId={current.id} />
        <span className="orgname">
          {org.name} · {ROLE_LABELS[asRole(user.role)]}
        </span>
        {user.platformAdmin && (
          <Link href="/admin" className="navlink">
            Back office
          </Link>
        )}
        <form action={logoutAction}>
          <button className="small">Sign out</button>
        </form>
      </header>
      {banner && (
        <div className={"banner" + (banner.stop ? " stop" : "")} role="status">
          {banner.text}{" "}
          <Link href="/settings" className="link">
            See your plan
          </Link>
        </div>
      )}
      <main>{children}</main>
    </>
  );
}
