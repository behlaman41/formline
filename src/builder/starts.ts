import {
  exercise,
  muscles,
  type Muscle,
  type Plan,
  type State,
} from "../model";
import { directSets, label, plural, setsByMuscle } from "../planning/dose";
import { isGeneratedName } from "../planning/explain";
import { MAX_DAYS, MAX_SETS, newId } from "../setup/edit";
import { MIN_DAYS } from "../setup/schedule";
import type { Shape } from "./lifts";
import { counted, createDraft, nameDay, PLAN_NAME, type Draft } from "./model";

/* What a split can start from, besides a number of empty days. */

/** Names for the days, in order. The lifts are always the lifter’s own. */
export interface Template {
  name: string;
  days: readonly Shape[];
}

export const templates: readonly Template[] = [
  { name: "Full body", days: ["Full body", "Full body"] },
  { name: "Push / Pull / Legs", days: ["Push", "Pull", "Legs"] },
  { name: "Upper / Lower", days: ["Upper", "Lower", "Upper", "Lower"] },
  {
    name: "Upper / Lower / Push / Pull / Legs",
    days: ["Upper", "Lower", "Push", "Pull", "Legs"],
  },
  {
    name: "Push / Pull / Legs twice",
    days: ["Push", "Pull", "Legs", "Push", "Pull", "Legs"],
  },
];

/** The same empty week as a number gives, with its days named. */
export function templateDraft({ days }: Template, state: State | null): Draft {
  const blank = createDraft(days.length, state);
  return {
    ...blank.plan.days.reduce(
      (d, { id }, i) => nameDay(d, id, days[i], true),
      blank,
    ),
    shortlist: days[0],
  };
}

/** The names it will give, read from the draft it makes. */
export const templateDays = (template: Template): string[] =>
  templateDraft(template, null).plan.days.map((day) => day.name);

/**
 * Why a copy could not be the same plan, or null. Backups and older versions
 * can hold plans that the builder would have to change to open or save.
 */
export function copyProblem({ days, profile }: Plan): string | null {
  if (days.length < MIN_DAYS || days.length > MAX_DAYS)
    return `It has ${days.length} ${days.length === 1 ? "day" : "days"}, and a split has ${MIN_DAYS} to ${MAX_DAYS}.`;
  // Weekdays go by position. With another number, some belong to no workout.
  if (profile.schedule && profile.schedule.length !== days.length)
    return "Its weekdays don’t match its workouts.";
  for (const [i, day] of days.entries()) {
    if (!day.name.trim()) return `Workout ${i + 1} has no name.`;
    const seen = new Set<string>();
    for (const { exerciseId, sets } of day.slots) {
      const { name } = exercise(exerciseId);
      if (seen.has(exerciseId)) return `${day.name} has ${name} twice.`;
      seen.add(exerciseId);
      if (sets > MAX_SETS)
        return `${name} on ${day.name} has ${sets} sets, and a split has up to ${MAX_SETS}.`;
    }
  }
  return null;
}

/**
 * The plan in use as a split of its own, open in Week. It takes the workouts and
 * training settings, and nothing that belongs to the block or its log. Every ID
 * is new, so neither can change the other. Call it once `copyProblem` is null.
 */
export const copyPlan = ({ plan }: State): Draft => copyOf(plan);

/**
 * Any plan as a split of its own, such as a suggestion that is not saved yet.
 * `reuseWeights` is the starting-weight choice that was made for it.
 */
export function copyOf(plan: Plan, reuseWeights = false): Draft {
  const blank = createDraft(plan.days.length, null);
  const taken = plan.days.flatMap((day) => [
    day.id,
    ...day.slots.map((slot) => slot.id),
  ]);
  const fresh = (prefix: string) => {
    const id = newId(prefix, taken);
    taken.push(id);
    return id;
  };
  const shapes: Draft["shapes"] = {};
  const days = plan.days.map(({ name, slots }, i) => {
    const id = fresh("day");
    // Another number than its place has was chosen, so it is not renumbered.
    if (name !== `Day ${i + 1}` && /^Day \d+$/.test(name)) shapes[id] = "";
    return {
      id,
      name,
      slots: slots.map(({ exerciseId, sets, increment }) => ({
        id: fresh("slot"),
        exerciseId,
        sets,
        ...(increment !== undefined && { increment }),
      })),
    };
  });
  return {
    ...blank,
    plan: {
      ...blank.plan,
      // A name Formline made up describes the plan as it was suggested.
      name:
        !plan.name.trim() || isGeneratedName(plan.profile, plan.name)
          ? PLAN_NAME
          : plan.name,
      profile: { ...structuredClone(plan.profile), days: days.length },
      days,
    },
    dayId: days[0].id,
    view: "week",
    shapes,
    reuseWeights,
  };
}

/** A muscle whose sets the builder counts otherwise than a suggestion does. */
export interface CountChange {
  muscle: Muscle;
  before: number;
  after: number;
}

/**
 * A suggestion counts each lift for the muscle it was picked for. The builder
 * counts what a lift trains directly, so a dip counts for chest there too.
 */
export function countChanges(plan: Plan): CountChange[] {
  const { days } = counted(plan);
  const before = setsByMuscle(days);
  const after = directSets(days);
  return muscles
    .map((muscle) => ({
      muscle,
      before: before[muscle] ?? 0,
      after: after[muscle] ?? 0,
    }))
    .filter((c) => c.before !== c.after);
}

/** "chest 10 → 14 sets, triceps 8 → 6 sets". */
export const countText = (changes: CountChange[]): string =>
  changes
    .map((c) => `${label(c.muscle)} ${c.before} → ${plural(c.after, "set")}`)
    .join(", ");

/** What goes when a draft is replaced or deleted, in its own words. */
export function lossOf({ plan }: Draft): string {
  const lifts = plan.days.flatMap((day) => day.slots).length;
  return `${plan.name}, ${plural(plan.days.length, "day")} and ${lifts ? plural(lifts, "exercise") : "no exercises yet"}`;
}
