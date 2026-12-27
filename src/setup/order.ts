import { exercise, type Day, type Plan, type Profile } from "../model";
import { mustPrecede, sequenceDay } from "../movements";
import { arrange } from "../planning/focused";

const orderFor = (day: Day, profile: Profile) =>
  profile.splitStyle === "focused"
    ? arrange(day, profile)
    : sequenceDay(day, profile);

/** The suggested order, or null when this day already follows it. */
export function suggestedOrder(day: Day, profile: Profile): Day | null {
  const next = orderFor(day, profile);
  return next.slots.every((s, i) => s.id === day.slots[i].id) ? null : next;
}

/** Applied only when someone asks for it. Sets, exercises and ids stay the same. */
export const resetOrder = (plan: Plan, dayId: string): Plan => ({
  ...plan,
  days: plan.days.map((d) => (d.id === dayId ? orderFor(d, plan.profile) : d)),
});

/** The first pair where an earlier exercise tires a later one, in plain words. */
export function orderNote(day: Day): string | null {
  for (let i = 0; i < day.slots.length; i++)
    for (let j = i + 1; j < day.slots.length; j++) {
      const [early, late] = [day.slots[i].exerciseId, day.slots[j].exerciseId];
      if (mustPrecede(late, early))
        return `${exercise(early).name} comes before ${exercise(late).name}, so you may manage fewer reps on the second.`;
    }
  return null;
}
