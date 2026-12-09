import { requireUser } from "@/lib/session";
import { logoutAction } from "@/app/actions";
import { NavLinks } from "@/components/NavLinks";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { org } = await requireUser();
  return (
    <>
      <header className="topbar">
        <span className="brand">Xerobee</span>
        <NavLinks />
        <span className="orgname">{org.name}</span>
        <form action={logoutAction}>
          <button className="small">Sign out</button>
        </form>
      </header>
      <main>{children}</main>
    </>
  );
}
