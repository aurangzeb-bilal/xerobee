"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import {
  changeRoleAction,
  createResetLinkAction,
  inviteAction,
  removeMemberAction,
  resetMemberTwoFactorAction,
} from "@/app/team-actions";
import { ROLE_LABELS, type Role } from "@/lib/roles";

// A one-time link, shown once. The address is completed in the browser so it
// matches wherever the dashboard is being served from.
export function LinkBox({ path, children }: { path: string; children: React.ReactNode }) {
  const [url, setUrl] = useState(path);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setUrl(window.location.origin + path);
    setCopied(false);
  }, [path]);
  return (
    <div className="keybox" aria-live="polite" style={{ flexBasis: "100%" }}>
      <div style={{ marginBottom: 8 }}>{children}</div>
      <code>{url}</code>
      <div style={{ marginTop: 10 }}>
        <button
          type="button"
          className="small"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}

function RoleSelect({ id, roles, value }: { id: string; roles: Role[]; value: Role }) {
  return (
    <select id={id} name="role" defaultValue={value} style={{ maxWidth: 140 }}>
      {roles.map((role) => (
        <option key={role} value={role}>
          {ROLE_LABELS[role]}
        </option>
      ))}
    </select>
  );
}

export function InviteForm({ roles }: { roles: Role[] }) {
  const [state, formAction, pending] = useActionState(inviteAction, {});
  return (
    <form
      // Submitting by hand keeps the typed email in place if the invite is refused.
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        startTransition(() => formAction(data));
      }}
    >
      <div className="row">
        <div className="field grow">
          <label htmlFor="invite-email">Email</label>
          <input id="invite-email" name="email" type="email" placeholder="colleague@company.com" required />
        </div>
        <div className="field" style={{ flex: "0 0 140px" }}>
          <label htmlFor="invite-role">Role</label>
          <RoleSelect id="invite-role" roles={roles} value={roles[roles.length - 1]} />
        </div>
        <button className="primary" disabled={pending}>
          Create invite
        </button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.link && (
        <LinkBox path={state.link}>
          Send this link to {state.email}. Xerobee doesn't send email, so it's up to you to pass it on.
          It's shown once, works once, and expires in 7 days.
        </LinkBox>
      )}
    </form>
  );
}

export interface MemberSummary {
  id: string;
  email: string;
  role: Role;
  twoFactor: boolean;
  joined: string;
  you: boolean;
  // Whether the signed-in person may change or remove this member.
  manageable: boolean;
}

export function MemberRow({ member, roles }: { member: MemberSummary; roles: Role[] }) {
  const [role, roleAction, savingRole] = useActionState(changeRoleAction, {});
  const [remove, removeAction, removing] = useActionState(removeMemberAction, {});
  const [twoFactor, twoFactorAction, resettingTwoFactor] = useActionState(resetMemberTwoFactorAction, {});
  const [reset, resetAction, creatingLink] = useActionState(createResetLinkAction, {});
  const error = role.error ?? remove.error ?? twoFactor.error ?? reset.error;

  return (
    <div className="approw">
      <div style={{ flex: "1 1 220px", minWidth: 0 }}>
        <div style={{ overflowWrap: "anywhere" }}>
          {member.email}
          {member.you ? " (you)" : ""}
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          Joined {member.joined} · Two-step sign-in {member.twoFactor ? "on" : "off"}
        </div>
      </div>
      {member.manageable ? (
        <>
          <form
            className="row"
            style={{ alignItems: "center" }}
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              startTransition(() => roleAction(data));
            }}
          >
            <input type="hidden" name="userId" value={member.id} />
            <label htmlFor={`role-${member.id}`} className="sr">
              Role for {member.email}
            </label>
            <RoleSelect id={`role-${member.id}`} roles={roles} value={member.role} />
            <button className="small" disabled={savingRole}>
              Save role
            </button>
          </form>
          <form action={resetAction}>
            <input type="hidden" name="userId" value={member.id} />
            <button className="small" disabled={creatingLink}>
              Reset password
            </button>
          </form>
          {member.twoFactor && (
            <form
              action={twoFactorAction}
              onSubmit={(e) => {
                if (!window.confirm(`Turn off two-step sign-in for ${member.email}? They can set it up again afterwards.`)) e.preventDefault();
              }}
            >
              <input type="hidden" name="userId" value={member.id} />
              <button className="small" disabled={resettingTwoFactor}>
                Turn off two-step
              </button>
            </form>
          )}
          <form
            action={removeAction}
            onSubmit={(e) => {
              if (!window.confirm(`Remove ${member.email} from the team? They'll be signed out and lose access.`)) e.preventDefault();
            }}
          >
            <input type="hidden" name="userId" value={member.id} />
            <button className="small danger" disabled={removing}>
              Remove
            </button>
          </form>
        </>
      ) : (
        <span className="badge">{ROLE_LABELS[member.role]}</span>
      )}
      {error && (
        <div className="error" role="alert" style={{ flexBasis: "100%", marginTop: 0 }}>
          {error}
        </div>
      )}
      {role.ok && !error && (
        <div className="success" role="status" style={{ flexBasis: "100%", marginTop: 0 }}>
          Role saved
        </div>
      )}
      {reset.link && (
        <LinkBox path={reset.link}>
          Send this link to {reset.email} so they can choose a new password. It's shown once, works
          once, and expires in 24 hours.
        </LinkBox>
      )}
    </div>
  );
}
