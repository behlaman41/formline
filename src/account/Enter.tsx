import { useEffect, useState } from "react";
import { isStandalone } from "../app/install";
import { go } from "../app/route";
import "./account.css";
import { goodBrowser, hostApp, phone } from "./browser";
import { useAccounts, useOnline, useTask } from "./context";
import { AccountError } from "./errors";
import { holdLink, type HeldLink } from "./held";
import { InstallGuide } from "./InstallGuide";
import { Alone, CopyButton, Opening, Problem, TaskButton } from "./parts";
import {
  CreateForm,
  DeviceLogs,
  NotNow,
  SignIn,
  Welcome,
  type OwnLog,
} from "./Welcome";

/** The routes that `Enter` shows, whether or not there is a log. */
export const ENTER_PAGES = [
  "create",
  "signin",
  "join",
  "recover",
  "install",
] as const;
export type EnterPage = (typeof ENTER_PAGES)[number];

/** How long to say nothing but "One moment" to someone who cannot go on. */
const PATIENCE = 10_000;

/** The screens for whoever is not signed in, and those that links lead to. */
export function Enter({
  page,
  chosen,
  code,
  onDone,
  onSkip,
  onBackup,
  own,
}: {
  page: EnterPage;
  /** They asked for this page, instead of finding it in front of the app. */
  chosen: boolean;
  code: string;
  /** Leaves for the training log. The link's code goes out of the address. */
  onDone: () => void;
  /** The same without an account, where that is possible now. */
  onSkip?: () => void;
  /** Saves this device's log as a file. Absent if there is none. */
  onBackup?: () => void;
  own?: OwnLog;
}) {
  const { accounts, view } = useAccounts();
  const [asked, setAsked] = useState(false);
  const [staying, setStaying] = useState(false);
  useEffect(() => {
    const enough = () => setAsked(true);
    const timer = setTimeout(enough, PATIENCE);
    // In front of the app, the app has asked already. Asking again would only
    // put off the answer, and if the question failed because someone is leaving
    // the page, it would send a request that the browser reports as an error.
    void (chosen ? accounts.find(true) : accounts.finding).finally(enough);
    return () => clearTimeout(timer);
  }, [accounts, chosen]);

  const arrive = async () => {
    // A new device gets its log now, instead of showing Setup for a moment.
    await accounts.settled();
    if (page === "recover") go("account", "recovered", true);
    // It takes the place of the link, whose code is used up.
    else if (page === "join" && phone() && !isStandalone())
      go("install", undefined, true);
    else onDone();
  };

  if (page === "install") return <InstallGuide onDone={onDone} />;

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
  const app = hostApp();
  if (code && app && !staying)
    return (
      <Elsewhere
        app={app}
        onStay={view.passkeys ? () => setStaying(true) : undefined}
      />
    );
  if (!view.passkeys)
    return (
      <Alone
        title="This browser can’t use passkeys"
        text="Accounts need one. Open this page in Safari or Chrome, not inside another app."
      >
        {code && <CopyLink className="ui-primary" />}
        {onSkip ? (
          <div className="ac-actions">
            <NotNow onSkip={onSkip} />
          </div>
        ) : (
          <DeviceLogs onBackup={onBackup} />
        )}
      </Alone>
    );
  const screen = { onDone: arrive, onSkip, onBackup, own };
  if (page === "signin") return <SignIn {...screen} />;
  if (page === "create") return <Welcome {...screen} chosen={chosen} />;
  if (page === "recover")
    return <Recover code={code} onDone={arrive} onSkip={onSkip} />;
  return <Join code={code} onDone={arrive} onSkip={onSkip} />;
}

/** The address with the code in it, for a browser that can use it. */
function CopyLink({ className }: { className: string }) {
  const { error, run } = useTask();
  return (
    <div className="ac-actions">
      <CopyButton className={className} text={location.href} run={run}>
        Copy link
      </CopyButton>
      <Problem text={error} />
    </div>
  );
}

/**
 * A link that was tapped in a chat can open inside that app, where a passkey
 * may not work and nothing can go on the Home Screen. Better to find out now
 * than after making an account there.
 */
function Elsewhere({ app, onStay }: { app: string; onStay?: () => void }) {
  const browser = goodBrowser();
  return (
    <Alone
      title={`Open this in ${browser}`}
      text={`You’re inside ${app} now. ${browser} can keep your passkey and put Formline on your Home Screen.`}
    >
      <ol className="ac-steps">
        <li>Copy the link.</li>
        <li>Open {browser} and paste it into the address bar.</li>
      </ol>
      <CopyLink className="ui-primary" />
      {onStay && (
        <button className="ui-quiet ac-stay" onClick={onStay}>
          Continue here
        </button>
      )}
    </Alone>
  );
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
  code: HeldLink["code"];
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
      if (error instanceof AccountError && error.code === "code_invalid") {
        holdLink(null);
        setDead(true);
      }
      throw error;
    }
  };
  return { dead, use };
}

/** How long the name that belongs to a link may keep someone waiting. */
const INTRODUCTION = 3_000;

/** Undefined until it is known, null if nobody can say. */
function useName(
  ask: () => Promise<string | null>,
  use: (work: Promise<void>) => Promise<void>,
  code: string,
) {
  const [name, setName] = useState<string | null>();
  useEffect(() => {
    // A name that comes later would move the form under someone's thumb.
    const settle = (found: string | null) =>
      setName((now) => (now === undefined ? found : now));
    const timer = setTimeout(settle, INTRODUCTION, null);
    // Only a link that is no good matters. Without a name it works as well.
    void use(ask().then(settle)).catch(() => settle(null));
    return () => clearTimeout(timer);
  }, [code]);
  return name;
}

function Join({ code, onDone, onSkip }: Link) {
  const { accounts, view } = useAccounts();
  const { dead, use } = useLink();
  const { signedIn } = view.sync.link;
  const from = useName(() => accounts.invitedBy(code), use, code);
  // The same link again, from the chat it came in.
  if (dead && signedIn && onSkip)
    return (
      <Alone
        key="inside"
        announce
        title="You’re already in"
        text={`This invite can’t be used any more, and you’re signed in as ${signedIn.displayName}.`}
      >
        <div className="ac-actions">
          <button className="ui-primary" onClick={onSkip}>
            Open Formline
          </button>
          {phone() && !isStandalone() && (
            <button
              className="ui-secondary"
              onClick={() => go("install", undefined, true)}
            >
              Add to Home Screen
            </button>
          )}
        </div>
      </Alone>
    );
  if (dead)
    return (
      <DeadLink
        title="This invite doesn’t work"
        canCreate={view.signUp === "open"}
        onSkip={onSkip}
      />
    );
  if (from === undefined) return <Opening />;
  return (
    <Alone
      opening
      form
      title={from ? `${from} invited you to Formline` : "Join Formline"}
      text={
        from
          ? "Plan your training and log your workouts. All it takes is your name and a passkey."
          : "Use this invite to create your account."
      }
    >
      <CreateForm
        action="Create passkey and join"
        doing="Joining…"
        linked={{ page: "join", code }}
        warning={
          signedIn &&
          `You’re already signed in as ${signedIn.displayName}. This makes a separate account and signs you out of that one here.`
        }
        create={(name) => use(accounts.join(code, name))}
        onDone={onDone}
        onSkip={onSkip}
      />
    </Alone>
  );
}

function Recover({ code, onDone, onSkip }: Link) {
  const { accounts, view } = useAccounts();
  const { dead, use } = useLink();
  const { signedIn } = view.sync.link;
  const whose = useName(() => accounts.recovers(code), use, code);
  if (dead)
    return <DeadLink title="This recovery link doesn’t work" onSkip={onSkip} />;
  if (whose === undefined) return <Opening />;
  return (
    <Alone
      opening
      title={whose ? `Recover ${whose}’s account` : "Recover account"}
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
        linked={{ page: "recover", code }}
        warning={
          signedIn &&
          (signedIn.displayName === whose
            ? "You’re already signed in to this account here. This adds another passkey to it."
            : `You’re signed in as ${signedIn.displayName}. This signs you out of that account here.`)
        }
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
