import { Component, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Question } from "../app/context";
import { go } from "../app/route";
import "./account.css";
import type { Accounts, AccountsView } from "./client";
import { AccountsContext, useAccounts } from "./context";
import { NoticeBar } from "./parts";
import { SyncPrompt } from "./SyncPrompt";
import { eventText } from "./words";

/**
 * Gives the app its accounts, and shows the two things that come unasked: that
 * sync needs an answer, and that something happened to the account.
 */
export function AccountLayer({
  accounts,
  ask,
  quiet,
  children,
}: {
  accounts: Accounts;
  ask: (question: Question) => void;
  /** Not during a workout, in an editor, or beside a more urgent message. */
  quiet: boolean;
  children: ReactNode;
}) {
  const [deciding, setDeciding] = useState(false);
  const context = useMemo(
    () => ({ accounts, ask, decide: () => setDeciding(true) }),
    [accounts, ask],
  );
  return (
    <AccountsContext.Provider value={context}>
      <Optional>{!quiet && <Notice />}</Optional>
      {children}
      <Optional>
        <Prompt quiet={quiet} open={deciding} setOpen={setDeciding} />
      </Optional>
    </AccountsContext.Provider>
  );
}

/** A fault in these must not take the training log off the screen. */
class Optional extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Prompt({
  quiet,
  open,
  setOpen,
}: {
  quiet: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const { view } = useAccounts();
  const { paused } = view.sync.link;
  const question =
    paused?.kind === "ask"
      ? paused.remote.revision
      : paused?.kind === "account"
        ? paused.account.id
        : paused?.kind === "claim"
          ? `claim ${paused.account.id}`
          : null;
  // Each question opens by itself once. After that it waits in the notice.
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (question === null) {
      seen.current = null;
      setOpen(false);
    } else if (!quiet && seen.current !== question) {
      seen.current = question;
      setOpen(true);
    }
  }, [question, quiet, setOpen]);
  return open && question !== null && !quiet ? (
    <SyncPrompt onClose={() => setOpen(false)} />
  ) : null;
}

const ASK = "Ask the person who runs this Formline for an invite link.";
const BARRED = {
  browser:
    "Your training isn’t being backed up, because this browser can’t use passkeys. Open Formline in Safari or Chrome to sign in.",
  closed: `Your training isn’t being backed up, and new accounts are closed. ${ASK}`,
  full: `Your training isn’t being backed up, and this Formline is full. ${ASK}`,
};
const barredBy = ({ passkeys, signUp }: AccountsView) =>
  !passkeys ? "browser" : signUp === "full" ? "full" : "closed";

function Notice() {
  const { accounts, view, decide } = useAccounts();
  const { link, outcome } = view.sync;
  if (view.available === false) return null;
  const paused = link.paused?.kind;
  if (paused === "ask" || paused === "account" || paused === "claim")
    return (
      <NoticeBar
        tone="attention"
        text={
          paused === "claim"
            ? "The training on this device isn’t being backed up yet."
            : "Backing up is on hold until you choose which log to keep."
        }
      >
        <button
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            decide();
          }}
        >
          Choose
        </button>
      </NoticeBar>
    );
  // On every launch until they sign in. The app stays open meanwhile.
  if (!link.signedIn && link.endedByServer)
    return (
      <NoticeBar
        tone="attention"
        text="You’ve been signed out, so your training isn’t being backed up."
      >
        <button onClick={() => go("signin")}>Sign in</button>
      </NoticeBar>
    );
  // The training log stays open, because nobody new can get in from here.
  if (accounts.getGate() === "barred")
    return (
      <NoticeBar tone="attention" text={BARRED[barredBy(view)]}>
        {view.passkeys ? (
          <button onClick={() => go("signin")}>Sign in</button>
        ) : (
          <button onClick={() => go("settings")}>Open Settings</button>
        )}
      </NoticeBar>
    );
  const event = accounts.unseenEvents().find((item) => eventText(item));
  if (link.signedIn && event)
    return (
      <NoticeBar
        tone="problem"
        text={`${eventText(event)}. If this wasn’t you, check your account.`}
      >
        <button onClick={() => go("account")}>Check account</button>
        <button onClick={() => void accounts.sawEvents().catch(() => {})}>
          OK
        </button>
      </NoticeBar>
    );
  // Nothing is backed up in these, and waiting does not help.
  const stuck = !link.signedIn
    ? null
    : paused === "too_large"
      ? "Your log is too big to back up. Export a backup in Settings."
      : paused === "update_needed"
        ? "Backing up is on hold until Formline updates. Close all its windows and open it again."
        : outcome?.kind === "broken"
          ? "Backing up failed. Close Formline and open it again."
          : null;
  if (stuck)
    return (
      <NoticeBar tone="attention" text={stuck}>
        <button onClick={() => go("settings")}>Open Settings</button>
      </NoticeBar>
    );
  return null;
}
