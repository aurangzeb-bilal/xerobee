"use client";

import { startTransition, useActionState } from "react";
import { createAppAction, deleteAppAction, renameAppAction } from "@/app/app-actions";

export interface AppSummary {
  id: string;
  name: string;
  current: boolean;
  rules: number;
  activeKeys: number;
}

function AppRow({ app, onlyOne }: { app: AppSummary; onlyOne: boolean }) {
  const [rename, renameAction, renaming] = useActionState(renameAppAction, {});
  const [remove, removeAction, removing] = useActionState(deleteAppAction, {});
  return (
    <div className="approw">
      <form
        className="row"
        style={{ alignItems: "center" }}
        // Submitting by hand keeps the typed name in place if the rename is refused.
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => renameAction(data));
        }}
      >
        <input type="hidden" name="appId" value={app.id} />
        <input
          name="name"
          type="text"
          defaultValue={app.name}
          aria-label={`Name of ${app.name}`}
          maxLength={40}
          required
          style={{ maxWidth: 260 }}
        />
        <button disabled={renaming}>Rename</button>
        <span className="muted" style={{ flex: 1 }}>
          {app.rules} {app.rules === 1 ? "rule" : "rules"}, {app.activeKeys} active{" "}
          {app.activeKeys === 1 ? "key" : "keys"}
          {app.current ? " · showing now" : ""}
        </span>
      </form>
      {!onlyOne && (
        <form
          action={removeAction}
          onSubmit={(e) => {
            if (!window.confirm(`Delete ${app.name} with its rules and logs? This can't be undone.`)) e.preventDefault();
          }}
        >
          <input type="hidden" name="appId" value={app.id} />
          <button className="danger" disabled={removing}>
            Delete
          </button>
        </form>
      )}
      {(rename.error || remove.error) && (
        <div className="error" role="alert" style={{ flexBasis: "100%", marginTop: 0 }}>
          {rename.error ?? remove.error}
        </div>
      )}
    </div>
  );
}

export function AppsCard({ apps }: { apps: AppSummary[] }) {
  const [create, createAction, creating] = useActionState(createAppAction, {});
  return (
    <div>
      <p className="muted" style={{ marginTop: 0 }}>
        Each app has its own rules, built-in check settings, API keys, and logs. Use the app menu in
        the top bar to choose which one the dashboard shows.
      </p>
      {apps.map((app) => (
        <AppRow key={app.id} app={app} onlyOne={apps.length === 1} />
      ))}
      <form action={createAction} style={{ marginTop: 16 }}>
        <div className="field">
          <label htmlFor="new-app">New app</label>
          <div className="row" style={{ alignItems: "center" }}>
            <input id="new-app" name="name" type="text" placeholder="Mobile app (development)" maxLength={40} required style={{ maxWidth: 260 }} />
            <button className="primary" disabled={creating}>
              Add app
            </button>
          </div>
        </div>
        {create.error && <div className="error" role="alert">{create.error}</div>}
      </form>
    </div>
  );
}
