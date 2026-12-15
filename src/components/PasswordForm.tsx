"use client";

import { useActionState } from "react";
import type { PasswordState } from "@/app/team-actions";

interface Props {
  action: (prev: PasswordState, form: FormData) => Promise<PasswordState>;
  // The token from an invite or reset link. Absent when a signed-in person changes their own password.
  token?: string;
  submitLabel: string;
}

export function PasswordForm({ action, token, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="stack" style={token ? undefined : { maxWidth: 320 }}>
      {token ? (
        <input type="hidden" name="token" value={token} />
      ) : (
        <div className="field">
          <label htmlFor="current">Current password</label>
          <input id="current" name="current" type="password" autoComplete="current-password" required />
        </div>
      )}
      <div className="field">
        <label htmlFor="password">New password</label>
        <input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
        <div className="muted">At least 10 characters.</div>
      </div>
      <div className="field">
        <label htmlFor="confirm">Repeat new password</label>
        <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={10} required />
      </div>
      <div>
        <button className="primary" disabled={pending}>
          {submitLabel}
        </button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && <div className="success" role="status">Password changed</div>}
    </form>
  );
}
