import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, pendingTwoFactorUserId } from "@/lib/session";
import { TwoFactorForm } from "@/components/TwoFactorForm";

export const dynamic = "force-dynamic";

export default async function VerifyPage() {
  if (await currentUser()) redirect("/rules");
  if (!(await pendingTwoFactorUserId())) redirect("/login");
  return (
    <div className="authwrap">
      <div className="card">
        <h1>Enter your code</h1>
        <p className="muted">
          Open your authenticator app and enter the six-digit code for Xerobee. You can use a recovery
          code instead.
        </p>
        <TwoFactorForm />
        <p className="muted" style={{ marginBottom: 0 }}>
          <Link href="/login" style={{ textDecoration: "underline" }}>
            Start over
          </Link>
        </p>
      </div>
    </div>
  );
}
