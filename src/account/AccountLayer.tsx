import { Component, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Question } from "../app/context";
import { loadable } from "../app/loadable";
import type { Accounts } from "./client";
import { AccountsContext, useAccounts } from "./context";

const AccountNotice = loadable(
  () => import("./AccountNotice").then((m) => ({ default: m.AccountNotice })),
  { inline: true },
);
const SyncPrompt = loadable(
  () => import("./SyncPrompt").then((m) => ({ default: m.SyncPrompt })),
  { inline: true },
);

/**
 * Gives the app its accounts, and asks the one thing that comes unasked: which
 * log to keep when sync needs an answer.
 */
export function AccountLayer({
  accounts,
  ask,
  quiet,
  children,
}: {
  accounts: Accounts;
  ask: (question: Question) => void;
  /** Not during a workout, at its summary, in an editor, or beside a more urgent message. */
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
      {children}
      <Optional>
        <Prompt quiet={quiet} open={deciding} setOpen={setDeciding} />
      </Optional>
    </AccountsContext.Provider>
  );
}

/** What happened to the account, for the shell's row of notices. */
export const AccountNotices = ({ quiet }: { quiet: boolean }) => (
  <Optional>{!quiet && <NoticeGate />}</Optional>
);

/** Avoids loading account notice UI & CSS unless there is something to show. */
function NoticeGate() {
  const { accounts, view } = useAccounts();
  if (view.available === false) return null;
  const { link, outcome } = view.sync;
  const paused = link.paused?.kind;
  const needsNotice =
    paused === "ask" ||
    paused === "account" ||
    paused === "claim" ||
    (!link.signedIn && link.endedByServer) ||
    accounts.getGate() === "barred" ||
    (link.signedIn &&
      (accounts.unseenEvents().length > 0 ||
        paused === "too_large" ||
        paused === "update_needed" ||
        outcome?.kind === "broken"));
  if (!needsNotice) return null;
  return <AccountNotice />;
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
