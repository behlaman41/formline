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
import { heldLink, holdLink, type HeldLink } from "./held";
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
  own?: OwnLog;
}
/**
 * What is on this device and in no account: training, a plan that someone made,
 * or a suggestion that nobody has touched.
 */
export type OwnLog = "training" | "plan" | "suggestion";

const SHUT = {
  closed: "New accounts are closed.",
  full: "This Formline is full.",
};
const isShut = (signUp: SignUps | null): signUp is "closed" | "full" =>
  signUp === "closed" || signUp === "full";

/** What becomes of training that is here, said before anyone goes on. */
const YOU_CHOOSE =
  "This device has a log of its own. You choose what happens to it next.";
/** An account may have nothing yet, and then the plan just stays. */
const IF_IT_HAS = {
  training: YOU_CHOOSE,
  plan: "This device has a plan of its own. If your account has a log, you choose which to keep.",
  suggestion:
    "If your account has a log, it replaces the suggested plan on this device. Settings keeps a copy.",
};

export function Welcome({
  onDone,
  onSkip,
  onBackup,
  own,
  chosen,
}: Screen & { chosen: boolean }) {
  const { accounts, view } = useAccounts();
  const { signUp, answered, entering, left } = view;
  // Just signed out, and the server has not said yet whether it takes people.
  const unknown = signUp === null && answered && !entering;
  const deleted = left === "deleted";
  return (
    <Alone
      title={
        deleted
          ? "Your account is deleted"
          : chosen && !isShut(signUp)
            ? "Create account"
            : "Plan and log your workouts"
      }
      text={
        !deleted
          ? "An account backs up your log across devices."
          : view.sync.empty
            ? undefined
            : "Your log is in the backup file that was just downloaded."
      }
      detail={own === "training" ? YOU_CHOOSE : undefined}
      form
      opening={!left}
    >
      {isShut(signUp) ? (
        <div className="ac-actions">
          <p className="ac-closed" role="status">
            <Info size={16} strokeWidth={1.8} aria-hidden />
            <span>{SHUT[signUp]} Ask the admin for an invite link.</span>
          </p>
          <button
            className="ui-primary"
            onClick={() => go("signin", undefined, !!onSkip)}
          >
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

export function SignIn({ onDone, onSkip, onBackup, own }: Screen) {
  const { view } = useAccounts();
  const { entering, signUp, left, sync } = view;
  const signIn = useSignIn(async () => {
    holdLink(null);
    await onDone();
    typed = "";
  });
  const shut = isShut(signUp);
  /** The log here belongs to an account, and opens for that account only. */
  const waiting = sync.link.accountId !== null && !sync.empty;
  const held = heldLink();
  return (
    <Alone
      title="Sign in"
      text={
        left
          ? `You’re signed out.${waiting ? " Your training is still on this device." : ""}`
          : waiting
            ? "Open the training on this device."
            : "Bring your training to this device."
      }
      detail={
        own
          ? IF_IT_HAS[own]
          : waiting && !sync.link.signedIn
            ? "Another account opens its own log and leaves this one as it is."
            : isIOS() && isStandalone()
              ? "Made your account in Safari? Sign in with the same passkey."
              : undefined
      }
      opening={!left}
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
          {held ? (
            <button
              className="ui-secondary"
              disabled={entering}
              onClick={() => go(held.page, held.code, true)}
            >
              {held.page === "join" ? "Back to the invite" : "Back to recovery"}
            </button>
          ) : (
            !onSkip &&
            !shut && (
              <button
                className="ui-secondary"
                disabled={entering}
                onClick={() => go("create")}
              >
                Create account
              </button>
            )
          )}
          <NotNow onSkip={onSkip} disabled={entering} />
        </div>
      </div>
      {((shut && !held) || signIn.noPasskey) && (
        <div className="ac-messages">
          {held?.page === "join" ? (
            <p className="ac-hint">
              No account yet? Go back to the invite to create it.
            </p>
          ) : (
            !held &&
            (shut ? (
              <p className="ac-hint">
                No account yet? {SHUT[signUp]} Ask the admin for an invite link.
              </p>
            ) : (
              <CreateInstead link={!!onSkip} />
            ))
          )}
          {signIn.noPasskey && held?.page !== "recover" && (
            <p className="ac-hint">
              Have an account, but no passkey here? The admin can send you a
              recovery link.
            </p>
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
  "not_begun",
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
  linked,
  warning,
  create,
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
  /** The address has its code in it, which Back must not lead to. */
  linked?: HeldLink;
  /** What it means for whoever is signed in here. */
  warning?: string | null;
  create: (name: string) => Promise<void>;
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
    holdLink(null);
    await onDone();
    typed = "";
  };
  const signIn = useSignIn(done);
  const { signedIn } = view.sync.link;
  const already =
    warning ??
    (named && signedIn
      ? `You’re already signed in as ${signedIn.displayName}. This makes a separate account and signs you out of that one here.`
      : null);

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
        await done();
      } finally {
        setOpening(false);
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
      {already && !busy && !signIn.busy && (
        <p className="ac-warning">
          <TriangleAlert size={16} strokeWidth={1.8} aria-hidden />
          <span>{already}</span>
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
                onClick={() => {
                  if (linked) holdLink(linked);
                  go("signin", undefined, !!linked);
                }}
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
