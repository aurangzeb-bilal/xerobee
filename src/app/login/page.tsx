import { redirect } from "next/navigation";
import { currentUser, hasAnyUser } from "@/lib/session";
import { loginAction } from "@/app/actions";
import { AuthForm } from "@/components/AuthForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  const { reset } = await searchParams;
  if (await currentUser()) redirect("/rules");
  if (!(await hasAnyUser())) redirect("/setup");
  return (
    <div className="authwrap">
      <div className="card">
        <h1>Sign in to Xerobee</h1>
        <p className="muted">Manage the rules your signup flows check against.</p>
        {reset && <div className="success" role="status" style={{ margin: "0 0 12px" }}>Password changed. Sign in with the new one.</div>}
        <AuthForm mode="login" action={loginAction} />
      </div>
    </div>
  );
}
