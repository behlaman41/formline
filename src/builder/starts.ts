import { exercise, type Plan, type State } from "../model";
import { isGeneratedName } from "../planning/explain";
import { MAX_DAYS, MAX_SETS, newId } from "../setup/edit";
import { MIN_DAYS } from "../setup/schedule";
import type { Shape } from "./lifts";
import { createDraft, nameDay, PLAN_NAME, type Draft } from "./model";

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
export function copyPlan({ plan }: State): Draft {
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
  };
}
