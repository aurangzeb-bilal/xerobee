"use client";

import { startTransition, useActionState, useState } from "react";
import {
  beginTwoFactorSetupAction,
  confirmTwoFactorAction,
  disableTwoFactorAction,
} from "@/app/two-factor-actions";

interface Props {
  enabled: boolean;
  enabledOn: string | null;
  recoveryCodesLeft: number;
}

function CodeInput({ id }: { id: string }) {
  return (
    <input
      id={id}
      name="code"
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="123456"
      required
      style={{ maxWidth: 200 }}
    />
  );
}

export function TwoFactorCard({ enabled, enabledOn, recoveryCodesLeft }: Props) {
  const [setup, beginSetup, beginning] = useActionState(beginTwoFactorSetupAction, {});
  const [confirm, confirmSetup, confirming] = useActionState(confirmTwoFactorAction, {});
  const [disable, disableAction, disabling] = useActionState(disableTwoFactorAction, {});
  const [turningOff, setTurningOff] = useState(false);
  const [copied, setCopied] = useState(false);

  // Just switched on: show the recovery codes once.
  if (confirm.recoveryCodes) {
    const codes = confirm.recoveryCodes;
    return (
      <div aria-live="polite">
        <div className="success" style={{ marginTop: 0 }}>Two-step sign-in is on</div>
        <p>
          Save these recovery codes somewhere safe. Each one works once if you can't use your
          authenticator app. They won't be shown again.
        </p>
        <pre>
          <code>{codes.join("\n")}</code>
        </pre>
        <div style={{ marginTop: 10 }}>
          <button
            type="button"
            className="small"
            onClick={async () => {
              await navigator.clipboard.writeText(codes.join("\n"));
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy codes"}
          </button>
        </div>
      </div>
    );
  }

  if (enabled) {
    return (
      <div>
        <p style={{ marginTop: 0 }}>
          <span className="badge allow">On</span>{" "}
          <span className="muted">
            {enabledOn ? `since ${enabledOn}. ` : ""}
            {recoveryCodesLeft} recovery {recoveryCodesLeft === 1 ? "code" : "codes"} left.
          </span>
        </p>
        {!turningOff ? (
          <button className="danger" onClick={() => setTurningOff(true)}>
            Turn off
          </button>
        ) : (
          <form action={disableAction}>
            <div className="field">
              <label htmlFor="disable-code">Enter a code from your app, or a recovery code, to turn it off</label>
              <div className="row" style={{ alignItems: "center" }}>
                <CodeInput id="disable-code" />
                <button className="danger" disabled={disabling}>
                  Turn off two-step sign-in
                </button>
                <button type="button" onClick={() => setTurningOff(false)}>
                  Cancel
                </button>
              </div>
            </div>
            {disable.error && <div className="error" role="alert">{disable.error}</div>}
          </form>
        )}
      </div>
    );
  }

  if (setup.secret) {
    return (
      <div>
        <p style={{ marginTop: 0 }}>
          Scan this with Google Authenticator, 1Password, Authy, or any authenticator app, then enter
          the six-digit code it shows.
        </p>
        {/* A data URL generated on the server from the authenticator link. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={setup.qrDataUrl}
          width={220}
          height={220}
          alt="QR code for your authenticator app"
          style={{ background: "#fff", borderRadius: 8, padding: 8 }}
        />
        <p className="muted">
          Can't scan? Enter this key by hand: <code>{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            startTransition(() => confirmSetup(data));
          }}
        >
          <div className="field">
            <label htmlFor="confirm-code">Code from the app</label>
            <div className="row" style={{ alignItems: "center" }}>
              <CodeInput id="confirm-code" />
              <button className="primary" disabled={confirming}>
                Turn on
              </button>
            </div>
          </div>
          {confirm.error && <div className="error" role="alert">{confirm.error}</div>}
        </form>
      </div>
    );
  }

  return (
    <form action={beginSetup}>
      <p className="muted" style={{ marginTop: 0 }}>
        Ask for a code from an authenticator app, as well as your password, each time you sign in.
      </p>
      <button className="primary" disabled={beginning}>
        Set up two-step sign-in
      </button>
      {setup.error && <div className="error" role="alert">{setup.error}</div>}
    </form>
  );
}
