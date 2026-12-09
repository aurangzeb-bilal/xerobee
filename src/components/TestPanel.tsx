"use client";

import { startTransition, useActionState } from "react";
import { testCheckAction } from "@/app/actions";
import { REASON_LABELS, lineTypeLabel } from "@/lib/labels";

function Line({ label, decision, reason, detail }: { label: string; decision: string; reason: string; detail?: string }) {
  return (
    <div className="resultline">
      <span className={"badge " + decision}>
        {label} {decision === "allow" ? "allowed" : "blocked"}
      </span>
      <span>{REASON_LABELS[reason] ?? reason}</span>
      {detail && <span className="muted">{detail}</span>}
    </div>
  );
}

export function TestPanel() {
  const [state, formAction, pending] = useActionState(testCheckAction, {});
  const { email, phone } = state.result ?? {};
  return (
    // Submitting by hand keeps the typed values in place after each check.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <div className="row">
        <div className="field grow">
          <label htmlFor="test-email">Email</label>
          <input id="test-email" name="email" type="text" placeholder="ivan@mail.ru" autoComplete="off" />
        </div>
        <div className="field grow">
          <label htmlFor="test-phone">Phone</label>
          <input id="test-phone" name="phone" type="text" placeholder="+447400123456" autoComplete="off" />
        </div>
        <button disabled={pending}>Check</button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.result && (
        <div className="result" aria-live="polite">
          {email && <Line label="Email" decision={email.decision} reason={email.reason} detail={email.domain ?? undefined} />}
          {phone && (
            <Line
              label="Phone"
              decision={phone.decision}
              reason={phone.reason}
              detail={[phone.country, phone.line_type && lineTypeLabel(phone.line_type)].filter(Boolean).join(" · ")}
            />
          )}
        </div>
      )}
    </form>
  );
}
