import { useEffect, useState } from "react";
import { go } from "../app/route";
import "./account.css";
import { useAccounts, useOnline, useTask } from "./context";
import { Alone, Opening, TaskButton } from "./parts";
import { AccountError } from "./errors";
import { CreateForm, DeviceLogs, NotNow, SignIn, Welcome } from "./Welcome";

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

interface Link {
  code: string;
  onDone: () => Promise<void>;
  onSkip?: () => void;
}

/** Notices when the server says that a link is no good, for good. */
function useLink() {
  const [dead, setDead] = useState(false);
  const use = async (work: Promise<void>) => {
    try {
      await work;
    } catch (error) {
      if (error instanceof AccountError && error.code === "code_invalid")
        setDead(true);
      throw error;
    }
  };
  return { dead, use };
}

function Join({ code, onDone, onSkip }: Link) {
  const { accounts, view } = useAccounts();
  const { dead, use } = useLink();
  if (dead)
    return (
      <DeadLink
        title="This invite doesn’t work"
        canCreate={view.signUp === "open"}
        onSkip={onSkip}
      />
    );
  return (
    <Alone
      opening
      form
      title="Join Formline"
      text="Use this invite to create your account."
    >
      <CreateForm
        action="Create passkey and join"
        doing="Joining…"
        create={(name) => use(accounts.join(code, name))}
        onDone={onDone}
        onSkip={onSkip}
      />
    </Alone>
  );
}

function Recover({ code, onDone, onSkip }: Link) {
  const { accounts } = useAccounts();
  const { dead, use } = useLink();
  if (dead)
    return <DeadLink title="This recovery link doesn’t work" onSkip={onSkip} />;
  return (
    <Alone
      opening
      title="Recover account"
      text="Create a new passkey on this device."
      detail="Existing passkeys and devices still work. Review them after recovery."
    >
      <CreateForm
        action="Create new passkey"
        doing="Creating passkey…"
        opening="Opening your account…"
        signInText="Sign in instead"
        named={false}
        hold={false}
        create={() => use(accounts.recover(code))}
        onDone={onDone}
        onSkip={onSkip}
      />
    </Alone>
  );
}

/** Nothing can be made with it, so what helps instead comes first. */
function DeadLink({
  title,
  canCreate = false,
  onSkip,
}: {
  title: string;
  /** Anyone can make an account here, also without an invite. */
  canCreate?: boolean;
  onSkip?: () => void;
}) {
  const { signedIn } = useAccounts().view.sync.link;
  const inside = !!signedIn && !!onSkip;
  // These replace the address, so Back does not lead to a used-up code.
  return (
    <Alone
      key="dead"
      announce
      title={title}
      text="It may have expired, been used or been replaced. Ask for a new one."
    >
      <div className="ac-actions">
        {inside ? (
          <button className="ui-primary" onClick={onSkip}>
            Open Formline
          </button>
        ) : (
          <>
            <button
              className="ui-primary"
              onClick={() => go("signin", undefined, true)}
            >
              Sign in
            </button>
            {canCreate && (
              <button
                className="ui-secondary"
                onClick={() => go("create", undefined, true)}
              >
                Create account
              </button>
            )}
            <NotNow onSkip={onSkip} />
          </>
        )}
      </div>
      {!inside && (
        <div className="ac-messages">
          <p className="ac-hint">
            If you used it before, sign in with the passkey you made.
          </p>
        </div>
      )}
    </Alone>
  );
}
