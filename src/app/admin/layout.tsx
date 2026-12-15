import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/session";
import { AdminNav } from "@/components/AdminNav";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, ready } = await requirePlatformAdmin();
  return (
    <>
      <header className="topbar adminbar">
        <span className="brand">Xerobee back office</span>
        <AdminNav />
        <span className="orgname">{user.email}</span>
        <Link href="/rules" className="navlink">
          Back to dashboard
        </Link>
      </header>
      <main>
        {ready ? (
          children
        ) : (
          <div className="card">
            <h1>Turn on two-step sign-in first</h1>
            <p className="muted">
              The back office controls every client's access, so it only opens for accounts with two-step sign-in
              on. Set it up under <Link href="/settings" className="link">Settings</Link>, then come back.
            </p>
          </div>
        )}
      </main>
    </>
  );
}
