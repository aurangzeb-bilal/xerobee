"use client";

import { useActionState, useState } from "react";
import { createKeyAction } from "@/app/actions";

export function KeyForm({ appId }: { appId: string }) {
  const [state, formAction, pending] = useActionState(createKeyAction, {});
  const [copied, setCopied] = useState(false);

  return (
    <form action={formAction} onSubmit={() => setCopied(false)}>
      <input type="hidden" name="appId" value={appId} />
      <div className="row">
        <div className="field grow">
          <label htmlFor="key-name">Name</label>
          <input id="key-name" name="name" type="text" placeholder="Registration flow" required />
        </div>
        <div className="field">
          <label htmlFor="key-env">Mode</label>
          <select id="key-env" name="env" defaultValue="live">
            <option value="live">Live</option>
            <option value="test">Test</option>
          </select>
        </div>
        <button className="primary" disabled={pending}>
          Create key
        </button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.secret && (
        <div className="keybox" aria-live="polite">
          <div style={{ marginBottom: 8 }}>
            Copy the secret now. It's shown once and can't be recovered.
          </div>
          <div className="muted">Key ID</div>
          <code>{state.keyId}</code>
          <div className="muted" style={{ marginTop: 8 }}>Secret</div>
          <code>{state.secret}</code>
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="small"
              onClick={async () => {
                await navigator.clipboard.writeText(state.secret!);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy secret"}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
