import { redirect } from "next/navigation";
import { hasAnyUser } from "@/lib/session";
import { setupAction } from "@/app/actions";
import { AuthForm } from "@/components/AuthForm";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if (await hasAnyUser()) redirect("/login");
  return (
    <div className="authwrap">
      <div className="card">
        <h1>Set up Xerobee</h1>
        <p className="muted">Create the owner account for your organisation. You can invite the rest of the team afterwards.</p>
        <AuthForm mode="setup" action={setupAction} />
      </div>
    </div>
  );
}
