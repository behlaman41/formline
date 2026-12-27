import {
  Check,
  Info,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { go } from "../app/route";
import "./account.css";
import { SignInButton } from "./AccountSection";
import { useAccounts, useTask } from "./context";
import { Problem } from "./parts";

/** The screens that links lead to: joining, recovering and signing in. */
export function Enter({
  page,
  code,
  onDone,
}: {
  page: "join" | "recover" | "signin";
  code: string;
  /** Leaves for the training log. The link's code goes out of the address. */
  onDone: () => void;
}) {
  const { accounts, view } = useAccounts();
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    void accounts.find(true).finally(() => setAsked(true));
  }, [accounts]);

  const arrive = async () => {
    // A new device gets its log now, instead of showing Setup for a moment.
    await accounts.settled();
    if (page === "recover") go("account", undefined, true);
    else onDone();
  };

  if (view.available !== true) {
    if (!asked)
      return (
        <Alone
          icon={<RefreshCw size={20} strokeWidth={2} className="ac-spin" />}
          title="One moment…"
        />
      );
    return (
      <Alone
        icon={
          view.available === null ? (
            <WifiOff size={20} strokeWidth={2} />
          ) : (
            <Info size={20} strokeWidth={2} />
          )
        }
        iconTone={view.available === null ? "attention" : "default"}
        title={
          view.available === null
            ? "You’re offline"
            : "There are no accounts here"
        }
        text={
          view.available === null
            ? "Connect to the internet and open the link again."
            : "This Formline has no accounts. You can use it without one."
        }
      >
        <div className="fl-card ac-enter-card">
          <button className="fl-primary" onClick={onDone}>
            Open Formline
          </button>
        </div>
      </Alone>
    );
  }
  if (!view.passkeys)
    return (
      <Alone
        icon={<ShieldAlert size={20} strokeWidth={2} />}
        iconTone="attention"
        title="This browser can’t use passkeys"
        text="Accounts use a passkey instead of a password. Open the link in the latest Chrome, Edge or Safari, not inside another app."
      >
        <div className="fl-card ac-enter-card">
          <button className="fl-secondary" onClick={onDone}>
            Use Formline without an account
          </button>
        </div>
      </Alone>
    );
  if (page === "signin")
    return (
      <Alone
        title="Sign in"
        text="Use the passkey you made when you joined. Your training comes to this device."
        footer={
          <button className="fl-text" onClick={onDone}>
            Not now
          </button>
        }
      >
        <div className="fl-card ac-enter-card">
          <SignInButton primary onDone={arrive} />
        </div>
      </Alone>
    );
  if (page === "recover") return <Recover code={code} onDone={arrive} />;
  return <Join code={code} onDone={arrive} onSkip={onDone} />;
}

const Alone = ({
  icon,
  iconTone = "default",
  title,
  text,
  children,
  footer,
}: {
  icon?: ReactNode;
  iconTone?: "default" | "attention";
  title: string;
  text?: string;
  children?: ReactNode;
  footer?: ReactNode;
}) => (
  <main className="fl-alone ac-enter">
    <div className="ac-enter-head">
      <p className="ac-brand">
        <span className="ac-brand-mark" aria-hidden />
        Formline
      </p>
      {icon && (
        <div
          className={`ac-enter-icon ${iconTone === "attention" ? "is-attention" : ""}`}
          aria-hidden
        >
          {icon}
        </div>
      )}
      <h1 className="fl-title">{title}</h1>
      {text && <p className="fl-lead">{text}</p>}
    </div>
    {children}
    {footer && <div className="ac-enter-foot">{footer}</div>}
  </main>
);

function Join({
  code,
  onDone,
  onSkip,
}: {
  code: string;
  onDone: () => Promise<void>;
  onSkip: () => void;
}) {
  const { accounts, view } = useAccounts();
  const [name, setName] = useState("");
  const [joined, setJoined] = useState(false);
  const { busy, error, run } = useTask();
  const { signedIn } = view.sync.link;
  return (
    <Alone
      title="Join Formline"
      text="An account backs up your training and brings it to your other devices."
      footer={
        !joined && (
          <button className="fl-text" onClick={onSkip}>
            Use Formline without an account
          </button>
        )
      }
    >
      <div className="fl-card ac-enter-card">
        {joined ? (
          <div className="ac-enter-success" role="status">
            <div className="ac-success-badge" aria-hidden>
              <Check size={24} strokeWidth={2.6} />
            </div>
            <strong>Welcome, {name.trim()}</strong>
            <p>Your account is ready. Opening Formline…</p>
          </div>
        ) : (
          <>
            {signedIn && (
              <p className="ac-callout is-attention">
                <Info size={16} strokeWidth={2.1} aria-hidden />
                <span>
                  You’re already signed in as {signedIn.displayName}. Joining
                  makes a separate account.
                </span>
              </p>
            )}
            <form
              className="ac-form"
              onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  await accounts.join(code, name.trim());
                  setJoined(true);
                  await onDone();
                });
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
                  You sign in with a passkey: your face, fingerprint or screen
                  lock. There is no password.
                </span>
              </p>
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
                {busy ? "Joining…" : "Create passkey and join"}
              </button>
            </form>
            {error && (
              <div className="ac-enter-recover">
                <Problem text={error} />
                {/* The answer may have been lost after the account was made. */}
                <p className="fl-hint">
                  If your device already saved a passkey, try signing in first.
                </p>
                <SignInButton onDone={onDone} />
              </div>
            )}
          </>
        )}
      </div>
    </Alone>
  );
}

function Recover({
  code,
  onDone,
}: {
  code: string;
  onDone: () => Promise<void>;
}) {
  const { accounts } = useAccounts();
  const { busy, error, run } = useTask();
  return (
    <Alone
      title="Get back into your account"
      text="Make a new passkey on this device."
    >
      <div className="fl-card ac-enter-card">
        <p className="ac-callout is-neutral">
          <Info size={16} strokeWidth={2.1} aria-hidden />
          <span>
            Your earlier passkeys and devices keep working until you remove
            them, so check both lists afterwards.
          </span>
        </p>
        <button
          className="fl-primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await accounts.recover(code);
              await onDone();
            })
          }
        >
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
          {busy ? "One moment…" : "Create a new passkey"}
        </button>
        <Problem text={error} />
      </div>
    </Alone>
  );
}
