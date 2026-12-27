import { exercise } from "../model";
import { comparablePlaces, performedContext } from "../progression/context";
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

export const totalPasses = (state: State) =>
  state.buildingPasses + (state.skipDeload ? 0 : 1);

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export function muscleName(muscle: Muscle): string {
  const words = muscle.replaceAll("_", " ");
  return words[0].toUpperCase() + words.slice(1);
}

export const number = (value: number) =>
  new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(value);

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

export const at = (session: Session) => session.finishedAt ?? session.startedAt;

export function dateText(ms: number, long = false): string {
  const thisYear = new Date(ms).getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat("en-GB", {
    weekday: long ? "long" : undefined,
    day: "numeric",
    month: long ? "long" : "short",
    year: thisYear ? undefined : "numeric",
  }).format(ms);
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
  const sets = session.entries.flatMap((entry) => entry.sets);
  const minutes = Math.round((at(session) - session.startedAt) / 60_000);
  return {
    logged: sets.filter(isLogged).length,
    planned: sets.length,
    // A workout left open overnight says nothing about training time.
    minutes: minutes >= 1 && minutes <= 240 ? minutes : null,
  };
}

export interface Point {
  session: Session;
  sets: LoggedSet[];
  /** Heaviest complete set, with more reps breaking ties. */
  top: LoggedSet;
  /** Weight × reps across every logged set. */
  work: number;
}

/** One point per workout in which this exercise was logged, oldest first. */
export function trend(history: Session[], exerciseId: string): Point[] {
  return history.flatMap((session) => {
    const sets = session.entries
      .filter((entry) => entry.slot.exerciseId === exerciseId)
      .flatMap((entry) => entry.sets.filter(isLogged));
    const whole = sets.filter((set) => !set.partial && set.reps > 0);
    if (!whole.length) return [];
    const top = whole.reduce((best, set) =>
      set.kg > best.kg || (set.kg === best.kg && set.reps > best.reps)
        ? set
        : best,
    );
    const unilateral = exercise(exerciseId).isUnilateral;
    const work = sets.reduce((sum, set) => {
      const reps = set.sides
        ? set.sides.left + set.sides.right
        : unilateral && !set.partial
          ? 2 * set.reps
          : set.reps;
      return sum + set.kg * reps;
    }, 0);
    return [{ session, sets, top, work }];
  });
}

/** Compare logged workouts using the planned order as a proxy. Raw entries
 * stay visible even where a top-set delta would be misleading. */
export function sameWorkContext(a: Session, b: Session, id: string) {
  const place = (session: Session) => {
    const indices = session.entries.flatMap((entry, index) =>
      entry.slot.exerciseId === id ? [index] : [],
    );
    // The chart combines multiple slots into one point. Such an aggregate
    // has no single preceding workload, so show the raw sets only.
    return indices.length === 1 ? { session, index: indices[0] } : null;
  };
  const left = place(a),
    right = place(b);
  if (!left || !right) return false;
  const first = a.entries[left.index].target;
  const last = b.entries[right.index].target;
  return (
    first.sets === last.sets &&
    first.rir === last.rir &&
    comparablePlaces([left, right], performedContext(b, right.index)).length ===
      2
  );
}

/** Do not bridge a change of exercise order, even if it later changes back. */
export function comparisonRuns(points: Point[], id: string) {
  const runs: Point[][] = [];
  for (const point of points) {
    if (point.session.deload) continue;
    const last = runs.at(-1);
    if (
      last &&
      sameWorkContext(last[0].session, point.session, id) &&
      sameWorkContext(last.at(-1)!.session, point.session, id)
    )
      last.push(point);
    else runs.push([point]);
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
  return trend(index < 0 ? history : history.slice(0, index), exerciseId)
    .filter((point) => !point.session.deload)
    .at(-1);
}

/** State as it will be the next time this day comes up, or null at block end. */
export function whenNext(state: State, day: Day): State | null {
  if (state.blockComplete) return null;
  const pass = state.pass + (state.doneDayIds.includes(day.id) ? 1 : 0);
  return pass > totalPasses(state) ? null : { ...state, pass };
}

export function setsPerMuscle(days: Day[]): Map<Muscle, number> {
  const sets = new Map<Muscle, number>();
  for (const slot of days.flatMap((day) => day.slots)) {
    const muscle = exercise(slot.exerciseId).muscleGroup;
    sets.set(muscle, (sets.get(muscle) ?? 0) + slot.sets);
  }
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
    const s = history[i];
    if (s.dayId !== day.id || s.deload || s.finishedAt == null) continue;
    if (
      s.entries.length !== day.slots.length ||
      s.entries.some((entry, index) => {
        const slot = day.slots[index];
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
  const median = Math.round((times[mid] + times[times.length - 1 - mid]) / 2);
  if (times.at(-1)! - times[0] > median / 3) return null;
  return { minutes: median, samples: times.length };
}
