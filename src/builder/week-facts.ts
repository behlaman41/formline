import {
  dayLimit,
  equipment,
  exercise,
  hasExercise,
  type Accessory,
  type Day,
  type Equipment,
  type Muscle,
  type Plan,
  type Priority,
  type Profile,
} from "../model";
import { available, directMuscles, helpedMuscles } from "../movements";
import {
  LEGS,
  askedSets,
  ceilingOf,
  dayMinutes,
  priorityOf,
  recentOf,
} from "../planning/dose";
import { EXPERIENCE, dayCap, floorSets, levelOf } from "../planning/levels";
import { muscleNames, reconcileGoal } from "../setup/edit";
import { gymName } from "./lifts";
import { applySetup, confirmedFrom } from "../setup/equipment";
import { volumeNames } from "../setup/volume-meta";

/* What the week adds up to. All of it is counted from the lifts someone
   picked. Pass every plan through `counted` from ./model first. */

export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;
export const listed = (items: readonly string[]) =>
  items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
export const lower = (muscle: Muscle) => muscleNames[muscle].toLowerCase();
export const capital = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** In pairs that read well side by side. */
export const muscleOrder: Muscle[] = [
  "chest",
  "back",
  "quads",
  "hamstrings",
  "glutes",
  "calves",
  "side_delts",
  "rear_delts",
  "front_delts",
  "traps",
  "biceps",
  "triceps",
  "forearms",
  "abs",
];

export interface DayFact {
  day: Day;
  lifts: number;
  sets: number;
  minutes: number;
  limit: number;
  /** Minutes past the limit of this place in the week. */
  over: number;
}

export const dayFacts = (plan: Plan): DayFact[] =>
  plan.days.map((day) => {
    const minutes = dayMinutes(day);
    const limit = dayLimit(plan, day);
    return {
      day,
      lifts: day.slots.length,
      sets: day.slots.reduce((sum, slot) => sum + slot.sets, 0),
      minutes,
      limit,
      over: Math.max(0, minutes - limit),
    };
  });

/** One lift on one day. */
export interface Work {
  dayId: string;
  day: string;
  slotId: string;
  exerciseId: string;
  sets: number;
}
export interface MuscleFact {
  muscle: Muscle;
  /** Direct sets a week. A left and right pair counts once. */
  sets: number;
  work: Work[];
  /** Days with direct work. */
  days: number;
  /** Lifts that train this one as well, without a direct set for it. */
  also: Work[];
  alsoSets: number;
}

/** Every muscle, also those with nothing, in the order of the screen. */
export function muscleFacts(plan: Plan): MuscleFact[] {
  const all = plan.days.flatMap((day) =>
    day.slots.map((slot) => ({
      dayId: day.id,
      day: day.name,
      slotId: slot.id,
      exerciseId: slot.exerciseId,
      sets: slot.sets,
    })),
  );
  const total = (work: Work[]) => work.reduce((sum, x) => sum + x.sets, 0);
  return muscleOrder.map((muscle) => {
    const work = all.filter((x) =>
      directMuscles(x.exerciseId).includes(muscle),
    );
    const also = all.filter((x) =>
      helpedMuscles(x.exerciseId).includes(muscle),
    );
    return {
      muscle,
      sets: total(work),
      work,
      days: new Set(work.map((x) => x.dayId)).size,
      also,
      alsoSets: total(also),
    };
  });
}

/**
 * Whether the week is far enough along to speak of what it leaves out. Takes
 * the plan as it is, with lifts that still need a match.
 */
export const isComplete = (plan: Plan): boolean =>
  plan.days.every(
    (day) =>
      day.slots.length > 0 &&
      day.slots.every((slot) => hasExercise(slot.exerciseId)),
  );

/** Enough for one muscle in a workout during the first months. */
const FIRST_MONTHS = { lean: 8, standard: 8, high: 10 };
/** Direct sets for one muscle in a workout before the review mentions it. */
export const dayMost = (
  profile: Pick<Profile, "volume" | "experience">,
): number =>
  profile.experience === "beginner"
    ? Math.min(dayCap(profile), FIRST_MONTHS[levelOf(profile)])
    : dayCap(profile);

const RECENT = "Your recent training";

export interface Guide {
  /** Where Formline would start this muscle. A starting point, not a floor. */
  start: number;
  /** What that start comes from, such as "Standard". */
  from: string;
  /** The usual planning range. None while a muscle is only held. */
  range: [low: number, high: number] | null;
}

/** Approximate guidance for one muscle. Null when it gets no direct work. */
export function guideFor(
  profile: Profile,
  muscle: Muscle,
  days: number,
): Guide | null {
  const priority = priorityOf(profile, muscle);
  if (priority === "off") return null;
  const hold = priority === "maintain";
  const start = askedSets(profile, muscle, days);
  const top = ceilingOf(profile, muscle, Math.max(2, days));
  return {
    start,
    from: hold
      ? "Hold"
      : recentOf(profile, muscle) !== undefined
        ? RECENT
        : priority === "emphasize"
          ? "Focus"
          : volumeNames[levelOf(profile)],
    range: hold
      ? null
      : [
          floorSets(muscle, profile.experience),
          // The range is for trained lifters. A beginner grows on less.
          profile.experience === "beginner"
            ? Math.max(start, Math.round(top * EXPERIENCE.beginner))
            : top,
        ],
  };
}

export const guideText = ({ start, from }: Guide) =>
  from === RECENT
    ? `${from} suggests ${start}.`
    : `${from} starts at ${start}.`;
export const rangeText = ({ range }: Guide) =>
  range ? `Planning range ${range[0]}–${range[1]}.` : "";

/** Whether at least half of a day's sets are for the same half of the body. */
export function suits(day: Day, muscle: Muscle): boolean {
  const legs = LEGS.includes(muscle);
  const balance = day.slots.reduce((sum, { exerciseId, sets }) => {
    const same = LEGS.includes(exercise(exerciseId).muscleGroup) === legs;
    return sum + (same ? sets : -sets);
  }, 0);
  return muscle === "abs" || balance >= 0;
}

/**
 * Where another muscle's work goes best: a day that already trains that half of
 * the body, then the one with the most time left.
 */
export function dayFor(plan: Plan, muscle: Muscle): Day {
  const fit = ({ day, limit, minutes }: DayFact) => ({
    day,
    suits: suits(day, muscle),
    room: limit - minutes,
  });
  return dayFacts(plan)
    .map(fit)
    .reduce((best, next) =>
      next.suits !== best.suits
        ? next.suits
          ? next
          : best
        : next.room > best.room
          ? next
          : best,
    ).day;
}

/**
 * What someone chose to leave as it is, without what no longer applies to this
 * week. Gaps, low counts and repeats go unsaid while a day is unfinished, so
 * those stay until it is filled. What stops a save cannot be put away.
 */
export function stillAway(
  plan: Plan,
  looks: readonly { id: string; blocks?: boolean }[],
  away: Iterable<string>,
): string[] {
  const applies = new Set(
    looks.filter(({ blocks }) => !blocks).map(({ id }) => id),
  );
  const complete = isComplete(plan);
  return [...away].filter(
    (id) => applies.has(id) || (!complete && /^(gap|low|repeat):/.test(id)),
  );
}

/* Training settings. They change the advice and never a workout. */

export const goalNames: Record<Profile["goal"], string> = {
  balanced: "Balanced growth",
  specialize: "Focus on chosen muscles",
  maintain: "Maintenance",
};
export const levelNames: Record<Priority, string> = {
  emphasize: "Focus",
  grow: "Grow",
  maintain: "Hold",
  off: "Off",
};

export function timeName(plan: Plan): string {
  const limits = plan.days.map((day) => dayLimit(plan, day));
  const [low, high] = [Math.min(...limits), Math.max(...limits)];
  return `${low === high ? low : `${low}–${high}`} min`;
}

/** Everything the advice rests on, the facts that change most often first. */
export const settingsSummary = (plan: Plan): string[] => {
  const { profile } = plan;
  return [
    `${gymName(profile)} · ${timeName(plan)}`,
    [
      goalNames[profile.goal],
      capital(profile.experience),
      ...(profile.goal === "maintain" ? [] : [volumeNames[levelOf(profile)]]),
      ...(profile.cutting ? ["Calorie deficit"] : []),
    ].join(" · "),
    `${profile.rir} in reserve · ${profile.buildingPasses} building weeks`,
  ];
};

/** Lifts in the week that the settings now rule out. */
export const ruledOut = (plan: Plan): string[] => [
  ...new Set(
    plan.days.flatMap((day) =>
      day.slots
        .filter((slot) => !available(plan.profile, slot.exerciseId))
        .map((slot) => slot.exerciseId),
    ),
  ),
];

/** Answers about benches and stations stand. New ones start as assumed. */
export function toggleEquipment(profile: Profile, type: Equipment): Profile {
  const next = {
    ...profile,
    equipment: equipment.filter(
      (x) => profile.equipment.includes(x) !== (x === type),
    ),
  };
  return profile.accessories ? applySetup(next, confirmedFrom(profile)) : next;
}

/** `shown` is what the list had ticked, also when it was never answered. */
export const toggleAccessory = (
  profile: Profile,
  item: Accessory,
  shown: readonly Accessory[],
): Profile => ({
  ...profile,
  accessories: shown.includes(item)
    ? shown.filter((a) => a !== item)
    : [...shown, item],
});

/** The goal follows the muscles. At least one of them is always trained. */
export function setPriority(
  profile: Profile,
  muscle: Muscle,
  level: Priority,
): Profile {
  const priorities = { ...profile.priorities, [muscle]: level };
  return Object.values(priorities).every((p) => p === "off")
    ? profile
    : reconcileGoal({ ...profile, priorities });
}

/** "2 focus, 8 grow, 4 off" */
export const prioritySummary = (profile: Profile): string =>
  (["emphasize", "grow", "maintain", "off"] as const)
    .map((level) => ({
      level,
      count: muscleOrder.filter((m) => profile.priorities[m] === level).length,
    }))
    .filter(({ count }) => count)
    .map(({ level, count }) => `${count} ${levelNames[level].toLowerCase()}`)
    .join(", ");
