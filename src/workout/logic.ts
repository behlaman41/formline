import { exercise } from "../model";
import type {
  Entry,
  Exercise,
  Feedback,
  LoggedSet,
  Muscle,
  Session,
  State,
} from "../model";

/** Pure rules behind the live workout screen. No clock, storage or React. */

export type SetValue = Entry["sets"][number];
export const REST_MS = 120_000;
export const MAX_KG = 999;
export const MAX_REPS = 200;

/** What is being typed. Text keeps "82." and a blank load representable. */
export interface Draft {
  kg: string;
  reps: string;
  /** undefined is unanswered, null is an explicit "not sure". */
  rir: number | null | undefined;
  /** Bilateral work always stays "both". */
  side: "both" | "one" | "unequal";
  /** Used instead of reps while side is "unequal". */
  left: string;
  right: string;
}

/** A copy with one item changed. `Array.with` needs iOS 16, which is too new. */
export const replaceAt = <T>(list: readonly T[], at: number, value: T): T[] =>
  list.map((item, i) => (i === at ? value : item));

export const isLogged = (set: SetValue | undefined): set is LoggedSet =>
  set !== null && set !== undefined && set !== "skip";

// Only paired movements have a per-hand load. A pullover or goblet squat
// can use one dumbbell held with both hands.
const paired = new Set<Exercise["id"]>([
  "incline-dumbbell-press",
  "dumbbell-bench-press",
  "dumbbell-floor-press",
  "db-shoulder-press",
  "db-lateral-raise",
  "db-reverse-fly",
  "dumbbell-shrug",
  "dumbbell-curl",
  "incline-db-curl",
  "hammer-curl",
  "db-romanian-deadlift",
]);
export const usesPair = (item: Exercise) => paired.has(item.id);

export const exerciseOf = (entry: Entry): Exercise =>
  exercise(entry.slot.exerciseId);
export const muscleOf = (entry: Entry): Muscle => exerciseOf(entry).muscleGroup;
export const muscleName = (muscle: Muscle): string =>
  muscle.replaceAll("_", " ");
export const isBodyweight = (entry: Entry): boolean =>
  exerciseOf(entry).type === "bodyweight";

export const isDone = (entry: Entry): boolean =>
  entry.sets.every((set) => set !== null);
export const loggedSets = (entry: Entry): LoggedSet[] =>
  entry.sets.filter(isLogged);

const round = (value: number) => Math.round(value * 100) / 100;
export const formatNumber = (value: number): string => String(round(value));

/** Bodyweight exercises can have no library increment, so plates decide. */
export const incrementOf = (entry: Entry): number =>
  entry.slot.increment || exerciseOf(entry).loadIncrement || 2.5;

export function parseKg(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(clean)) return null;
  const value = round(Number(clean));
  return value <= MAX_KG ? value : null;
}

export function parseReps(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text);
  return value >= 1 && value <= MAX_REPS ? value : null;
}

/** Step a field, starting from zero when it is blank. */
export function step(
  value: number | null,
  delta: number,
  min: number,
  max: number,
): string {
  return formatNumber(Math.min(max, Math.max(min, (value ?? 0) + delta)));
}

/** What discomfort leaves room for. */
export interface Limit {
  /** Null when no load is on record. */
  kg: number | null;
  reps: number;
  /** The set of this workout that it was reported on, counted from one. */
  set?: number;
}

const lowest = (...loads: (number | null)[]): number | null => {
  const known = loads.filter((kg): kg is number => kg !== null);
  return known.length ? Math.min(...known) : null;
};

/**
 * The one limit that a report of discomfort sets for this exercise, in this
 * workout or an earlier one. Progression says it in the target's reason. A
 * report from now counts the way progression will read it next time: the
 * lightest load, and the reps of the set that hurt.
 */
export function limitOf(entry: Entry): Limit | null {
  const { target, sets } = entry;
  const reported =
    /^(?:Lighter week\. )?You reported discomfort(?! with this exercise earlier)|^Lighter week\. .+ without discomfort since your report/.test(
      target.reason,
    );
  // Only without a load to suggest does the reason name another.
  const above = /Do not go above (?:.*? )?(\d+(?:\.\d+)?) kg\./.exec(
    target.reason,
  );
  const before: Limit | null = reported
    ? {
        kg: target.kg ?? (above ? Number(above[1]) : null),
        reps: target.reps,
      }
    : null;
  const at = sets.findLastIndex(
    (set) => isLogged(set) && set.stop === "discomfort",
  );
  if (at < 0) return before;
  const logged = sets.filter(isLogged);
  const telling = logged.filter((set, i) => !i || set.stop === "discomfort");
  return {
    kg: lowest(before?.kg ?? null, ...logged.map((set) => set.kg)),
    reps: Math.min(
      before?.reps ?? target.reps,
      ...telling.map((set) => set.reps),
    ),
    set: at + 1,
  };
}

export const isOver = (limit: Limit, draft: Draft): boolean =>
  (limit.kg !== null && (parseKg(draft.kg) ?? 0) > limit.kg) ||
  (draftReps(draft) ?? 0) > limit.reps;

/** The optional rep is for a first set that is still to come, and for nobody
 * who is in discomfort. */
export const extraRep = (entry: Entry): number | null =>
  entry.target.tryExtra && entry.sets[0] === null && !limitOf(entry)
    ? entry.target.reps + 1
    : null;

/**
 * A new load stays blank until the user picks one. After that, today's most
 * recent load carries to the next set. RIR is never filled in for the user.
 */
export function draftFor(entry: Entry, index: number): Draft {
  const set = entry.sets[index];
  if (isLogged(set))
    return {
      kg: formatNumber(set.kg),
      reps: String(set.reps),
      rir: set.rir,
      side: set.partial ? "one" : set.sides ? "unequal" : "both",
      left: String(set.sides?.left ?? set.reps),
      right: String(set.sides?.right ?? set.reps),
    };
  const limit = limitOf(entry);
  const carried = entry.sets.slice(0, index).findLast(isLogged)?.kg;
  const start = carried ?? entry.target.kg ?? (isBodyweight(entry) ? 0 : null);
  // What is offered never goes past what discomfort allows.
  const kg = start === null ? null : lowest(start, limit?.kg ?? null);
  const reps = String(Math.min(entry.target.reps, limit?.reps ?? Infinity));
  return {
    kg: kg === null ? "" : formatNumber(kg),
    reps,
    rir: undefined,
    side: "both",
    left: reps,
    right: reps,
  };
}

/** The optional extra rep is a bonus, so only the baseline counts here. */
export const fellShort = (entry: Entry, set: LoggedSet): boolean =>
  set.partial === true || set.reps < entry.target.reps;

/** Reps that count towards the target: the weaker side when they differ. */
export function draftReps(draft: Draft): number | null {
  if (draft.side !== "unequal") return parseReps(draft.reps);
  const left = parseReps(draft.left);
  const right = parseReps(draft.right);
  return left === null || right === null ? null : Math.min(left, right);
}

/** Build the stored set. A stop reason survives edits only while it applies. */
export function toLogged(
  entry: Entry,
  draft: Draft,
  before: SetValue,
): LoggedSet | null {
  const kg = parseKg(draft.kg);
  const reps = draftReps(draft);
  if (kg === null || reps === null) return null;
  const set: LoggedSet = { kg, reps, rir: draft.rir ?? null };
  if (draft.side === "one") set.partial = true;
  if (draft.side === "unequal") {
    const sides = { left: Number(draft.left), right: Number(draft.right) };
    // Matching counts are an ordinary completed pair.
    if (sides.left !== sides.right) set.sides = sides;
  }
  if (isLogged(before) && before.stop && fellShort(entry, set))
    set.stop = before.stop;
  return set;
}

export const replaceEntry = (
  session: Session,
  at: number,
  sets: SetValue[],
): Session => ({
  ...session,
  entries: session.entries.map((entry, i) =>
    i === at ? { ...entry, sets } : entry,
  ),
});

/** The next exercise with open sets, looking forward first, then wrapping. */
export function nextOpenEntry(session: Session, from: number): number | null {
  const { length } = session.entries;
  for (let n = 1; n <= length; n++) {
    const at = (from + n) % length;
    if (!isDone(session.entries[at])) return at;
  }
  return null;
}

export interface Previous {
  session: Session;
  entry: Entry;
}

/**
 * The latest earlier session with this exercise actually logged. Lighter
 * passes never stand in for normal work. The same slot wins when one session
 * trained the exercise twice.
 */
export function previousWork(state: State, entry: Entry): Previous | null {
  const history = state.history;
  const exId = entry.slot.exerciseId;
  const slotId = entry.slot.id;
  for (let i = history.length - 1; i >= 0; i--) {
    const session = history[i]!;
    if (session.deload) continue;
    let first: Entry | null = null;
    for (let j = 0; j < session.entries.length; j++) {
      const item = session.entries[j]!;
      if (item.slot.exerciseId !== exId || !item.sets.some(isLogged)) continue;
      if (item.slot.id === slotId) return { session, entry: item };
      first ??= item;
    }
    if (first) return { session, entry: first };
  }
  return null;
}

/** The exposure a recovery answer belongs to, unless it already has one. */
export function recoverySource(state: State, muscle: Muscle): Session | null {
  const history = state.history;
  for (let i = history.length - 1; i >= 0; i--) {
    const session = history[i]!;
    if (
      session.entries.some(
        (entry) => muscleOf(entry) === muscle && entry.sets.some(isLogged),
      )
    )
      return !session.feedback[muscle]?.recovery ? session : null;
  }
  return null;
}

export const muscleTrained = (session: Session, muscle: Muscle): boolean =>
  session.entries.some(
    (entry) => muscleOf(entry) === muscle && entry.sets.some(isLogged),
  );

const answered = (feedback?: Feedback): boolean =>
  feedback?.workload !== undefined ||
  feedback?.discomfort !== undefined ||
  feedback?.pump !== undefined;

/**
 * Ask once, after the muscle's last exercise. Exercises can be done out of
 * order, so an earlier slot asks when it was the one that finished the muscle.
 */
export function asksFeedback(session: Session, at: number): boolean {
  const muscle = muscleOf(session.entries[at]);
  const same = session.entries.filter((entry) => muscleOf(entry) === muscle);
  if (!same.every(isDone) || !muscleTrained(session, muscle)) return false;
  return (
    same.at(-1) === session.entries[at] || !answered(session.feedback[muscle])
  );
}

/** Muscles with logged work and no answers, for a workout that ends early. */
export const unaskedMuscles = (session: Session): Muscle[] => [
  ...new Set(
    session.entries
      .map(muscleOf)
      .filter(
        (muscle) =>
          muscleTrained(session, muscle) && !answered(session.feedback[muscle]),
      ),
  ),
];

/** Choosing the same answer again clears it. Nothing is ever assumed. */
export function answerFeedback(
  session: Session,
  muscle: Muscle,
  patch: Feedback,
): Session {
  const merged = { ...session.feedback[muscle], ...patch };
  const kept = Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value !== undefined),
  ) as Feedback;
  const { [muscle]: _, ...others } = session.feedback;
  return {
    ...session,
    feedback: Object.keys(kept).length ? { ...others, [muscle]: kept } : others,
  };
}

export function answerRecovery(
  session: Session,
  muscle: Muscle,
  answer: Session["recovery"][Muscle],
): Session {
  const { [muscle]: _, ...others } = session.recovery;
  return {
    ...session,
    recovery: answer ? { ...others, [muscle]: answer } : others,
  };
}

/** Unlogged sets become explicit skips. App stamps the finish time. */
export const closeSession = (session: Session): Session => ({
  ...session,
  restUntil: null,
  entries: session.entries.map((entry) => ({
    ...entry,
    sets: entry.sets.map((set) => set ?? "skip"),
  })),
});

export function countSets(session: Session) {
  const sets = session.entries.flatMap((entry) => entry.sets);
  return {
    total: sets.length,
    logged: sets.filter(isLogged).length,
    open: sets.filter((set) => set === null).length,
  };
}

export function formatLoad(entry: Entry, kg: number, unit = true): string {
  const load = `${formatNumber(kg)}${unit ? " kg" : ""}`;
  if (!isBodyweight(entry)) return load;
  return kg === 0 ? "BW" : `BW+${load}`;
}

/** "60 kg each × 8". A pair of dumbbells is entered by the weight of one. */
export const formatGoal = (
  entry: Entry,
  kg: number | null,
  reps: number,
): string =>
  kg === null
    ? `${reps} reps`
    : `${formatLoad(entry, kg)}${usesPair(exerciseOf(entry)) ? " each" : ""} × ${reps}`;

export const formatSet = (entry: Entry, set: LoggedSet, unit = true): string =>
  `${formatLoad(entry, set.kg, unit)} × ${set.reps}`;

/** Both counts for an unequal pair, otherwise an empty string. */
export const formatSides = ({ sides }: LoggedSet): string =>
  sides ? `L ${sides.left}, R ${sides.right}` : "";

/** The same, in words, for screen readers. */
export const speakSides = ({ sides }: LoggedSet): string =>
  sides ? `${sides.left} left, ${sides.right} right` : "";

export const formatRir = (rir: number): string => (rir >= 4 ? "4+" : `${rir}`);

export function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function bestSet(entry: Entry): LoggedSet | null {
  return loggedSets(entry).reduce<LoggedSet | null>(
    (best, set) =>
      !best || set.kg > best.kg || (set.kg === best.kg && set.reps > best.reps)
        ? set
        : best,
    null,
  );
}

/** Reps in reserve as they are asked for. Null is an honest answer. */
export const RIR_OPTIONS = [
  [0, "0"],
  [1, "1"],
  [2, "2"],
  [3, "3"],
  [4, "4+"],
  [null, "Not sure"],
] as const;

export const STOP_REASONS = [
  ["effort", "Reached my target effort"],
  ["failure", "Couldn’t do another rep"],
  ["interrupted", "Got interrupted"],
  ["discomfort", "Discomfort"],
  ["unknown", "Not sure"],
] as const satisfies readonly (readonly [
  NonNullable<LoggedSet["stop"]>,
  string,
])[];

export const STOP_SHORT: Record<NonNullable<LoggedSet["stop"]>, string> = {
  effort: "Target effort",
  failure: "No reps left",
  interrupted: "Interrupted",
  discomfort: "Discomfort",
  unknown: "Stopped early",
};

/** What is left when the first thing typed takes the place of the number. */
export function replacing(
  before: string,
  after: string,
  { data, inputType }: Pick<InputEvent, "data" | "inputType">,
): string {
  if (inputType?.startsWith("delete")) return "";
  // It was selected, or there was nothing to replace.
  if (!before || data === after || after.length <= before.length) return after;
  // It went into the number. What was there before and after it is not wanted.
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  if (!after.endsWith(before.slice(start))) return after;
  return after.slice(start, after.length - (before.length - start));
}
