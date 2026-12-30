/** When to look for a new version, and when to open it. No browser here. */

const MINUTE = 60_000;
/** Coming back to the app asks at most this often. */
export const CHECK_GAP = 3 * MINUTE;
/** An app that stays on screen asks this often. */
export const CHECK_EVERY = 15 * MINUTE;
/** Without a touch, key or scroll for this long, nobody is reading. */
export const IDLE = MINUTE;
/** After coming back, a version that is ready this soon opens by itself. */
export const ARRIVAL = 10_000;

/** A clock that was set back must not stop the checks. */
export const due = (now: number, last: number, gap: number) =>
  now - last >= gap || now < last;

/** Screens that only show the saved log. Settings has files and passkeys. */
const RESTING = [
  "today",
  "history",
  "exercises",
  "exercise",
  "session",
  "summary",
  "plan",
];

export interface Moment {
  page: string;
  /** The log is open, and nothing stands in front of its screens. */
  ready: boolean;
  /** Including one that was left open for a look at another screen. */
  workout: boolean;
  /** A dialog, a text field in use, or a message such as an undo. */
  occupied: boolean;
  /** An account being made, or a question about which log to keep. */
  account: boolean;
  /** A save or a sync on its way. */
  writing: boolean;
}

/** Whether a reload would lose and interrupt nothing. */
export const safeToReload = (moment: Moment) =>
  moment.ready &&
  RESTING.includes(moment.page) &&
  !moment.workout &&
  !moment.occupied &&
  !moment.account &&
  !moment.writing;

export interface Presence {
  /** When the app was opened or last came back into view. */
  returned: number;
  /** The last touch, key or scroll. */
  touched: number;
  /** The person chose Later since coming back. */
  later: Later;
}

/**
 * What Later has come to, until the app comes back into view.
 * - `pause`: quiet until a workout is finished.
 * - `again`: offered once more at that summary, and from there on.
 * - `return`: Later was the answer to that as well, or was said there.
 */
export type Later = false | "pause" | "again" | "return";

export const putOff = (later: Later, page: string): Later =>
  later === "again" || page === "summary" ? "return" : "pause";

/** What to do about a version that is ready, on a screen that is in view. */
export function decide(
  now: number,
  { returned, touched, later }: Presence,
  tried: boolean,
  moment: Moment,
): "open" | "ask" | "wait" {
  // Whoever put it off decides, so it does not open by itself after that.
  if (later === "again" || (later === "pause" && moment.page === "summary"))
    return "ask";
  if (later) return "wait";
  if (tried) return "ask";
  const arriving = touched <= returned && now - returned < ARRIVAL;
  const idle = now - Math.max(returned, touched) >= IDLE;
  if ((arriving || idle) && safeToReload(moment)) return "open";
  // Coming back starts a sync, which is usually over in a moment.
  return arriving && safeToReload({ ...moment, writing: false })
    ? "wait"
    : "ask";
}
