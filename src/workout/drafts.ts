import type { Entry, Session } from "../model";
import {
  draftFor,
  fellShort,
  formatNumber,
  isLogged,
  limitOf,
  parseKg,
  parseReps,
  type Draft,
  type Limit,
} from "./logic";

/**
 * What was typed for a set that is not logged yet, kept on this device so that
 * it outlives the app being closed. It lives outside the session, so it never
 * counts as logged work and never reaches a backup or an account. One place is
 * enough: only the open workout has entries in progress.
 */
const KEY = "formline-workout-draft";

/** Only the fields someone touched. The rest keep following the suggestion. */
export interface Typed extends Partial<Draft> {
  /** The limit that was on screen at the time. */
  limit: Limit | null;
}
/** By slot and set, as `slot:0`. */
export type Drafts = Record<string, Typed>;

/** Starting the same day again gives the same id, so the time is part of it. */
const same = (a?: Session | null, b?: Session | null) =>
  !!a && !!b && a.id === b.id && a.startedAt === b.startedAt;

/** Each one names its exercise, so it can never show on another. */
interface Stored {
  session: [id: string, startedAt: number];
  drafts: Record<string, Typed & { exercise: string }>;
  /** The same for exercises that were swapped away, as `slot:0:exercise`. */
  aside?: Record<string, Typed & { exercise: string }>;
}

/**
 * What someone typed stands, whatever the suggestion has become since. Only a
 * limit that is stricter than the one they saw comes first: they did not choose
 * to go past that one. Going past a limit that was on screen is their choice.
 */
export function withinLimit(typed: Typed, limit: Limit | null): Typed {
  if (!limit) return typed;
  const held = { ...typed };
  const { kg, reps } = limit;
  if (kg !== null && kg < (typed.limit?.kg ?? Infinity))
    if ((parseKg(typed.kg ?? "") ?? 0) > kg) held.kg = formatNumber(kg);
  if (reps < (typed.limit?.reps ?? Infinity))
    for (const field of ["reps", "left", "right"] as const)
      if ((parseReps(typed[field] ?? "") ?? 0) > reps)
        held[field] = String(reps);
  return held;
}

/** What the editor shows for a set: the suggestion, under what was typed. */
export function filledFor(entry: Entry, index: number, typed?: Typed): Draft {
  const base = draftFor(entry, index);
  if (!typed) return base;
  const { limit: _, ...own } = withinLimit(typed, limitOf(entry));
  return { ...base, ...own };
}

function isTyped(value: unknown): value is Typed {
  if (typeof value !== "object" || value === null) return false;
  const { kg, reps, left, right, side, rir, limit } = value as Record<
    string,
    unknown
  >;
  const seen = limit as Limit | null | undefined;
  return (
    [kg, reps, left, right].every(
      (text) => text === undefined || typeof text === "string",
    ) &&
    [undefined, "both", "one", "unequal"].includes(side as string) &&
    (rir === undefined || rir === null || typeof rir === "number") &&
    (seen === null ||
      (typeof seen === "object" &&
        typeof seen.reps === "number" &&
        (seen.kg === null || typeof seen.kg === "number")))
  );
}

// Storage can be blocked or full. Entries then last only while on screen.
export function clearDrafts(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

const NONE: Stored["drafts"] = {};
/** What is stored for this very workout. */
function read(session: Session): Pick<Stored, "drafts" | "aside"> {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Stored;
    const [id, startedAt] = stored.session;
    if (id === session.id && startedAt === session.startedAt)
      return { drafts: stored.drafts ?? NONE, aside: stored.aside };
  } catch {}
  return { drafts: NONE };
}

/** Edits to a logged set are not kept, so the log is never misleading. */
function write(
  session: Session,
  drafts: Drafts,
  aside = read(session).aside,
): void {
  const kept: Stored["drafts"] = {};
  for (const { slot, sets } of session.entries)
    sets.forEach((set, i) => {
      const typed = drafts[`${slot.id}:${i}`];
      if (set === null && typed)
        kept[`${slot.id}:${i}`] = { ...typed, exercise: slot.exerciseId };
    });
  const more = aside && Object.keys(aside).length > 0;
  if (!Object.keys(kept).length && !more) return clearDrafts();
  try {
    const stored: Stored = {
      session: [session.id, session.startedAt],
      drafts: kept,
      ...(more && { aside }),
    };
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // An older copy must not come back in place of what was just typed.
    clearDrafts();
  }
}

/** Only for sets of this very workout that are open, with the same exercise. */
export function loadDrafts(session: Session): Drafts {
  const found: Drafts = {};
  const { drafts } = read(session);
  for (const { slot, sets } of session.entries)
    sets.forEach((set, i) => {
      const { exercise, ...typed } = drafts[`${slot.id}:${i}`] ?? {};
      if (set === null && exercise === slot.exerciseId && isTyped(typed))
        found[`${slot.id}:${i}`] = typed;
    });
  return found;
}

/**
 * After a swap. What was typed stays with its exercise: it waits aside while
 * another one has the slot, and is there again when an undo or a second swap
 * brings the first one back.
 */
function setAside(session: Session): void {
  const { drafts, aside } = read(session);
  const waiting: Stored["drafts"] = { ...aside };
  for (const [key, typed] of Object.entries(drafts))
    waiting[`${key}:${typed.exercise}`] = typed;
  const back: Drafts = {};
  for (const { slot, sets } of session.entries)
    sets.forEach((_, i) => {
      const key = `${slot.id}:${i}`;
      const { exercise, ...typed } = waiting[`${key}:${slot.exerciseId}`] ?? {};
      delete waiting[`${key}:${slot.exerciseId}`];
      if (exercise && isTyped(typed)) back[key] = typed;
    });
  write(session, back, waiting);
}

/**
 * Stores what changed here since `before`, and nothing else. The same workout
 * in another window keeps what was typed there.
 */
export function saveDrafts(
  session: Session,
  drafts: Drafts,
  before: Drafts,
): void {
  const kept = loadDrafts(session);
  for (const key of Object.keys({ ...before, ...drafts })) {
    if (drafts[key] === before[key]) continue;
    if (drafts[key]) kept[key] = drafts[key];
    else delete kept[key];
  }
  write(session, kept);
}

/**
 * The last change to a set, so that someone who leaves the workout and comes
 * straight back can still undo it. Only for this launch, and only while the
 * sets are exactly as that change left them. `T` belongs to the screen.
 */
let last: { of: Session; undo: unknown } | null = null;
export function keepUndo<T>(session: Session, undo: T | null): void {
  last = undo && { of: session, undo };
}
export function keptUndo<T>(session: Session): T | null {
  const found =
    last &&
    same(last.of, session) &&
    JSON.stringify(last.of.entries) === JSON.stringify(session.entries);
  return found ? (last!.undo as T) : null;
}

/** Taken away with a workout, until the app closes. Its undo gives it back. */
let discarded: { from: Session; drafts: Drafts } | null = null;

/**
 * Follows every change to the open workout. After a swap or its undo, entries
 * typed for other exercises stay. A load typed for one exercise must never
 * appear on the one that takes its place, and comes back with its own.
 */
export function carryDrafts(before: Session | null, after: Session | null) {
  if (!same(before, after)) last = null;
  if (before && !same(before, after)) {
    discarded = { from: before, drafts: loadDrafts(before) };
    clearDrafts();
    saveQuestion(before, null);
  }
  if (!after) return;
  if (!before || !same(before, after)) {
    if (discarded && same(discarded.from, after))
      write(after, discarded.drafts);
    discarded = null;
    return;
  }
  const was = new Map(
    before.entries.map((e) => [e.slot.id, e.slot.exerciseId]),
  );
  if (after.entries.some((e) => was.get(e.slot.id) !== e.slot.exerciseId)) {
    last = null;
    setAside(after);
  }
}

/** For when the log is no longer on screen for the person whose it is. */
export function forgetWorkout(): void {
  discarded = null;
  last = null;
  clearDrafts();
  try {
    localStorage.removeItem(ASKED);
  } catch {}
}

/**
 * Asked after a short set. The phone may close the app at that moment, which
 * takes everything kept for the tab with it, so this waits on the device. It
 * names one set and goes once the question is closed.
 */
export interface Question {
  entry: number;
  set: number;
}
const ASKED = "formline-workout-question";

/** The set as it was when it was asked about. Any change answers for itself. */
const about = (session: Session, { entry, set }: Question): string =>
  JSON.stringify([
    session.id,
    session.startedAt,
    session.entries[entry]?.slot.id,
    session.entries[entry]?.sets[set],
  ]);

export function saveQuestion(session: Session, asked: Question | null): void {
  try {
    if (asked)
      localStorage.setItem(
        ASKED,
        JSON.stringify({
          about: about(session, asked),
          entry: asked.entry,
          set: asked.set,
        }),
      );
    else localStorage.removeItem(ASKED);
  } catch {}
}

/** Only while the set is still there and nobody has answered. */
export function loadQuestion(session: Session): Question | null {
  try {
    const saved = JSON.parse(localStorage.getItem(ASKED) ?? "null");
    const { entry, set } = saved as Question;
    if (saved.about !== about(session, { entry, set })) return null;
    const at = session.entries[entry];
    const logged = at?.sets[set];
    return isLogged(logged) && fellShort(at, logged) && !logged.stop
      ? { entry, set }
      : null;
  } catch {
    return null;
  }
}
