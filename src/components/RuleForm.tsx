"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { createRuleAction } from "@/app/actions";
import { LINE_TYPES } from "@/engine/types";
import { lineTypeLabel } from "@/lib/labels";
import { CountryPicker } from "./CountryPicker";
import type { Country } from "@/lib/countries";

const MATCH_OPTIONS = {
  email: [
    { value: "domain", label: "Domain", placeholder: "mail.ru" },
    { value: "exact", label: "Exact address", placeholder: "someone@example.com" },
    { value: "pattern", label: "Pattern", placeholder: "*+*@gmail.com" },
  ],
  phone: [
    { value: "prefix", label: "Prefix", placeholder: "+445428" },
    { value: "exact", label: "Exact number", placeholder: "+447400123456" },
    { value: "country", label: "Country", placeholder: "GB" },
    { value: "line_type", label: "Line type", placeholder: "" },
  ],
  ip: [
    { value: "exact", label: "Exact address", placeholder: "203.0.113.7" },
    { value: "range", label: "Range", placeholder: "203.0.113.0/24" },
  ],
} as const;

export function RuleForm({ countries }: { countries: Country[] }) {
  const [state, formAction, pending] = useActionState(createRuleAction, {});
  const [channel, setChannel] = useState<"email" | "phone" | "ip">("email");
  const [matchType, setMatchType] = useState<string>("domain");
  const valueRef = useRef<HTMLInputElement>(null);
  // Bumped after each save so the country picker starts empty again.
  const [saves, setSaves] = useState(0);

  const options = MATCH_OPTIONS[channel];
  const current = options.find((o) => o.value === matchType) ?? options[0];

  // After a successful save, clear only the value so several similar rules can be added quickly.
  useEffect(() => {
    if (!state.ok) return;
    setSaves((n) => n + 1);
    if (valueRef.current) {
      valueRef.current.value = "";
      valueRef.current.focus();
    }
  }, [state]);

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
        <div className="field">
          <label htmlFor="channel">Applies to</label>
          <select
            id="channel"
            name="channel"
            value={channel}
            onChange={(e) => {
              const next = e.target.value as "email" | "phone" | "ip";
              setChannel(next);
              setMatchType(MATCH_OPTIONS[next][0].value);
            }}
          >
            <option value="email">Email</option>
            <option value="phone">Phone</option>
            <option value="ip">IP address</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="matchType">Match</label>
          <select id="matchType" name="matchType" value={current.value} onChange={(e) => setMatchType(e.target.value)}>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field grow">
          <label htmlFor="value">{channel === "phone" && current.value === "country" ? "Countries" : "Value"}</label>
          {channel === "phone" && current.value === "country" ? (
            <CountryPicker key={saves} countries={countries} name="value" inputId="value" />
          ) : current.value === "line_type" ? (
            <select id="value" name="value" defaultValue="voip">
              {LINE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {lineTypeLabel(t)}
                </option>
              ))}
            </select>
          ) : (
            <input id="value" name="value" type="text" ref={valueRef} placeholder={current.placeholder} required />
          )}
        </div>
        <div className="field">
          <label htmlFor="action">Action</label>
          <select id="action" name="action" defaultValue="block">
            <option value="block">Block</option>
            <option value="preview">Block (preview)</option>
            <option value="allow">Allow</option>
          </select>
        </div>
        <button className="primary" disabled={pending}>
          Add rule
        </button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.notice && <div className="notice" role="status">{state.notice}</div>}
      {state.ok && state.added && <div className="success" role="status">{state.added}</div>}
    </form>
  );
}
