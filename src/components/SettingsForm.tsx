"use client";

import { startTransition, useActionState } from "react";
import { saveSettingsAction } from "@/app/actions";
import type { CheckMode } from "@/engine/types";

interface Props {
  name: string;
  disposable: CheckMode;
  mx: CheckMode;
}

function ModeSelect({ id, value }: { id: string; value: CheckMode }) {
  return (
    <select id={id} name={id} defaultValue={value} style={{ maxWidth: 360 }}>
      <option value="block">Block</option>
      <option value="preview">Preview: log what would be blocked, but allow</option>
      <option value="off">Off</option>
    </select>
  );
}

export function SettingsForm({ name, disposable, mx }: Props) {
  const [state, formAction, pending] = useActionState(saveSettingsAction, {});
  return (
    // Submitting by hand keeps React from resetting the selects to their old values after a save.
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <div className="field" style={{ maxWidth: 360 }}>
        <label htmlFor="org-name">Organisation name</label>
        <input id="org-name" name="name" type="text" defaultValue={name} required />
      </div>
      <div className="field">
        <label htmlFor="disposable">Disposable email domains</label>
        <ModeSelect id="disposable" value={disposable} />
        <div className="muted">Uses a built-in list of throwaway mail providers. An allow rule, or a block rule in preview, overrides it.</div>
      </div>
      <div className="field">
        <label htmlFor="mx">Email domains that can't receive mail</label>
        <ModeSelect id="mx" value={mx} />
        <div className="muted">Looks up the domain's mail servers. A DNS failure never blocks a signup.</div>
      </div>
      <div>
        <button className="primary" disabled={pending}>
          Save settings
        </button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && <div className="success" role="status">Settings saved</div>}
    </form>
  );
}
