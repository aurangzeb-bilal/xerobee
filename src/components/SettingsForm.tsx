"use client";

import { startTransition, useActionState } from "react";
import { saveChecksAction } from "@/app/actions";
import type { CheckMode } from "@/engine/types";

interface Props {
  disposable: CheckMode;
  mx: CheckMode;
  // True for roles that may see the settings but not change them.
  readOnly?: boolean;
}

function ModeSelect({ id, value, disabled }: { id: string; value: CheckMode; disabled?: boolean }) {
  return (
    <select id={id} name={id} defaultValue={value} disabled={disabled} style={{ maxWidth: 360 }}>
      <option value="block">Block</option>
      <option value="preview">Preview: log what would be blocked, but allow</option>
      <option value="off">Off</option>
    </select>
  );
}

export function SettingsForm({ disposable, mx, readOnly }: Props) {
  const [state, formAction, pending] = useActionState(saveChecksAction, {});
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
      <div className="field">
        <label htmlFor="disposable">Disposable email domains</label>
        <ModeSelect id="disposable" value={disposable} disabled={readOnly} />
        <div className="muted">Uses a built-in list of throwaway mail providers. An allow rule, or a block rule in preview, overrides it.</div>
      </div>
      <div className="field">
        <label htmlFor="mx">Email domains that can't receive mail</label>
        <ModeSelect id="mx" value={mx} disabled={readOnly} />
        <div className="muted">Looks up the domain's mail servers. A DNS failure never blocks a signup.</div>
      </div>
      {readOnly ? (
        <div className="muted">Editors, admins, and owners can change these.</div>
      ) : (
        <div>
          <button className="primary" disabled={pending}>
            Save settings
          </button>
        </div>
      )}
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && <div className="success" role="status">Settings saved</div>}
    </form>
  );
}
