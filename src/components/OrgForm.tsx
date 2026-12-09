"use client";

import { startTransition, useActionState } from "react";
import { saveOrgAction } from "@/app/actions";

export function OrgForm({ name }: { name: string }) {
  const [state, formAction, pending] = useActionState(saveOrgAction, {});
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <div className="field">
        <label htmlFor="org-name">Organisation name</label>
        <div className="row" style={{ alignItems: "center" }}>
          <input id="org-name" name="name" type="text" defaultValue={name} required style={{ maxWidth: 260 }} />
          <button disabled={pending}>Save</button>
        </div>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && <div className="success" role="status">Name saved</div>}
    </form>
  );
}
