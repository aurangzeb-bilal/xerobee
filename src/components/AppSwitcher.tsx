"use client";

import { switchAppAction } from "@/app/app-actions";

interface Props {
  apps: { id: string; name: string }[];
  currentId: string;
}

// Picks which app the dashboard shows. Rules, logs, keys, and check settings all follow it.
export function AppSwitcher({ apps, currentId }: Props) {
  return (
    <form action={switchAppAction} className="appswitcher">
      <select
        // Re-created when the current app changes, so it never shows a stale choice.
        key={currentId}
        name="appId"
        defaultValue={currentId}
        aria-label="App"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        {apps.map((app) => (
          <option key={app.id} value={app.id}>
            {app.name}
          </option>
        ))}
      </select>
    </form>
  );
}
