import { useEffect, useState } from "react";
import { go } from "../app/route";
import "./account.css";
import { useAccounts, useOnline, useTask } from "./context";
import { Alone, Opening, Problem, TaskButton } from "./parts";
import { NO_SCREEN_LOCK } from "./passkeys";
import {
  CreateForm,
  DeviceLogs,
  NotNow,
  SignIn,
  useNoScreenLock,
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
    if (!asked) return <Opening />;
    if (view.available === null) return <NoAnswer onOpen={onDone} />;
    return (
      <Alone
        title="There are no accounts here"
        text="You can use this Formline without one."
      >
        <div className="ac-actions">
          <button className="ui-primary" onClick={onDone}>
            Open Formline
          </button>
        </div>
      </Alone>
    );
  }
  if (!view.passkeys)
    return (
      <Alone
        title="This browser can’t use passkeys"
        text="Accounts need one. Open this page in Safari or Chrome, not inside another app."
      >
        {onSkip ? (
          <div className="ac-actions">
            <NotNow onSkip={onSkip} />
          </div>
        ) : (
          <DeviceLogs onBackup={onBackup} />
        )}
      </Alone>
    );
  const screen = { onDone: arrive, onSkip, onBackup };
  if (page === "signin") return <SignIn {...screen} />;
  if (page === "create") return <Welcome {...screen} />;
  if (page === "recover")
    return <Recover code={code} onDone={arrive} onSkip={onSkip} />;
  return <Join code={code} onDone={arrive} onSkip={onSkip} />;
}

/** Whether this site has accounts is not known, so the link has to wait. */
function NoAnswer({ onOpen }: { onOpen: () => void }) {
  const { accounts } = useAccounts();
  const { busy, run } = useTask();
  const online = useOnline();
  return (
    <Alone
      title={online ? "Formline didn’t answer" : "You’re offline"}
      text={
        online
          ? "It may still be waking up. Try again in a moment."
          : "Connect to the internet, then try again."
      }
    >
      <div className="ac-actions">
        <TaskButton
          className="ui-primary"
          busy={busy}
          doing="Trying again…"
          onClick={() => void run(() => accounts.find(true))}
        >
          Try again
        </TaskButton>
        <button className="ui-secondary" onClick={onOpen}>
          Open Formline
        </button>
      </div>
    </Alone>
  );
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
  const { accounts } = useAccounts();
  return (
    <Alone
      title="Join Formline"
      text="Use this invite to create your account."
      glimpse
    >
      <CreateForm
        action="Create passkey and join"
        doing="Joining…"
        create={(name) => accounts.join(code, name)}
        onDone={onDone}
        onSkip={onSkip}
      />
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
  const [opening, setOpening] = useState(false);
  const noScreenLock = useNoScreenLock();
  return (
    <Alone title="Recover account" text="Create a new passkey on this device.">
      <div className="ac-form">
        <p className="ac-note" data-tone={noScreenLock ? "warning" : undefined}>
          {noScreenLock
            ? NO_SCREEN_LOCK
            : "Existing passkeys and devices still work. Review them after recovery."}
        </p>
        <div className="ac-actions">
          <TaskButton
            className="ui-primary"
            busy={busy}
            doing={opening ? "Opening your account…" : "Creating passkey…"}
            onClick={() =>
              void run(async () => {
                try {
                  await accounts.recover(code);
                  setOpening(true);
                  await onDone();
                } finally {
                  setOpening(false);
                }
              })
            }
          >
            Create new passkey
          </TaskButton>
          {onSkip ? (
            <NotNow onSkip={onSkip} disabled={busy} />
          ) : (
            <button
              className="ui-secondary"
              disabled={busy}
              onClick={() => go("signin")}
            >
              Sign in instead
            </button>
          )}
        </div>
      </div>
      <div className="ac-messages">
        <Problem text={error} />
      </div>
    </Alone>
  );
}
