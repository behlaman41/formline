import { AlertCircle, Download, Info, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { downloadJson } from "../app/Backup";
import { isIOS, isStandalone } from "../app/install";
import { go } from "../app/route";
import { exportData } from "../storage";
import { focusQuietly } from "../ui/focus";
import { markAccountArrived } from "../ui/motion";
import "./account.css";
import { CreateInstead, useSignIn } from "./AccountSection";
import type { SignUps } from "./api";
import { useAccounts, useFetched, useTask } from "./context";
import { Alone, TaskButton } from "./parts";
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
  const { signUp, answered, entering, left } = view;
  const [arriving, setArriving] = useState(false);
  // Just signed out, and the server has not said yet whether it takes people.
  const unknown = signUp === null && answered && !entering;
  return (
    <Alone
      title="Plan and log your workouts"
      text="An account backs up your log across devices."
      form
      opening={!left}
      arriving={arriving}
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
          onArriving={setArriving}
          onDone={onDone}
          onSkip={onSkip}
        />
      )}
      {!onSkip && <DeviceLogs onBackup={onBackup} />}
    </Alone>
  );
}

export function SignIn({ onDone, onSkip, onBackup }: Screen) {
  const { entering, signUp, left } = useAccounts().view;
  const signIn = useSignIn(async () => {
    await onDone();
    typed = "";
  });
  const shut = isShut(signUp);
  return (
    <Alone
      title="Sign in"
      text="Bring your training to this device."
      detail={
        isIOS() && isStandalone()
          ? "Made your account in Safari? Sign in with the same passkey."
          : undefined
      }
      opening={!left}
      arriving={signIn.opening}
    >
      <div className="ac-form">
        <Note error={signIn.error}>{HOW}</Note>
        <div className="ac-actions">
          <TaskButton
            className="ui-primary"
            busy={signIn.busy}
            arrived={signIn.opening}
            doing={signIn.doing}
            onClick={signIn.start}
          >
            {signIn.error ? "Try again" : "Sign in with a passkey"}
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
      </div>
      {signIn.noPasskey && (
        <div className="ac-messages">
          {shut ? (
            <p className="ac-hint">
              No passkey for Formline on this device? Ask the admin for an
              invite link.
            </p>
          ) : (
            <CreateInstead link={!!onSkip} />
          )}
        </div>
      )}
      {!onSkip && <DeviceLogs onBackup={onBackup} />}
    </Alone>
  );
}

const HOW = "Use your face, fingerprint or screen lock to sign in.";

/** The place right above the actions for help, a warning or what went wrong. */
function Note({
  id,
  error,
  warning,
  children,
}: {
  id?: string;
  error?: string;
  warning?: string;
  children: string;
}) {
  const tone = error ? "error" : warning ? "warning" : undefined;
  return (
    <p
      className="ac-note"
      id={id}
      data-tone={tone}
      role={error ? "alert" : undefined}
    >
      {tone && <AlertCircle size={16} strokeWidth={1.8} aria-hidden />}
      <span>{error || warning || children}</span>
    </p>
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

/**
 * What someone typed as their name, until it is used. Going to another entry
 * screen and back keeps it. It is never stored.
 */
let typed = "";

/** What this device itself refused, or the server before it made anything. */
const NOTHING_MADE = [
  "cancelled",
  "unsupported",
  "failed",
  "sign_up_limit",
  "sign_up_closed",
  "sign_up_full",
  "no_admin_yet",
  "invalid_name",
  "name_taken",
  "challenge_expired",
  "code_invalid",
];
/** Trying the same again does not help today. */
const FINAL = ["sign_up_limit", "no_admin_yet"];
/** Short enough that the buttons stay where they are. */
const LIMIT =
  "Too many new accounts today. Try tomorrow, or ask for an invite.";

/**
 * A new passkey, with a name for a new account. Whatever goes wrong is said
 * right above the actions, and the first action is the one that helps.
 */
export function CreateForm({
  action,
  doing,
  opening: openingText = "Opening your log…",
  signInText = "Sign in",
  named = true,
  hold = true,
  linked = false,
  create,
  onArriving,
  onDone,
  onSkip,
}: {
  action: string;
  doing: string;
  opening?: string;
  signInText?: string;
  /** Off for an account that has a name. */
  named?: boolean;
  /** Keeps this screen until the log has arrived. */
  hold?: boolean;
  /** The address has a code in it, which Back must not lead to. */
  linked?: boolean;
  create: (name: string) => Promise<void>;
  onArriving?: (arriving: boolean) => void;
  onDone: () => Promise<void>;
  onSkip?: () => void;
}) {
  const { accounts, view } = useAccounts();
  const [name, setName] = useState(typed);
  const [missing, setMissing] = useState(false);
  const [opening, setOpening] = useState(false);
  /** Whose answer counts: they can be tried in turn. */
  const [last, setLast] = useState<"create" | "signin">("create");
  const field = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const noteId = useId();
  const noScreenLock = useNoScreenLock();
  const { busy, error, code, run } = useTask();
  const done = async () => {
    await onDone();
    typed = "";
  };
  const signIn = useSignIn(done);
  const { signedIn } = view.sync.link;

  const failed =
    last !== "create" ? signIn.error : code === "sign_up_limit" ? LIMIT : error;
  const badName =
    missing ||
    (last === "create" && ["invalid_name", "name_taken"].includes(code));
  // The answer may have been lost after the account was made.
  const unsure =
    !!error &&
    !NOTHING_MADE.includes(code) &&
    !(last === "signin" && signIn.noPasskey);
  const signInFirst =
    !signIn.busy && !busy && (unsure || FINAL.includes(code)) && !missing;

  const startSignIn = () => {
    setLast("signin");
    signIn.start();
  };
  const submit = () => {
    if (busy || signIn.busy) return;
    if (named && !name.trim()) {
      setMissing(true);
      field.current!.focus();
      return;
    }
    // Puts the keyboard away before the device asks for the passkey.
    focusQuietly(form.current!.querySelector("button")!);
    setLast("create");
    const work = async () => {
      try {
        await create(name.trim());
        markAccountArrived();
        setOpening(true);
        onArriving?.(true);
        await done();
      } finally {
        setOpening(false);
        onArriving?.(false);
      }
    };
    void run(() => (hold ? accounts.hold(work) : work()));
  };

  const createLabel = failed && !badName ? "Try again" : action;
  return (
    <form
      className="ac-form"
      ref={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {named && signedIn && !busy && !signIn.busy && (
        <p className="ac-warning">
          <TriangleAlert size={16} strokeWidth={1.8} aria-hidden />
          <span>
            You’re already signed in as {signedIn.displayName}. This makes a
            separate account.
          </span>
        </p>
      )}
      {named && (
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
            aria-invalid={badName || undefined}
            aria-describedby={noteId}
            onChange={(event) => {
              typed = event.target.value;
              setName(typed);
              setMissing(false);
            }}
          />
        </label>
      )}
      <Note
        id={noteId}
        error={
          missing
            ? "Enter your name first."
            : unsure && !signIn.busy
              ? "The server didn’t answer. If a passkey was saved, try signing in first."
              : failed
        }
        warning={noScreenLock ? NO_SCREEN_LOCK : ""}
      >
        {HOW}
      </Note>
      <div className="ac-actions">
        {signInFirst ? (
          <>
            {/* Not a submit button: Enter in the name still means the form. */}
            <TaskButton
              key="first"
              className="ui-primary"
              busy={false}
              doing=""
              onClick={startSignIn}
            >
              Sign in with a passkey
            </TaskButton>
            <button key="second" className="ui-secondary">
              {unsure ? "Try again" : action}
            </button>
          </>
        ) : (
          <>
            <TaskButton
              key="first"
              submit={!signIn.busy}
              // Nothing it can do before there is a screen lock.
              className={
                noScreenLock && !busy && !signIn.busy
                  ? "ui-secondary"
                  : "ui-primary"
              }
              busy={busy || signIn.busy}
              arrived={signIn.busy ? signIn.opening : opening}
              doing={signIn.busy ? signIn.doing : opening ? openingText : doing}
            >
              {createLabel}
            </TaskButton>
            {!onSkip && (
              <button
                key="second"
                type="button"
                className="ui-secondary"
                disabled={busy || signIn.busy}
                onClick={() => go("signin", undefined, linked)}
              >
                {signInText}
              </button>
            )}
          </>
        )}
        <NotNow onSkip={onSkip} disabled={busy || signIn.busy} />
      </div>
    </form>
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
 * The way to what is on this device while Settings is out of reach, with the
 * copies of logs that were replaced. Only for what was never in an account:
 * whoever is here may not be the person whose account it is.
 */
export function DeviceLogs({ onBackup }: { onBackup?: () => void }) {
  const { accounts, view } = useAccounts();
  const { data: kept } = useFetched(() => accounts.kept(), "kept");
  const copies = kept ?? [];
  if (view.sync.link.accountId !== null) return null;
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
