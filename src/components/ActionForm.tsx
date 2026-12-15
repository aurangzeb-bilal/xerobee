"use client";

import { startTransition, useActionState } from "react";
import { LinkBox } from "./TeamCards";

export interface ActionState {
  error?: string;
  ok?: boolean;
  // A one-time link to pass on, when the action creates one.
  link?: string;
  email?: string;
}

interface Props {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  okText?: string;
  // When set, the browser asks this before submitting.
  confirm?: string;
  className?: string;
  style?: React.CSSProperties;
}

// A form around a server action that shows its error, success message, or link.
// Submitting by hand keeps what was typed in place afterwards.
export function ActionForm({ action, children, okText, confirm, className, style }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form
      className={className}
      style={style}
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        if (confirm && !window.confirm(confirm)) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      {children}
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && !state.link && okText && <div className="success" role="status">{okText}</div>}
      {state.link && (
        <LinkBox path={state.link}>
          Send this link to {state.email} so they can choose a password and sign in as the owner. It's shown
          once, works once, and expires in 7 days.
        </LinkBox>
      )}
    </form>
  );
}
