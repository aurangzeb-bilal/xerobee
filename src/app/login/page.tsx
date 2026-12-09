import { redirect } from "next/navigation";
import { currentUser, hasAnyUser } from "@/lib/session";
import { loginAction } from "@/app/actions";
import { AuthForm } from "@/components/AuthForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/rules");
  if (!(await hasAnyUser())) redirect("/setup");
  return (
    <div className="authwrap">
      <div className="card">
        <h1>Sign in to Xerobee</h1>
        <p className="muted">Manage the rules your signup flows check against.</p>
        <AuthForm mode="login" action={loginAction} />
      </div>
    </div>
  );
}
