import { exercise } from "../model";
import { directMuscles } from "../movements";
import {
  earlierEffort,
  performedContext,
  sameContext,
  type Context,
} from "../progression/context";
import type {
  Day,
  LoggedSet,
  Muscle,
  Session,
  Slot,
  State,
  Target,
} from "../model";

export const isDeload = (state: State) =>
  !state.skipDeload && state.pass > state.buildingPasses;

/** The deload of this block was begun, and ended before its last workout. */
export const deloadEndedEarly = (state: State) =>
  state.skipDeload &&
  state.history.some((s) => s.deload && s.blockId === state.blockId);

/**
 * The weeks of this block. A deload that was trained in is one of them, however
 * it ended. One that was skipped before it began is not.
 */
export const totalPasses = (state: State) =>
  state.buildingPasses + (state.skipDeload && !deloadEndedEarly(state) ? 0 : 1);

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export function muscleName(muscle: Muscle): string {
  const words = muscle.replaceAll("_", " ");
  return words[0].toUpperCase() + words.slice(1);
}

const numberFmt = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
export const number = (value: number) => numberFmt.format(value);

export function loadText(kg: number, exerciseId: string): string {
  // Bodyweight exercises log added weight, so zero means none was added.
  if (exercise(exerciseId).type !== "bodyweight") return `${number(kg)} kg`;
  return kg === 0 ? "Bodyweight" : `Bodyweight + ${number(kg)} kg`;
}

export function setText(set: LoggedSet, exerciseId: string): string {
  const counts = set.sides
    ? `${set.sides.left} L / ${set.sides.right} R`
    : set.reps;
  return `${loadText(set.kg, exerciseId)} × ${counts}`;
}

export function targetText(
  target: Target,
  exerciseId: string,
  compact = false,
): string {
  const load =
    target.kg === null ? "choose a weight" : loadText(target.kg, exerciseId);
  const side = exercise(exerciseId).isUnilateral ? " each side" : "";
  if (compact && target.kg === null)
    return `${target.sets} × ${target.reps} reps${side}`;
  return `${target.sets} × ${target.reps}${side}, ${load}`;
}

export const effortText = (target: Target) =>
  `Stop with ${target.rir} in reserve.`;

/**
 * When a workout was. One that is finished the next day still belongs to the
 * day it was started. Only one workout is ever open, so the log, which is in
 * the order they were finished, is in this order too.
 */
export const at = (session: Session) => session.startedAt;

// Built once. Each formats in UTC a moment shifted by the local offset, so the
// text always follows the device's current time zone, even if it changes while
// the app stays open.
const utc = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
const shortThisYear = utc({ day: "numeric", month: "short" });
const shortOtherYear = utc({ day: "numeric", month: "short", year: "numeric" });
const longThisYear = utc({ weekday: "long", day: "numeric", month: "long" });
const longOtherYear = utc({
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export function dateText(ms: number, long = false): string {
  const date = new Date(ms);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  const fmt = long
    ? thisYear
      ? longThisYear
      : longOtherYear
    : thisYear
      ? shortThisYear
      : shortOtherYear;
  return fmt.format(ms - date.getTimezoneOffset() * 60_000);
}

/** Whole calendar days between two moments, in local time. */
export function daysBetween(from: number, to: number): number {
  const day = (ms: number) => {
    const d = new Date(ms);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.round((day(to) - day(from)) / 86_400_000);
}

export const isLogged = (set: LoggedSet | "skip" | null): set is LoggedSet =>
  set !== null && set !== "skip";

export function sessionStats(session: Session) {
  let logged = 0;
  let planned = 0;
  const entries = session.entries;
  for (let i = 0; i < entries.length; i++) {
    const sets = entries[i]!.sets;
    planned += sets.length;
    for (let j = 0; j < sets.length; j++) if (isLogged(sets[j]!)) logged++;
  }
  const minutes = Math.round(
    ((session.finishedAt ?? session.startedAt) - session.startedAt) / 60_000,
  );
  return {
    logged,
    planned,
    // A workout left open overnight says nothing about training time.
    minutes: minutes >= 1 && minutes <= 240 ? minutes : null,
  };
}

/** Closed without logging anything. The day still counts as done. */
export const isSkipped = (session: Session) =>
  !session.entries.some((entry) => entry.sets.some(isLogged));

/** Longer than any training. After this a workout was left open, not paused. */
const LEFT_OPEN = 4 * 3_600_000;
export const wasLeftOpen = (session: Session, now: number) =>
  now - session.startedAt > LEFT_OPEN;

/** "today", "yesterday" or the date. */
export function dayText(ms: number, now = Date.now()): string {
  const days = daysBetween(ms, now);
  return days === 0 ? "today" : days === 1 ? "yesterday" : dateText(ms);
}

/** "Finished 31 Dec", for one that was not finished on the day it was started. */
export function finishedText(session: Session, long = false): string | null {
  const { startedAt, finishedAt } = session;
  if (finishedAt === null || !daysBetween(startedAt, finishedAt)) return null;
  return `${isSkipped(session) ? "Skipped" : "Finished"} ${dateText(finishedAt, long)}`;
}

/** The first mention on a screen says what a deload is. */
export const DELOAD = "Deload (lighter week)";

export interface Point {
  session: Session;
  sets: LoggedSet[];
  /** Heaviest complete set, with more reps breaking ties. */
  top: LoggedSet;
  /** Weight × reps across every logged set. */
  work: number;
}

function pointForSession(
  session: Session,
  exerciseId: string,
  unilateral?: boolean,
): Point | null {
  let sets: LoggedSet[] | null = null;
  const entries = session.entries;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    if (entry.slot.exerciseId !== exerciseId) continue;
    const raw = entry.sets;
    for (let j = 0; j < raw.length; j++) {
      const s = raw[j]!;
      if (isLogged(s)) {
        sets ??= [];
        sets.push(s);
      }
    }
  }
  if (!sets) return null;
  const isUnilateral = unilateral ?? exercise(exerciseId).isUnilateral;
  let top: LoggedSet | null = null;
  let work = 0;
  for (let i = 0; i < sets.length; i++) {
    const set = sets[i]!;
    if (
      !set.partial &&
      set.reps > 0 &&
      (!top || set.kg > top.kg || (set.kg === top.kg && set.reps > top.reps))
    ) {
      top = set;
    }
    const reps = set.sides
      ? set.sides.left + set.sides.right
      : isUnilateral && !set.partial
        ? 2 * set.reps
        : set.reps;
    work += set.kg * reps;
  }
  return top ? { session, sets, top, work } : null;
}

/** One point per workout in which this exercise was logged, oldest first. */
export function trend(history: Session[], exerciseId: string): Point[] {
  let unilateral: boolean | undefined;
  const out: Point[] = [];
  for (let i = 0; i < history.length; i++) {
    const point = pointForSession(history[i]!, exerciseId, unilateral);
    if (point) {
      unilateral ??= exercise(exerciseId).isUnilateral;
      out.push(point);
    }
  }
  return out;
}

/** Latest point for an exercise, scanning backwards so recent work is O(1). */
export function lastTrendPoint(
  history: Session[],
  exerciseId: string,
): Point | undefined {
  for (let i = history.length - 1; i >= 0; i--) {
    const point = pointForSession(history[i]!, exerciseId);
    if (point) return point;
  }
  return undefined;
}

/**
 * All exercise trends in one O(N) pass over history, ordered most-recent first
 * (by last session appearance, matching History's Exercises list).
 */
export function allTrends(
  history: Session[],
): { id: string; points: Point[] }[] {
  const byId = new Map<string, Point[]>();
  const lastSeen = new Map<string, number>();
  for (let i = 0; i < history.length; i++) {
    const session = history[i]!;
    const entries = session.entries;
    // Collect distinct exercise IDs in this session to avoid duplicating points
    // when an exercise appears in two slots of the same session.
    const seenHere = new Set<string>();
    for (let j = 0; j < entries.length; j++) {
      const id = entries[j]!.slot.exerciseId;
      lastSeen.set(id, i);
      if (seenHere.has(id)) continue;
      seenHere.add(id);
      const point = pointForSession(session, id);
      if (!point) continue;
      let list = byId.get(id);
      if (!list) byId.set(id, (list = []));
      list.push(point);
    }
  }
  // Order by most recent session appearance (matches [...history].reverse().flatMap(...)).
  const orderedIds = [...byId.keys()].sort((a, b) => {
    const diff = (lastSeen.get(b) ?? -1) - (lastSeen.get(a) ?? -1);
    if (diff !== 0) return diff;
    // Tie within the same session: preserve entry order in that session.
    const s = history[lastSeen.get(a)!]!;
    const ai = s.entries.findIndex((e) => e.slot.exerciseId === a);
    const bi = s.entries.findIndex((e) => e.slot.exerciseId === b);
    return ai - bi;
  });
  return orderedIds.map((id) => ({ id, points: byId.get(id)! }));
}

function singleIndex(session: Session, id: string): number {
  let found = -1;
  const entries = session.entries;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i]!.slot.exerciseId === id) {
      if (found >= 0) return -1;
      found = i;
    }
  }
  return found;
}

interface WorkCtx {
  sets: number;
  rir: number;
  performed: Context;
  effort: number | null;
}

function workContextOf(session: Session, id: string): WorkCtx | null {
  const index = singleIndex(session, id);
  if (index < 0) return null;
  const target = session.entries[index]!.target;
  return {
    sets: target.sets,
    rir: target.rir,
    performed: performedContext(session, index),
    effort: earlierEffort(session, index),
  };
}

function contextsMatch(a: WorkCtx | null, b: WorkCtx | null): boolean {
  if (!a || !b) return false;
  if (a.sets !== b.sets || a.rir !== b.rir) return false;
  if (!sameContext(a.performed, b.performed)) return false;
  return (
    a.effort === null || b.effort === null || Math.abs(a.effort - b.effort) < 2
  );
}

/** Compare logged workouts using the planned order as a proxy. Raw entries
 * stay visible even where a top-set delta would be misleading. */
export function sameWorkContext(a: Session, b: Session, id: string) {
  return contextsMatch(workContextOf(a, id), workContextOf(b, id));
}

/** Do not bridge a change of exercise order, even if it later changes back. */
export function comparisonRuns(points: Point[], id: string) {
  const runs: Point[][] = [];
  let headCtx: WorkCtx | null = null;
  let tailCtx: WorkCtx | null = null;
  for (let i = 0; i < points.length; i++) {
    const point = points[i]!;
    if (point.session.deload) continue;
    const ctx = workContextOf(point.session, id);
    const last = runs.at(-1);
    if (last && contextsMatch(headCtx, ctx) && contextsMatch(tailCtx, ctx)) {
      last.push(point);
      tailCtx = ctx;
    } else {
      runs.push([point]);
      headCtx = ctx;
      tailCtx = ctx;
    }
  }
  return runs;
}

/** Plain comparison of top sets. No strength estimate, no judgement. */
export function change(before: LoggedSet, after: LoggedSet): string {
  const signed = (n: number) => `${n > 0 ? "+" : "−"}${number(Math.abs(n))}`;
  const kg = after.kg - before.kg;
  const reps = after.reps - before.reps;
  const parts = [];
  if (kg) parts.push(`${signed(kg)} kg`);
  if (reps)
    parts.push(`${signed(reps)} ${Math.abs(reps) === 1 ? "rep" : "reps"}`);
  return parts.join(", ") || "Same top set";
}

/** The last normal workout with this exercise before the given one. */
export function previousPoint(
  history: Session[],
  session: Session,
  exerciseId: string,
): Point | undefined {
  const index = history.findIndex((item) => item.id === session.id);
  const start = index < 0 ? history.length - 1 : index - 1;
  for (let i = start; i >= 0; i--) {
    const s = history[i]!;
    if (s.deload) continue;
    const point = pointForSession(s, exerciseId);
    if (point) return point;
  }
  return undefined;
}

/** State as it will be the next time this day comes up, or null at block end. */
export function whenNext(state: State, day: Day): State | null {
  if (state.blockComplete) return null;
  const pass = state.pass + (state.doneDayIds.includes(day.id) ? 1 : 0);
  return pass > totalPasses(state) ? null : { ...state, pass };
}

/** `chosen` counts a week that someone built as the builder and its notes do. */
export function setsPerMuscle(
  days: Day[],
  chosen = false,
): Map<Muscle, number> {
  const sets = new Map<Muscle, number>();
  for (const day of days)
    for (const { exerciseId, sets: count } of day.slots)
      for (const muscle of chosen
        ? directMuscles(exerciseId)
        : [exercise(exerciseId).muscleGroup])
        sets.set(muscle, (sets.get(muscle) ?? 0) + count);
  return sets;
}

export const daySets = (slots: Slot[]) =>
  slots.reduce((sum, slot) => sum + slot.sets, 0);

export function message(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Something unexpected went wrong.";
}

/** A schedule is a planning preference. Logs always follow the queue. */
export const weekdayName = (day: number) =>
  [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ][day];

/** Recent elapsed minutes only for the very same work. Never infer pace
 * from an open, incomplete, interrupted, unusually variable or lighter day. */
export function usualMinutes(day: Day, history: Session[]) {
  const times: number[] = [];
  for (let i = history.length - 1; i >= 0 && times.length < 5; i--) {
    const s = history[i]!;
    if (s.dayId !== day.id || s.deload || s.finishedAt == null) continue;
    if (
      s.entries.length !== day.slots.length ||
      s.entries.some((entry, index) => {
        const slot = day.slots[index]!;
        return (
          slot.exerciseId !== entry.slot.exerciseId ||
          slot.id !== entry.slot.id ||
          slot.sets !== entry.target.sets ||
          slot.sets !== entry.sets.length ||
          entry.sets.some(
            (set) =>
              !isLogged(set) ||
              set.partial ||
              !set.reps ||
              set.stop === "interrupted" ||
              set.stop === "discomfort",
          )
        );
      })
    )
      continue;
    const { minutes } = sessionStats(s);
    if (minutes !== null) times.push(minutes);
  }
  if (times.length < 3) return null;
  times.sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const median = Math.round((times[mid]! + times[times.length - 1 - mid]!) / 2);
  if (times.at(-1)! - times[0]! > median / 3) return null;
  return { minutes: median, samples: times.length };
}
