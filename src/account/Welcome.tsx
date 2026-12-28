import { Download, Info, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { downloadJson } from "../app/Backup";
import { go } from "../app/route";
import { exportData } from "../storage";
import { focusQuietly } from "../ui/focus";
import "./account.css";
import { CreateInstead, useSignIn } from "./AccountSection";
import type { SignUps } from "./api";
import { useAccounts, useFetched, useTask } from "./context";
import { Alone, Problem, TaskButton } from "./parts";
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

const isShut = (signUp: SignUps | null): signUp is "closed" | "full" =>
  signUp === "closed" || signUp === "full";

export function Welcome({ onDone, onSkip, onBackup }: Screen) {
  const { accounts, view } = useAccounts();
  const { signUp, answered, entering } = view;
  // Just signed out, and the server has not said yet whether it takes people.
  const unknown = signUp === null && answered && !entering;
  return (
    <Alone
      title="Plan and log your workouts"
      text="An account backs up your log across devices."
      glimpse={!onBackup}
    >
      {isShut(signUp) ? (
        <div className="ac-actions">
          <p className="ac-closed" role="status">
            <Info size={16} strokeWidth={1.8} aria-hidden />
            <span>
              {signUp === "full"
                ? "This Formline is full."
                : "New accounts are closed."}{" "}
              Ask the admin for an invite link.
            </span>
          </p>
          <button className="ui-primary" onClick={() => go("signin")}>
            Sign in
          </button>
          <NotNow onSkip={onSkip} />
        </div>
      ) : unknown ? (
        <div className="ac-actions">
          <p className="ac-asking" role="status">
            <span className="ac-late">One moment…</span>
          </p>
          <button className="ui-secondary" onClick={() => go("signin")}>
            Sign in
          </button>
        </div>
      ) : (
        <CreateForm
          action="Create account"
          doing="Creating account…"
          create={(name) => accounts.signUp(name)}
          onDone={onDone}
          onSkip={onSkip}
        />
      )}
      {!onSkip && <DeviceLogs onBackup={onBackup} />}
    </Alone>
  );
}

export function SignIn({ onDone, onSkip, onBackup }: Screen) {
  const { entering, signUp } = useAccounts().view;
  const signIn = useSignIn(onDone);
  const shut = isShut(signUp);
  return (
    <Alone title="Sign in" text="Bring your training to this device.">
      <div className="ac-actions">
        <TaskButton
          className="ui-primary"
          busy={signIn.busy}
          doing={signIn.doing}
          onClick={signIn.start}
        >
          Sign in with a passkey
        </TaskButton>
        {!onSkip && !shut && (
          <button
            className="ui-secondary"
            disabled={entering}
            onClick={() => go("create")}
          >
            Create account
          </button>
        )}
        <NotNow onSkip={onSkip} disabled={entering} />
      </div>
      <div className="ac-messages">
        <Problem text={signIn.error} />
        {signIn.noPasskey &&
          (shut ? (
            <p className="ac-hint">
              No passkey for Formline on this device? Ask the admin for an
              invite link.
            </p>
          ) : (
            <CreateInstead link={!!onSkip} />
          ))}
      </div>
      {!onSkip && <DeviceLogs onBackup={onBackup} />}
    </Alone>
  );
}

export const NotNow = ({
  onSkip,
  disabled,
}: {
  onSkip?: () => void;
  disabled?: boolean;
}) =>
  onSkip ? (
    <button className="ui-quiet" disabled={disabled} onClick={onSkip}>
      Not now
    </button>
  ) : null;

/** What this device itself refused, or the server before it made anything. */
const NOTHING_MADE = [
  "cancelled",
  "unsupported",
  "failed",
  "sign_up_limit",
  "invalid_name",
];

/** A name, and a passkey for it. Used with and without an invite. */
export function CreateForm({
  action,
  doing,
  create,
  onDone,
  onSkip,
}: {
  action: string;
  doing: string;
  create: (name: string) => Promise<void>;
  onDone: () => Promise<void>;
  onSkip?: () => void;
}) {
  const { accounts, view } = useAccounts();
  const [name, setName] = useState("");
  const [missing, setMissing] = useState(false);
  const [opening, setOpening] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const noteId = useId();
  const noScreenLock = useNoScreenLock();
  const { busy, error, code, run } = useTask();
  const signIn = useSignIn(onDone);
  const { signedIn } = view.sync.link;

  const badName = missing
    ? "Enter your name first."
    : code === "invalid_name"
      ? error
      : "";
  // The answer may have been lost after the account was made.
  const unsure = !!error && !NOTHING_MADE.includes(code);

  const submit = () => {
    if (busy || signIn.busy) return;
    if (!name.trim()) {
      setMissing(true);
      field.current!.focus();
      return;
    }
    // Puts the keyboard away before the device asks for the passkey.
    focusQuietly(form.current!.querySelector("button")!);
    void run(() =>
      accounts.hold(async () => {
        try {
          await create(name.trim());
          setOpening(true);
          await onDone();
        } finally {
          setOpening(false);
        }
      }),
    );
  };

  return (
    <>
      <form
        className="ac-form"
        ref={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {signedIn && !busy && !signIn.busy && (
          <p className="ac-warning">
            <TriangleAlert size={16} strokeWidth={1.8} aria-hidden />
            <span>
              You’re already signed in as {signedIn.displayName}. This makes a
              separate account.
            </span>
          </p>
        )}
        <label className="ac-field">
          Your name
          <input
            ref={field}
            value={name}
            maxLength={60}
            autoComplete="name"
            enterKeyHint="go"
            required
            readOnly={busy}
            aria-invalid={!!badName || undefined}
            aria-describedby={noteId}
            onChange={(event) => {
              setName(event.target.value);
              setMissing(false);
            }}
          />
        </label>
        <p
          className="ac-note"
          id={noteId}
          data-tone={badName ? "error" : noScreenLock ? "warning" : undefined}
          role={badName ? "alert" : undefined}
        >
          {badName ||
            (noScreenLock
              ? NO_SCREEN_LOCK
              : "Use your face, fingerprint or screen lock to sign in.")}
        </p>
        <div className="ac-actions">
          <TaskButton
            submit
            className="ui-primary"
            busy={busy}
            doing={opening ? "Opening your log…" : doing}
            disabled={signIn.busy}
          >
            {action}
          </TaskButton>
          {unsure ? (
            <TaskButton
              className="ui-secondary"
              busy={signIn.busy}
              doing={signIn.doing}
              onClick={signIn.start}
            >
              Sign in with a passkey
            </TaskButton>
          ) : (
            !onSkip && (
              <button
                type="button"
                className="ui-secondary"
                disabled={busy}
                onClick={() => go("signin")}
              >
                Sign in
              </button>
            )
          )}
          <NotNow onSkip={onSkip} disabled={busy || signIn.busy} />
        </div>
      </form>
      <div className="ac-messages">
        <Problem text={signIn.error || (badName ? "" : error)} />
        {unsure && !signIn.busy && (
          <p className="ac-hint">
            If your device already saved a passkey, try signing in first.
          </p>
        )}
      </div>
    </>
  );
}

/** Known before someone tries, and over once they have turned one on. */
export function useNoScreenLock() {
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
  return missing;
}

/**
 * The way to everything that is on this device while Settings is out of reach.
 * It includes the copies of logs that were replaced.
 */
export function DeviceLogs({ onBackup }: { onBackup?: () => void }) {
  const { accounts, view } = useAccounts();
  const { data: kept } = useFetched(() => accounts.kept(), "kept");
  const copies = kept ?? [];
  if (!onBackup && !copies.length) return null;
  return (
    <div className="ac-device-logs">
      {onBackup && (
        <button className="ac-row" disabled={view.entering} onClick={onBackup}>
          <Download size={18} strokeWidth={1.8} aria-hidden />
          <span>Download a backup of this device’s log</span>
        </button>
      )}
      {copies.map((copy) => (
        <button
          key={copy.keptAt}
          className="ac-row"
          disabled={view.entering}
          onClick={() => downloadJson(exportData(copy.state), "formline-kept")}
        >
          <Download size={18} strokeWidth={1.8} aria-hidden />
          <span>Download the log kept on {moment(copy.keptAt)}</span>
        </button>
      ))}
    </div>
  );
}
