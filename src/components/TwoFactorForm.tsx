"use client";

import { useActionState } from "react";
import { verifyTwoFactorAction } from "@/app/two-factor-actions";

export function TwoFactorForm() {
  const [state, formAction, pending] = useActionState(verifyTwoFactorAction, {});
  return (
    <form action={formAction} className="stack">
      <div className="field">
        <label htmlFor="code">Code</label>
        <input
          id="code"
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          autoFocus
          required
        />
      </div>
      <button className="primary" disabled={pending}>
        Verify
      </button>
      {state.error && <div className="error" role="alert">{state.error}</div>}
    </form>
  );
}
