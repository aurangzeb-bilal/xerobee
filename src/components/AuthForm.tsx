"use client";

import { useActionState } from "react";
import type { FormState } from "@/app/actions";

interface Props {
  mode: "setup" | "login";
  action: (prev: FormState, form: FormData) => Promise<FormState>;
}

export function AuthForm({ mode, action }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="stack">
      {mode === "setup" && (
        <div className="field">
          <label htmlFor="org">Organisation</label>
          <input id="org" name="org" type="text" placeholder="Phi Wallet" required />
        </div>
      )}
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" placeholder="you@company.com" autoComplete="username" required />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={mode === "setup" ? "new-password" : "current-password"}
          minLength={mode === "setup" ? 10 : undefined}
          required
        />
      </div>
      <button className="primary" disabled={pending}>
        {mode === "setup" ? "Create account" : "Sign in"}
      </button>
      {state.error && <div className="error" role="alert">{state.error}</div>}
    </form>
  );
}
