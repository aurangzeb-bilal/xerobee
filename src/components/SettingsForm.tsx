"use client";

import { useActionState } from "react";
import { saveSettingsAction } from "@/app/actions";

interface Props {
  name: string;
  blockDisposable: boolean;
  checkMx: boolean;
}

export function SettingsForm({ name, blockDisposable, checkMx }: Props) {
  const [state, formAction, pending] = useActionState(saveSettingsAction, {});
  return (
    <form action={formAction}>
      <div className="field" style={{ maxWidth: 360, marginBottom: 12 }}>
        <label htmlFor="org-name">Organisation name</label>
        <input id="org-name" name="name" type="text" defaultValue={name} required />
      </div>
      <div className="check">
        <input id="blockDisposable" name="blockDisposable" type="checkbox" defaultChecked={blockDisposable} />
        <div>
          <label htmlFor="blockDisposable">Block disposable email domains</label>
          <div className="muted">Uses a built-in list of throwaway mail providers. An allow rule overrides it.</div>
        </div>
      </div>
      <div className="check">
        <input id="checkMx" name="checkMx" type="checkbox" defaultChecked={checkMx} />
        <div>
          <label htmlFor="checkMx">Block email domains that can't receive mail</label>
          <div className="muted">Looks up the domain's mail servers. A DNS failure never blocks a signup.</div>
        </div>
      </div>
      <button className="primary" disabled={pending} style={{ marginTop: 12 }}>
        Save settings
      </button>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && <div className="success" role="status">Settings saved</div>}
    </form>
  );
}
