import { go } from "../app/route";
import "./account.css";
import type { AccountsView } from "./client";
import { useAccounts } from "./context";
import { NoticeBar } from "./parts";
import { eventText } from "./words";

const ASK = "Ask the person who runs this Formline for an invite link.";
const BARRED = {
  browser:
    "Your training isn’t being backed up, because this browser can’t use passkeys. Open Formline in Safari or Chrome to sign in.",
  closed: `Your training isn’t being backed up, and new accounts are closed. ${ASK}`,
  full: `Your training isn’t being backed up, and this Formline is full. ${ASK}`,
};
const barredBy = ({ passkeys, signUp }: AccountsView) =>
  !passkeys ? "browser" : signUp === "full" ? "full" : "closed";

export function AccountNotice() {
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
