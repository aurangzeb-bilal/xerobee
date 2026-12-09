"use client";

import { startTransition, useActionState } from "react";
import { lookupDomainAction } from "@/app/actions";

export function DomainLookup() {
  const [state, formAction, pending] = useActionState(lookupDomainAction, {});
  const listed = state.match != null;
  return (
    // Submitting by hand keeps the typed value in place after each lookup.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <div className="row" style={{ maxWidth: 480 }}>
        <div className="field grow">
          <label htmlFor="lookup-domain">Domain or email address</label>
          <input id="lookup-domain" name="domain" type="text" placeholder="yopmail.com" autoComplete="off" required />
        </div>
        <button disabled={pending}>Look up</button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.domain && (
        <div className="result" aria-live="polite">
          <div className="resultline">
            <span className={"badge " + (listed ? "block" : "allow")}>{listed ? "On the list" : "Not on the list"}</span>
            <code>{state.domain}</code>
            <span className="muted">
              {!listed
                ? "The disposable check doesn't affect this domain."
                : state.match === state.domain
                  ? "Covered unless an allow rule or a rule in preview matches."
                  : `Covered by the entry for ${state.match}, unless an allow rule or a rule in preview matches.`}
            </span>
          </div>
        </div>
      )}
    </form>
  );
}
