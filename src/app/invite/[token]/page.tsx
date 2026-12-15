import Link from "next/link";
import { acceptInviteAction } from "@/app/team-actions";
import { PasswordForm } from "@/components/PasswordForm";
import { ROLE_LABELS, ROLE_SUMMARIES, asRole } from "@/lib/roles";
import { findInvite } from "@/lib/team";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findInvite(token);
  return (
    <div className="authwrap">
      <div className="card">
        {found ? (
          <>
            <h1>Join {found.org.name} on Xerobee</h1>
            <p className="muted">
              You're joining as {found.invite.email} with the {ROLE_LABELS[asRole(found.invite.role)]} role:{" "}
              {ROLE_SUMMARIES[asRole(found.invite.role)].replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase())}.
              Choose a password to finish.
            </p>
            <PasswordForm action={acceptInviteAction} token={token} submitLabel="Create account" />
          </>
        ) : (
          <>
            <h1>This invite doesn't work</h1>
            <p className="muted">
              It has expired, was cancelled, or was already used. Ask the person who invited you for a
              new link, or <Link href="/login" className="link">sign in</Link> if you already have an account.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
