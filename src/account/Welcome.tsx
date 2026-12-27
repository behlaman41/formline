import {
  Check,
  Download,
  Info,
  KeyRound,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import { downloadJson } from "../app/Backup";
import { go } from "../app/route";
import { exportData } from "../storage";
import "./account.css";
import { SignInButton } from "./AccountSection";
import type { SignUps } from "./api";
import { useAccounts, useFetched, useTask } from "./context";
import { Alone, Problem } from "./parts";
import { hasScreenLock, NO_SCREEN_LOCK } from "./passkeys";
import { moment } from "./words";

/*
 * What someone who is not signed in sees first, where an account is needed:
 * making one, and signing in to one they have. docs/ACCOUNTS.md says when
 * these stand in front of the app.
 */

interface Screen {
  /** Leaves for the training log, once the account's own log has arrived. */
  onDone: () => Promise<void>;
  /** Leaves without an account. Absent where one is needed. */
  onSkip?: () => void;
  /** Saves this device's log as a file. Absent if there is none. */
  onBackup?: () => void;
}

export function Welcome({ onDone, onSkip, onBackup }: Screen) {
  const { accounts, view } = useAccounts();
  const { signUp, answered, entering } = view;
  // Just signed out, and the server has not said yet whether it takes people.
  const unknown = signUp === null && answered && !entering;
  const shut = signUp === "closed" || signUp === "full";
  return (
    <Alone
      title="Welcome to Formline"
      text={
        shut
          ? "Plan and log your training, with a backup and all your devices in step."
          : "Create an account to plan and log your training. It backs everything up and brings it to your other devices."
      }
      footer={
        !entering && (
          <>
            {!shut && (
              <button
                className="fl-text ac-enter-switch"
                onClick={() => go("signin")}
              >
                I already have an account
              </button>
            )}
            <NotNow onSkip={onSkip} />
            {!onSkip && <DeviceLogs onBackup={onBackup} />}
          </>
        )
      }
    >
      <div className="fl-card ac-enter-card" aria-busy={unknown}>
        {unknown ? (
          <p className="fl-hint">One moment…</p>
        ) : shut ? (
          <>
            <NoSignUps why={signUp} />
            {!entering && (
              <button className="fl-secondary" onClick={() => go("signin")}>
                I already have an account
              </button>
            )}
          </>
        ) : (
          <CreateForm
            action="Create account"
            doing="Creating your account…"
            create={(name) => accounts.signUp(name)}
            onDone={onDone}
          />
        )}
      </div>
    </Alone>
  );
}

const NoSignUps = ({ why }: { why: Exclude<SignUps, "open"> }) => (
  <p className="ac-enter-status" role="status">
    <Info size={18} strokeWidth={2} aria-hidden />
    <span>
      {why === "full"
        ? "This Formline is full. Ask the person who runs it for an invite link."
        : "New accounts are closed. Ask the person who runs this Formline for an invite link."}
    </span>
  </p>
);

export function SignIn({ onDone, onSkip, onBackup }: Screen) {
  const { entering } = useAccounts().view;
  return (
    <Alone
      title="Sign in"
      text="For people who already made a Formline account, on this device or another one. Your training comes to this device."
      footer={
        !entering && (
          <>
            {!onSkip && (
              <button
                className="fl-text ac-enter-switch"
                onClick={() => go("create")}
              >
                I don’t have an account yet
              </button>
            )}
            <NotNow onSkip={onSkip} />
            {!onSkip && <DeviceLogs onBackup={onBackup} />}
          </>
        )
      }
    >
      <div className="fl-card ac-enter-card">
        <SignInButton primary onDone={onDone} />
      </div>
    </Alone>
  );
}

export const NotNow = ({ onSkip }: { onSkip?: () => void }) =>
  onSkip ? (
    <button className="fl-text" onClick={onSkip}>
      Not now
    </button>
  ) : null;

/** A name, and a passkey for it. Used with and without an invite. */
export function CreateForm({
  action,
  doing,
  create,
  onDone,
}: {
  action: string;
  doing: string;
  create: (name: string) => Promise<void>;
  onDone: () => Promise<void>;
}) {
  const { accounts, view } = useAccounts();
  const [name, setName] = useState("");
  const [made, setMade] = useState(false);
  const { busy, error, code, run } = useTask();
  const { signedIn } = view.sync.link;
  if (made)
    return (
      <div className="ac-enter-success" role="status">
        <div className="ac-success-badge" aria-hidden>
          <Check size={24} strokeWidth={2.6} />
        </div>
        <strong>Welcome, {name.trim()}</strong>
        <p>Your account is ready. Opening Formline…</p>
      </div>
    );
  return (
    <>
      {signedIn && !busy && (
        <p className="ac-callout is-attention">
          <Info size={16} strokeWidth={2.1} aria-hidden />
          <span>
            You’re already signed in as {signedIn.displayName}. This makes a
            separate account.
          </span>
        </p>
      )}
      <form
        className="ac-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() =>
            accounts.hold(async () => {
              await create(name.trim());
              setMade(true);
              await onDone();
            }),
          );
        }}
      >
        <label className="ac-field">
          Your name
          <input
            value={name}
            maxLength={60}
            autoComplete="name"
            required
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <p className="ac-passkey-note">
          <KeyRound size={16} strokeWidth={2} aria-hidden />
          <span>
            You sign in with a passkey: your face, fingerprint or screen lock.
            There is no password.
          </span>
        </p>
        <ScreenLockWarning />
        <button className="fl-primary" disabled={busy || !name.trim()}>
          {busy ? (
            <RefreshCw
              size={17}
              strokeWidth={2.1}
              className="ac-spin"
              aria-hidden
            />
          ) : (
            <KeyRound size={17} strokeWidth={2} aria-hidden />
          )}
          {busy ? doing : action}
        </button>
      </form>
      {error && <Failed error={error} code={code} onDone={onDone} />}
    </>
  );
}

/** What this device itself refused. No account can have come of it. */
const NOTHING_MADE = ["cancelled", "unsupported", "failed", "sign_up_limit"];

function Failed({
  error,
  code,
  onDone,
}: {
  error: string;
  code: string;
  onDone: () => Promise<void>;
}) {
  if (NOTHING_MADE.includes(code)) return <Problem text={error} />;
  return (
    <div className="ac-enter-recover">
      <Problem text={error} />
      {/* The answer may have been lost after the account was made. */}
      <p className="fl-hint">
        If your device already saved a passkey, try signing in first.
      </p>
      <SignInButton onDone={onDone} hint={false} />
    </div>
  );
}

/** Before someone tries, and gone once they have turned one on. */
export function ScreenLockWarning() {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let closed = false;
    const look = () =>
      void hasScreenLock().then((found) => {
        if (!closed) setMissing(!found);
      });
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  return missing ? (
    <p className="ac-callout is-attention">
      <TriangleAlert size={16} strokeWidth={2.1} aria-hidden />
      <span>{NO_SCREEN_LOCK}</span>
    </p>
  ) : null;
}

/**
 * The way to everything that is on this device while Settings is out of reach.
 * It includes the copies of logs that were replaced.
 */
export function DeviceLogs({ onBackup }: { onBackup?: () => void }) {
  const { accounts } = useAccounts();
  const { data: kept } = useFetched(() => accounts.kept(), "kept");
  const copies = kept ?? [];
  const count = (onBackup ? 1 : 0) + copies.length;
  if (!count) return null;
  return (
    <div className={`ac-device-logs${count > 1 ? " is-list" : ""}`}>
      {onBackup && (
        <button className="fl-text ac-log-link" onClick={onBackup}>
          <Download size={15} strokeWidth={2} aria-hidden />
          <span>Download a backup of this device’s log</span>
        </button>
      )}
      {copies.map((copy) => (
        <button
          key={copy.keptAt}
          className="fl-text ac-log-link"
          onClick={() => downloadJson(exportData(copy.state), "formline-kept")}
        >
          <Download size={15} strokeWidth={2} aria-hidden />
          <span>Download the log kept on {moment(copy.keptAt)}</span>
        </button>
      ))}
    </div>
  );
}
