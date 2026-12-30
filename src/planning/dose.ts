import { equipment, exercises, muscles } from "../model";
import type {
  Day,
  Exercise,
  Muscle,
  Plan,
  Priority,
  Profile,
  Slot,
} from "../model";
import {
  available,
  directMuscles,
  isFor,
  libraryMuscles,
  pattern,
  usedMuscles,
} from "../movements";
import {
  EXPERIENCE,
  VOLUME,
  dayCap,
  floorSets,
  planCeiling,
  weeklyCeiling,
} from "./levels";

// Every number here is an editable Formline starting assumption, not a
// physiological limit. See research/hypertrophy/training-methodology-v1.md.
export const WARM_UP = 5;
export const TRANSITION = 1;
const SLOW_SET = 3;
const FAST_SET = 2;
const SECOND_SIDE = 1;
/** More sets than this belong in another slot. */
export const MAX_SLOT_SETS = 6;

/** Lean starting sets per pass for an intermediate lifter growing a muscle. */
const STARTER: Record<Muscle, number> = {
  chest: 10,
  back: 10,
  quads: 8,
  hamstrings: 6,
  glutes: 6,
  side_delts: 8,
  rear_delts: 6,
  front_delts: 6,
  biceps: 8,
  triceps: 8,
  calves: 8,
  traps: 6,
  forearms: 6,
  abs: 6,
};
const DEFAULT_GROW: Muscle[] = [
  "chest",
  "back",
  "side_delts",
  "biceps",
  "triceps",
  "quads",
  "hamstrings",
  "calves",
];
export const LEGS: Muscle[] = ["quads", "hamstrings", "glutes", "calves"];
export const THIGHS: Muscle[] = ["quads", "hamstrings", "glutes"];
export const TORSO: Muscle[] = ["chest", "back"];
export const ARMS: Muscle[] = ["biceps", "triceps", "forearms"];
export const DELTS: Muscle[] = ["side_delts", "rear_delts", "front_delts"];
export const PUSH: Muscle[] = ["chest", "front_delts", "side_delts", "triceps"];
export const PULL: Muscle[] = [
  "back",
  "rear_delts",
  "traps",
  "biceps",
  "forearms",
];
export const LARGE: Muscle[] = [...TORSO, ...THIGHS];
export const ORDER = Object.keys(STARTER) as Muscle[];

/**
 * Lifts budgeted at three minutes a set. A time estimate only: whether a lift
 * can lead a session is decided in movements.ts.
 */
const SLOW = new Set([
  "barbell-bench-press",
  "incline-barbell-press",
  "incline-dumbbell-press",
  "dumbbell-bench-press",
  "machine-chest-press",
  "deadlift",
  "barbell-row",
  "pull-up",
  "lat-pulldown",
  "seated-cable-row",
  "dumbbell-row",
  "overhead-press",
  "db-shoulder-press",
  "machine-shoulder-press",
  "close-grip-bench",
  "dip",
  "back-squat",
  "front-squat",
  "leg-press",
  "hack-squat",
  "romanian-deadlift",
  "stiff-leg-deadlift",
  "hip-thrust",
  "bulgarian-split-squat",
  "glute-bridge",
  "dumbbell-floor-press",
  "push-up",
  "goblet-squat",
  "bodyweight-squat",
  "db-romanian-deadlift",
]);

/** Suggestion order per muscle, arranged so neighbours use different patterns. */
const PREFERRED: string[] = [
  "barbell-bench-press",
  "incline-dumbbell-press",
  "pec-deck",
  "cable-fly",
  "machine-chest-press",
  "dumbbell-bench-press",
  "incline-barbell-press",
  "dumbbell-floor-press",
  "push-up",
  "lat-pulldown",
  "seated-cable-row",
  "barbell-row",
  "pull-up",
  "dumbbell-row",
  "cable-pullover",
  "dumbbell-pullover",
  "deadlift",
  "back-squat",
  "leg-press",
  "leg-extension",
  "hack-squat",
  "front-squat",
  "goblet-squat",
  "bodyweight-squat",
  "seated-leg-curl",
  "romanian-deadlift",
  "lying-leg-curl",
  "stiff-leg-deadlift",
  "db-romanian-deadlift",
  "hamstring-walkout",
  "hip-thrust",
  "bulgarian-split-squat",
  "glute-bridge",
  "cable-kickback",
  "bodyweight-glute-bridge",
  "db-lateral-raise",
  "machine-lateral-raise",
  "cable-lateral-raise",
  "upright-row",
  "reverse-pec-deck",
  "face-pull",
  "db-reverse-fly",
  "cable-reverse-fly",
  "db-shoulder-press",
  "machine-shoulder-press",
  "overhead-press",
  "cable-front-raise",
  "db-front-raise",
  "cable-curl",
  "incline-db-curl",
  "preacher-curl",
  "dumbbell-curl",
  "barbell-curl",
  "triceps-pushdown",
  "overhead-triceps-ext",
  "skullcrusher",
  "db-overhead-triceps-ext",
  "dip",
  "close-grip-bench",
  "standing-calf-raise",
  "seated-calf-raise",
  "leg-press-calf-raise",
  "db-calf-raise",
  "bodyweight-calf-raise",
  "dumbbell-shrug",
  "cable-shrug",
  "machine-shrug",
  "barbell-shrug",
  "hammer-curl",
  "wrist-curl",
  "reverse-curl",
  "reverse-wrist-curl",
  "cable-crunch",
  "hanging-leg-raise",
  "machine-crunch",
  "ab-wheel",
];
/** Hard to load, so used only when nothing else is left for that muscle today. */
export const UNLOADED = new Set([
  "bodyweight-squat",
  "bodyweight-glute-bridge",
  "bodyweight-calf-raise",
]);
/** Suggested later for beginners. They stay available in the editor. */
export const SKILLED = new Set([
  "barbell-bench-press",
  "incline-barbell-press",
  "barbell-row",
  "pull-up",
  "deadlift",
  "back-squat",
  "front-squat",
  "romanian-deadlift",
  "stiff-leg-deadlift",
  "bulgarian-split-squat",
  "overhead-press",
  "skullcrusher",
  "dip",
  "close-grip-bench",
  "hanging-leg-raise",
  "ab-wheel",
]);

export const byId = new Map(exercises.map((x) => [x.id as string, x]));
export const muscleOf = (id: string) => byId.get(id)?.muscleGroup;
export const label = (muscle: Muscle) => muscle.replaceAll("_", " ");
export const capital = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);
export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;
export function sum(values: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < values.length; i++) total += values[i]!;
  return total;
}
export function list(items: string[], word = "and"): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`;
}

export function defaultProfile(): Profile {
  return {
    goal: "balanced",
    cutting: false,
    experience: "intermediate",
    days: 4,
    minutes: 60,
    equipment: [...equipment],
    excluded: [],
    priorities: Object.fromEntries(
      muscles.map((m) => [m, DEFAULT_GROW.includes(m) ? "grow" : "off"]),
    ) as Record<Muscle, Priority>,
    recent: {},
    rir: 2,
    buildingPasses: 4,
  };
}

/** Compatible exercises, most suitable suggestion first within each muscle. */
export function eligibleExercises(
  profile: Profile,
  muscle?: Muscle,
): Exercise[] {
  const shortest = Math.min(
    ...(profile.schedule?.length
      ? profile.schedule.map((day) => day.minutes)
      : [profile.minutes]),
  );
  const rank = (x: Exercise) => {
    const at = PREFERRED.indexOf(x.id);
    return (
      ORDER.indexOf(x.muscleGroup) * 10_000 +
      (profile.experience === "beginner" && SKILLED.has(x.id) ? 1_000 : 0) +
      (shortest <= 45 && x.isUnilateral ? 1_000 : 0) +
      (at < 0 ? 999 : at)
    );
  };
  return exercises
    .filter(
      (x) => (!muscle || x.muscleGroup === muscle) && available(profile, x.id),
    )
    .sort((a, b) => rank(a) - rank(b));
}

export const validSets = (slot: Slot) =>
  Number.isFinite(slot.sets) && slot.sets > 0 ? slot.sets : 0;

const SET_MINUTES = new Map<string, number>(
  exercises.map((x) => [
    x.id,
    (SLOW.has(x.id) ? SLOW_SET : FAST_SET) + (x.isUnilateral ? SECOND_SIDE : 0),
  ]),
);

export function setMinutes(id: string): number {
  const known = SET_MINUTES.get(id);
  if (known !== undefined) return known;
  return (
    (SLOW.has(id) ? SLOW_SET : FAST_SET) +
    (byId.get(id)?.isUnilateral ? SECOND_SIDE : 0)
  );
}

/** Estimated minutes with warm-up, changeovers, rest and both sides. */
export function dayMinutes(day: Day): number {
  const work = day.slots.filter((slot) => validSets(slot) > 0);
  if (!work.length) return 0;
  return Math.ceil(
    WARM_UP +
      sum(work.map((s) => TRANSITION + s.sets * setMinutes(s.exerciseId))),
  );
}

/**
 * Direct sets by the muscle each lift was picked for, counting a one-sided pair
 * once. What the planner fills and explains.
 */
export function setsByMuscle(days: Day[]): Partial<Record<Muscle, number>> {
  const totals: Partial<Record<Muscle, number>> = {};
  for (const slot of days.flatMap((d) => d.slots)) {
    const muscle = muscleOf(slot.exerciseId);
    if (muscle) totals[muscle] = (totals[muscle] ?? 0) + validSets(slot);
  }
  return totals;
}

/**
 * Direct sets by what the lifts really train, for a week someone built. The
 * same as above but for the few lifts in `directMuscles` that differ.
 */
export function directSets(days: Day[]): Partial<Record<Muscle, number>> {
  const totals: Partial<Record<Muscle, number>> = {};
  for (const slot of days.flatMap((d) => d.slots))
    for (const muscle of directMuscles(slot.exerciseId))
      totals[muscle] = (totals[muscle] ?? 0) + validSets(slot);
  return totals;
}

/** The sets of lifts that are for the muscle. What makes it too much of one. */
export const setsFor = (days: Day[], muscle: Muscle): number =>
  sum(
    days
      .flatMap((d) => d.slots)
      .filter((s) => isFor(s, muscle))
      .map(validSets),
  );

/**
 * Whether two days are both hinge days and no count of sets says so. A deadlift
 * has no direct sets, so next to rows it says nothing. Two days with another
 * hinge have the hamstrings in common already.
 */
export function shareHinge(a: Day, b: Day): boolean {
  const [one, other] = [a, b].map((day) =>
    day.slots.filter(
      (s) =>
        validSets(s) > 0 &&
        byId.has(s.exerciseId) &&
        pattern(s.exerciseId) === "hinge",
    ),
  );
  const counts = (slots: Slot[]) =>
    slots.some((s) => directMuscles(s.exerciseId).length > 0);
  return one.length > 0 && other.length > 0 && !(counts(one) && counts(other));
}

/** The reason that a plan keeps for as long as its workouts are someone's own. */
export const CHOSEN_REASON = "You chose these workouts.";

/**
 * How to count this plan. A week that someone built says the same after it is
 * saved as it did in the builder. A generated one is held to what the planner
 * filled.
 */
export const countFor = (plan: Pick<Plan, "reasons">): typeof directSets =>
  plan.reasons.includes(CHOSEN_REASON) ? directSets : setsByMuscle;

/**
 * The lifts someone can use that train a muscle directly, those of its own group
 * first. The list of lifts has each under one muscle, and some train another one
 * directly too.
 */
export function directOptions(profile: Profile, muscle: Muscle): Exercise[] {
  const direct = eligibleExercises(profile).filter(({ id }) =>
    directMuscles(id).includes(muscle),
  );
  const own = (x: Exercise) => x.muscleGroup === muscle;
  return [...direct.filter(own), ...direct.filter((x) => !own(x))];
}

/** The usable lifts whose sets this way of counting gives to a muscle. */
export const optionsBy = (count: typeof directSets): typeof directOptions =>
  count === directSets ? directOptions : eligibleExercises;

/**
 * The muscles that this plan has a lift for. A log has no opinion of its own, so
 * its sets count by this as well. A deadlift that someone chose is for none.
 */
export const usesOf = (plan: Pick<Plan, "reasons">): typeof usedMuscles =>
  countFor(plan) === setsByMuscle ? libraryMuscles : usedMuscles;

/** The sets that can be too many for a muscle, as this plan is counted. */
export const loadOn = (
  plan: Pick<Plan, "reasons">,
  days: Day[],
  muscle: Muscle,
): number =>
  countFor(plan) === setsByMuscle
    ? (setsByMuscle(days)[muscle] ?? 0)
    : setsFor(days, muscle);

export function priorityOf(profile: Profile, muscle: Muscle): Priority {
  const chosen = profile.priorities[muscle] ?? "off";
  return profile.goal === "maintain" && chosen !== "off" ? "maintain" : chosen;
}

export function recentOf(profile: Profile, muscle: Muscle): number | undefined {
  const value = profile.recent[muscle];
  return value !== undefined && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : undefined;
}

export const withPriority = (profile: Profile, priority: Priority) =>
  ORDER.filter((m) => priorityOf(profile, m) === priority);

/** Other growth muscles give up some sets only while a focus is chosen. */
export const isSpecialized = (profile: Profile) =>
  profile.goal === "specialize" &&
  withPriority(profile, "emphasize").length > 0;

/** Direct sets per pass the profile asks for, before checking whether they fit. */
export function targetSets(profile: Profile, muscle: Muscle): number {
  const priority = priorityOf(profile, muscle);
  if (priority === "off") return 0;
  const scale = EXPERIENCE[profile.experience];
  const lean = STARTER[muscle] * scale;
  const recent = recentOf(profile, muscle);
  if (priority === "maintain") {
    const hold = Math.round(lean / 2);
    return recent ? Math.min(recent, hold) : hold;
  }
  // Someone new to a muscle starts at half the usual amount.
  if (recent === 0) return Math.round(lean / 2);
  const { volume } = profile;
  if (recent !== undefined) {
    if (priority !== "emphasize" || profile.cutting) return recent;
    const more = Math.ceil(recent * 1.2);
    // Never push past the upper range, but never cut what someone already does.
    return volume
      ? Math.max(recent, Math.min(more, planCeiling(muscle)))
      : more;
  }
  const specialized = isSpecialized(profile);
  const row = volume && volume !== "lean" ? VOLUME[muscle][volume] : undefined;
  const base = row ? row.grow * scale : lean;
  if (priority === "emphasize") {
    const sets =
      specialized && !profile.cutting
        ? row
          ? row.focus * scale
          : lean * 1.5
        : base * 1.25;
    return row
      ? Math.min(planCeiling(muscle), Math.round(sets))
      : Math.round(sets);
  }
  if (!specialized || profile.keepOtherVolume) return Math.round(base);
  const trimmed = Math.round(base * 0.8);
  // Plans saved before volume levels keep the trim they were built with.
  return volume
    ? Math.min(
        Math.round(base),
        Math.max(trimmed, floorSets(muscle, profile.experience)),
      )
    : trimmed;
}

/** The other growing muscles really do less, so the focus can do more. */
const makesRoom = (profile: Profile) =>
  isSpecialized(profile) && !profile.cutting && !profile.keepOtherVolume;

/** Where Formline stops adding weekly sets for a muscle in this profile. */
export const ceilingOf = (
  profile: Profile,
  muscle: Muscle,
  sessions: number,
): number =>
  weeklyCeiling(
    muscle,
    sessions,
    priorityOf(profile, muscle) === "emphasize" && makesRoom(profile),
  );

/**
 * Whether one full day is all a week has to hold for this muscle, as on a
 * focused split with one push, pull or leg day. A focus and sets someone already
 * does still ask for everything. Older plans do too.
 */
export const settlesForDay = (profile: Profile, muscle: Muscle): boolean =>
  !!profile.volume &&
  profile.splitStyle === "focused" &&
  priorityOf(profile, muscle) === "grow" &&
  recentOf(profile, muscle) === undefined;

/**
 * Sets a week with this many days for the muscle is held to. When only one day
 * trains it, a target above the day cap was never meant to fit.
 */
export function askedSets(
  profile: Profile,
  muscle: Muscle,
  sessions: number,
): number {
  const target = targetSets(profile, muscle);
  return sessions === 1 && settlesForDay(profile, muscle)
    ? Math.min(target, dayCap(profile))
    : target;
}

export interface Shortfall {
  muscle: Muscle;
  planned: number;
  target: number;
}

/** Muscles with fewer sets than the week is held to, in the usual order. */
export function shortfall(
  profile: Profile,
  days: Day[],
  count = setsByMuscle,
): Shortfall[] {
  const totals = count(days);
  const options = optionsBy(count);
  return ORDER.flatMap((muscle) => {
    if (!targetSets(profile, muscle)) return [];
    const planned = totals[muscle] ?? 0;
    const on = days.filter((d) => count([d])[muscle]).length;
    const target = askedSets(profile, muscle, on);
    return planned < target && options(profile, muscle).length
      ? [{ muscle, planned, target }]
      : [];
  });
}
