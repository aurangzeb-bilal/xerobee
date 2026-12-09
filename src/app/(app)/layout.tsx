import { requireUser } from "@/lib/session";
import { logoutAction } from "@/app/actions";
import { NavLinks } from "@/components/NavLinks";
import { AppSwitcher } from "@/components/AppSwitcher";
import { currentApp } from "@/lib/app";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { org } = await requireUser();
  const { current, all } = await currentApp(org.id);
  return (
    <>
      <header className="topbar">
        <span className="brand">Xerobee</span>
        <NavLinks />
        <AppSwitcher apps={all.map((app) => ({ id: app.id, name: app.name }))} currentId={current.id} />
        <span className="orgname">{org.name}</span>
        <form action={logoutAction}>
          <button className="small">Sign out</button>
        </form>
      </header>
      <main>{children}</main>
    </>
  );
}
