"use client";

import { startTransition, useActionState } from "react";
import { testCheckAction } from "@/app/actions";
import { REASON_LABELS, lineTypeLabel, wouldBlockLabel } from "@/lib/labels";

interface LineProps {
  label: string;
  decision: string;
  reason: string;
  wouldBlock: { reason: string } | null;
  detail?: string;
}

function Line({ label, decision, reason, wouldBlock, detail }: LineProps) {
  return (
    <div className="resultline">
      <span className={"badge " + (wouldBlock ? "preview" : decision)}>
        {label} {wouldBlock ? "would be blocked" : decision === "allow" ? "allowed" : "blocked"}
      </span>
      <span>{wouldBlock ? wouldBlockLabel(wouldBlock.reason) : (REASON_LABELS[reason] ?? reason)}</span>
      {wouldBlock && <span className="muted">Allowed for now (preview)</span>}
      {detail && <span className="muted">{detail}</span>}
    </div>
  );
}

export function TestPanel() {
  const [state, formAction, pending] = useActionState(testCheckAction, {});
  const { email, phone, ip } = state.result ?? {};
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
        <div className="field">
          <label htmlFor="test-ip">IP address (optional)</label>
          <input id="test-ip" name="ip" type="text" placeholder="203.0.113.7" autoComplete="off" />
        </div>
        <button disabled={pending}>Check</button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.result && (
        <div className="result" aria-live="polite">
          {email && (
            <Line
              label="Email"
              decision={email.decision}
              reason={email.reason}
              wouldBlock={email.would_block}
              detail={email.domain ?? undefined}
            />
          )}
          {state.listOverridden && (
            <div className="notice" style={{ marginTop: 0 }}>
              {state.listOverridden} is on the built-in disposable list. One of your rules takes priority, so
              this address is allowed.
            </div>
          )}
          {phone && (
            <Line
              label="Phone"
              decision={phone.decision}
              reason={phone.reason}
              wouldBlock={phone.would_block}
              detail={[phone.country, phone.line_type && lineTypeLabel(phone.line_type)].filter(Boolean).join(" · ")}
            />
          )}
          {ip && (
            <Line
              label="IP"
              decision={ip.decision}
              reason={ip.reason}
              wouldBlock={ip.would_block}
              detail={ip.normalized ?? undefined}
            />
          )}
        </div>
      )}
    </form>
  );
}
