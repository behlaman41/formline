import { dateText, plural } from "../app/data";
import type { State } from "../model";
import type { SecurityEvent } from "../sync/answers";
import type { SyncView } from "../sync/engine";

/** Everything sync and accounts say that depends on a state. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const clock = (ms: number) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(ms);

export function ago(ms: number, now: number): string {
  const passed = now - ms;
  if (passed < MINUTE) return "just now";
  if (passed < HOUR) return `${Math.floor(passed / MINUTE)} min ago`;
  if (passed < 24 * HOUR)
    return `${plural(Math.floor(passed / HOUR), "hour")} ago`;
  return `on ${dateText(ms)}`;
}

/** Breaks after the dot, not before it: "iPhone · / Safari". */
export const deviceName = (label: string) =>
  label.replaceAll(" · ", "\u00a0· ");

export const moment = (ms: number) => `${dateText(ms)}, ${clock(ms)}`;

export interface Status {
  tone: "good" | "waiting" | "attention";
  text: string;
}

/** Then there is nothing to do about it either. */
export const NOTHING_YET = "Nothing to back up yet";

export function syncStatus(
  { link, dirty, empty, running, outcome }: SyncView,
  online: boolean,
  now: number,
): Status {
  const waiting = (text: string): Status => ({ tone: "waiting", text });
  const attention = (text: string): Status => ({ tone: "attention", text });
  if (!link.signedIn) return attention("Signed out. Not backing up");
  switch (link.paused?.kind) {
    case "ask":
    case "account":
    case "claim":
      return attention("Needs your attention");
    case "update_needed":
      return attention("Needs your attention. Update Formline to carry on");
    case "too_large":
      return attention("Needs your attention. Your log is too big to back up");
  }
  if (outcome?.kind === "broken")
    return attention("Backing up failed. Close Formline and open it again");
  if (outcome?.kind === "unreadable")
    return attention(
      "Needs your attention. Your log on this device is damaged",
    );
  if (running) return waiting(dirty ? "Backing up…" : "Checking…");
  if (!dirty && outcome?.kind === "busy")
    return waiting(
      "Your account has something newer. It opens when you’re done here",
    );
  if (dirty && !empty) {
    if (!online) return waiting("Waiting to back up, you’re offline");
    if (outcome?.kind === "unreachable")
      return waiting("Waiting to back up, the server isn’t answering");
    if (outcome?.kind === "failing" || outcome?.kind === "wait")
      return waiting("Waiting to back up, the server is busy");
    if (outcome?.kind === "elsewhere")
      return waiting(
        "Waiting to back up. Formline is busy in another window. Close it if this stays",
      );
    return waiting("Waiting to back up");
  }
  if (link.lastSyncAt !== null && !dirty)
    return { tone: "good", text: `Backed up ${ago(link.lastSyncAt, now)}` };
  return waiting(NOTHING_YET);
}

/** One side of a choice: "12 workouts, the latest on 3 Jan". */
export function logSummary(state: State | null): string {
  if (!state) return "Empty";
  const last = state.history.at(-1);
  const workouts = last
    ? `${plural(state.history.length, "workout")}, the latest on ${dateText(last.startedAt)}`
    : "No finished workouts";
  return `${workouts}${state.active ? ", and one in progress" : ""}`;
}

export function eventText({ type, by, passkeyName }: SecurityEvent) {
  const who =
    by === "admin"
      ? " by the admin"
      : by === "operator"
        ? " by the person who runs the server"
        : "";
  switch (type) {
    case "recovery_link_created":
      return `A recovery link was made for your account${who}`;
    case "recovery_link_used":
      return "A recovery link was used to get into your account";
    case "passkey_added":
      return passkeyName
        ? `The passkey “${passkeyName}” was added`
        : "A passkey was added";
    case "passkey_removed":
      return `A passkey was removed${who}`;
    case "admin_granted":
      return "You were made an admin";
    default:
      return null;
  }
}

/** What becomes of the log on this device once nobody is signed in. */
export function signOutText(
  { link, dirty, empty, fromBefore }: SyncView,
  active: boolean,
): string {
  const whole = active ? ", with the workout in progress" : "";
  if (fromBefore)
    return `The log on this device was here before you signed in, and it isn’t in your account. It stays on this device${whole}, and anyone who uses the device can open it.`;
  // It was here first, and then something was added under the account.
  const mixed = link.before !== null;
  const text = mixed
    ? `The log on this device is put away${whole}, also what was here before you signed in, because you added to it with your account. You’ll need a connection and your passkey to open it again.`
    : `Your training stays on this device${whole}, and you’ll need a connection and your passkey to open it again.`;
  if (link.paused?.kind === "ask" || link.paused?.kind === "claim")
    return `${text} It isn’t backed up until you sign in here again and choose which log to keep.`;
  if (!dirty || empty) return text;
  return `${text} ${mixed ? "It isn’t backed up yet." : "Your latest changes aren’t backed up yet. They will be when you sign in here again."}`;
}
