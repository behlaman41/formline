import { useContext } from "react";
import { go, useRoute } from "../app/route";
import "./account.css";
import type { AccountsView } from "./client";
import { DecidingContext, useAccounts } from "./context";
import { NoticeBar } from "./parts";
import { eventText } from "./words";

const ASK = "Ask the admin for an invite link.";
const BARRED = {
  browser:
    "Your training isn’t being backed up. This browser can’t use passkeys, so open Formline in Safari or Chrome.",
  closed: `Your training isn’t being backed up. New accounts are closed. ${ASK}`,
  full: `Your training isn’t being backed up. This Formline is full. ${ASK}`,
};
const barredBy = ({ passkeys, signUp }: AccountsView) =>
  !passkeys ? "browser" : signUp === "full" ? "full" : "closed";

export function AccountNotice() {
  const { accounts, view, decide } = useAccounts();
  const deciding = useContext(DecidingContext);
  const inSettings = useRoute().page === "settings";
  // Not a button to where someone already is.
  const settings = !inSettings && (
    <button onClick={() => go("settings")}>Open Settings</button>
  );
  const { link, outcome } = view.sync;
  if (view.available === false) return null;
  const paused = link.paused?.kind;
  // Settings asks the same in its own place.
  if ((paused === "ask" || paused === "claim") && !inSettings)
    return (
      <NoticeBar
        tone="attention"
        // The sheet asks what this says. It keeps its room meanwhile.
        hidden={deciding}
        text={
          paused === "claim"
            ? "This training isn’t being backed up yet."
            : "Backup is on hold. Choose which log to keep."
        }
      >
        <button onClick={decide}>Choose</button>
      </NoticeBar>
    );
  // On every launch until they sign in. The app stays open meanwhile.
  if (!link.signedIn && link.endedByServer)
    return (
      <NoticeBar
        tone="attention"
        text="You’ve been signed out. Your training isn’t being backed up."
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
          settings
        )}
      </NoticeBar>
    );
  const event = accounts.unseenEvents().find((item) => eventText(item));
  if (link.signedIn && event)
    return (
      <NoticeBar tone="problem" text={`${eventText(event)}. Wasn’t you?`}>
        <button aria-label="Check account" onClick={() => go("account")}>
          Check
        </button>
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
        ? "Backup is on hold until Formline updates. Close all its windows and open it again."
        : outcome?.kind === "broken"
          ? "Backing up failed. Close Formline and open it again."
          : null;
  if (stuck)
    return (
      <NoticeBar tone="attention" text={stuck}>
        {settings}
      </NoticeBar>
    );
  return null;
}
