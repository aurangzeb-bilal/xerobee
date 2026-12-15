import Link from "next/link";
import { resetPasswordAction } from "@/app/team-actions";
import { PasswordForm } from "@/components/PasswordForm";
import { findResetUser } from "@/lib/team";

export const dynamic = "force-dynamic";

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await findResetUser(token);
  return (
    <div className="authwrap">
      <div className="card">
        {user ? (
          <>
            <h1>Choose a new password</h1>
            <p className="muted">For {user.email}. You'll sign in with it afterwards.</p>
            <PasswordForm action={resetPasswordAction} token={token} submitLabel="Save password" />
          </>
        ) : (
          <>
            <h1>This link doesn't work</h1>
            <p className="muted">
              It has expired or was already used. Ask an owner or admin for a new one, or{" "}
              <Link href="/login" className="link">sign in</Link>.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
