"use client";

import { startTransition, useActionState, useState } from "react";
import { createLimitAction } from "@/app/limit-actions";
import { LIMIT_WINDOWS, windowLabel } from "@/engine/velocity";

const SCOPES = [
  { value: "phone_prefix", label: "Phone numbers with a prefix", field: "Prefix", placeholder: "+923", required: true },
  { value: "phone_country", label: "Phone numbers in a country", field: "Country (blank for each country)", placeholder: "PK", required: false },
  { value: "phone_number", label: "The same phone number", field: null, placeholder: "", required: false },
  { value: "email_domain", label: "Email addresses on a domain", field: "Domain (blank for each domain)", placeholder: "mail.ru", required: false },
  { value: "email_address", label: "The same email address", field: null, placeholder: "", required: false },
  { value: "ip_address", label: "The same IP address", field: null, placeholder: "", required: false },
] as const;

export function LimitForm() {
  const [state, formAction, pending] = useActionState(createLimitAction, {});
  const [scope, setScope] = useState<string>("phone_prefix");
  const current = SCOPES.find((s) => s.value === scope) ?? SCOPES[0];

  return (
    // Submitting by hand keeps React from resetting the selects after each save.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <div className="row">
        <div className="field grow">
          <label htmlFor="limit-scope">Count</label>
          <select id="limit-scope" name="scope" value={scope} onChange={(e) => setScope(e.target.value)}>
            {SCOPES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        {current.field && (
          <div className="field grow">
            <label htmlFor="limit-value">{current.field}</label>
            <input
              id="limit-value"
              name="value"
              type="text"
              // Re-created when the kind changes so a prefix isn't left behind as a country.
              key={current.value}
              placeholder={current.placeholder}
              required={current.required}
            />
          </div>
        )}
        <div className="field" style={{ flex: "0 1 110px" }}>
          <label htmlFor="limit-max">Allow up to</label>
          <input id="limit-max" name="maxCount" type="text" inputMode="numeric" placeholder="20" required />
        </div>
        <div className="field" style={{ flex: "0 1 140px" }}>
          <label htmlFor="limit-window">In any</label>
          <select id="limit-window" name="window" defaultValue="600">
            {LIMIT_WINDOWS.map((seconds) => (
              <option key={seconds} value={seconds}>
                {windowLabel(seconds)}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ flex: "0 1 150px" }}>
          <label htmlFor="limit-action">Then</label>
          <select id="limit-action" name="action" defaultValue="preview">
            <option value="preview">Block (preview)</option>
            <option value="block">Block</option>
          </select>
        </div>
        <button className="primary" disabled={pending}>
          Add limit
        </button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && <div className="success" role="status">Limit added</div>}
    </form>
  );
}
