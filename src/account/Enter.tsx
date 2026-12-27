import { Info, KeyRound, RefreshCw, ShieldAlert, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { go } from "../app/route";
import "./account.css";
import { useAccounts, useTask } from "./context";
import { Alone, Problem } from "./parts";
import {
  CreateForm,
  DeviceLogs,
  NotNow,
  ScreenLockWarning,
  SignIn,
  Welcome,
} from "./Welcome";

/** The routes that `Enter` shows, whether or not there is a log. */
export const ENTER_PAGES = ["create", "signin", "join", "recover"] as const;
export type EnterPage = (typeof ENTER_PAGES)[number];

/** The screens for whoever is not signed in, and those that links lead to. */
export function Enter({
  page,
  code,
  onDone,
  onSkip,
  onBackup,
}: {
  page: EnterPage;
  code: string;
  /** Leaves for the training log. The link's code goes out of the address. */
  onDone: () => void;
  /** The same without an account, where that is possible now. */
  onSkip?: () => void;
  /** Saves this device's log as a file. Absent if there is none. */
  onBackup?: () => void;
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
        text="Accounts use a passkey instead of a password. Open this page in Safari or Chrome, not inside another app."
        footer={
          onSkip ? (
            <NotNow onSkip={onSkip} />
          ) : (
            <DeviceLogs onBackup={onBackup} />
          )
        }
      />
    );
  const screen = { onDone: arrive, onSkip, onBackup };
  if (page === "signin") return <SignIn {...screen} />;
  if (page === "create") return <Welcome {...screen} />;
  if (page === "recover")
    return <Recover code={code} onDone={arrive} onSkip={onSkip} />;
  return <Join code={code} onDone={arrive} onSkip={onSkip} />;
}

function Join({
  code,
  onDone,
  onSkip,
}: {
  code: string;
  onDone: () => Promise<void>;
  onSkip?: () => void;
}) {
  const { accounts, view } = useAccounts();
  return (
    <Alone
      title="Join Formline"
      text="An account backs up your training and brings it to your other devices."
      footer={
        !view.entering &&
        (onSkip ? (
          <NotNow onSkip={onSkip} />
        ) : (
          <button
            className="fl-text ac-enter-switch"
            onClick={() => go("signin")}
          >
            I already have an account
          </button>
        ))
      }
    >
      <div className="fl-card ac-enter-card">
        <CreateForm
          action="Create passkey and join"
          doing="Joining…"
          create={(name) => accounts.join(code, name)}
          onDone={onDone}
        />
      </div>
    </Alone>
  );
}

function Recover({
  code,
  onDone,
  onSkip,
}: {
  code: string;
  onDone: () => Promise<void>;
  onSkip?: () => void;
}) {
  const { accounts } = useAccounts();
  const { busy, error, run } = useTask();
  return (
    <Alone
      title="Get back into your account"
      text="Make a new passkey on this device."
      footer={
        !busy &&
        (onSkip ? (
          <NotNow onSkip={onSkip} />
        ) : (
          <button
            className="fl-text ac-enter-switch"
            onClick={() => go("signin")}
          >
            Sign in instead
          </button>
        ))
      }
    >
      <div className="fl-card ac-enter-card">
        <p className="ac-callout is-neutral">
          <Info size={16} strokeWidth={2.1} aria-hidden />
          <span>
            Your earlier passkeys and devices keep working until you remove
            them, so check both lists afterwards.
          </span>
        </p>
        <ScreenLockWarning />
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
