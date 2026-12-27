import type { Outcome } from "./run";

/** When the next run is due. Pure, so the rules can be tested without waiting. */
export interface Schedule {
  /** Nothing may start before this, whoever asks. From Retry-After. */
  notBefore: number;
  /** Failures in a row, for the growing wait. */
  failures: number;
  /** A mistake in the app. Only a new launch tries again. */
  stopped: boolean;
  /** When the next run should start, or null if nothing is planned. */
  dueAt: number | null;
}

export const NEW_SCHEDULE: Schedule = {
  notBefore: 0,
  failures: 0,
  stopped: false,
  dueAt: null,
};

const SECOND = 1000;
const MINUTE = 60 * SECOND;
export const QUIET = 30 * SECOND;
export const BETWEEN_UPLOADS = 2 * MINUTE;
const LONGEST_WAIT = 60 * MINUTE;
const BUSY_WAIT = 5 * MINUTE;

export type Cause =
  /** Launch, back online, a sign-in, a finished workout or "Back up now". */
  "now" | "visible" | "save";

export function request(
  schedule: Schedule,
  cause: Cause,
  now: number,
  lastUploadAt: number | null,
  dirty: boolean,
): Schedule {
  if (schedule.stopped) return schedule;
  // A clock that was set back must not hold uploads up.
  const lastUpload = Math.min(lastUploadAt ?? -Infinity, now);
  const spaced = lastUpload + BETWEEN_UPLOADS;
  let dueAt: number;
  if (cause === "now") dueAt = now;
  else if (cause === "visible") dueAt = dirty ? Math.max(now, spaced) : now;
  else {
    dueAt = Math.max(now + QUIET, spaced);
    // Saving again does not bring a wait after a failure forward.
    if (schedule.failures && schedule.dueAt !== null)
      dueAt = Math.max(dueAt, schedule.dueAt);
  }
  return { ...schedule, dueAt: Math.max(dueAt, schedule.notBefore) };
}

/** `random` is from 0 to 1, and keeps devices from coming back all at once. */
export function afterRun(
  schedule: Schedule,
  outcome: Outcome,
  now: number,
  random: number,
): Schedule {
  const calm = { ...schedule, failures: 0, dueAt: null };
  switch (outcome.kind) {
    case "more":
      return { ...calm, dueAt: now + BETWEEN_UPLOADS };
    case "busy":
      return { ...calm, dueAt: now + BUSY_WAIT };
    case "elsewhere":
      return { ...schedule, dueAt: now + MINUTE };
    case "wait": {
      const until = now + outcome.seconds * SECOND + (1 + random * 4) * SECOND;
      return { ...schedule, notBefore: until, dueAt: until };
    }
    case "unreachable":
    case "failing": {
      const wait = Math.min(MINUTE * 2 ** schedule.failures, LONGEST_WAIT);
      return {
        ...schedule,
        failures: schedule.failures + 1,
        dueAt: now + wait,
      };
    }
    case "broken":
      return { ...calm, stopped: true };
    default:
      return calm;
  }
}
