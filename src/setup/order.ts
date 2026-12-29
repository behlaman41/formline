import { exercise, type Day, type Plan, type Profile } from "../model";
import { movement, mustPrecede, pattern, sequenceDay } from "../movements";
import { arrange } from "../planning/focused";

/**
 * A close-grip bench that someone does before a lighter chest press, such as one
 * with dumbbells. The planner always starts with the chest press, but this way
 * round is just as good: the heavier lift goes first.
 */
const leadsHeavy = (first: string, second: string) =>
  first === "close-grip-bench" &&
  exercise(second).muscleGroup === "chest" &&
  pattern(second) === "horizontal_push" &&
  movement(second).demand < movement(first).demand;

/** Leaves such a lift in front of the lighter one. */
function keepHeavy(day: Day, next: Day): Day {
  const at = day.slots.findIndex((s, i) =>
    day.slots.slice(i + 1).some((x) => leadsHeavy(s.exerciseId, x.exerciseId)),
  );
  if (at < 0) return next;
  const heavy = day.slots[at];
  const later = new Set(
    day.slots
      .slice(at + 1)
      .filter((x) => leadsHeavy(heavy.exerciseId, x.exerciseId))
      .map((x) => x.id),
  );
  const slots = next.slots.filter((s) => s.id !== heavy.id);
  const to = slots.findIndex((s) => later.has(s.id));
  if (to >= next.slots.findIndex((s) => s.id === heavy.id)) return next;
  slots.splice(to, 0, heavy);
  const moved = { ...next, slots };
  return orderNote(moved) ? next : moved;
}

const orderFor = (day: Day, profile: Profile) =>
  keepHeavy(
    day,
    profile.splitStyle === "focused"
      ? arrange(day, profile)
      : sequenceDay(day, profile),
  );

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

/** An earlier lift that tires a later one, and should not. */
export const tires = (early: string, late: string) =>
  mustPrecede(late, early) && !leadsHeavy(early, late);

/** The first pair where an earlier exercise tires a later one, in plain words. */
export function orderNote(day: Day): string | null {
  for (let i = 0; i < day.slots.length; i++)
    for (let j = i + 1; j < day.slots.length; j++) {
      const [early, late] = [day.slots[i].exerciseId, day.slots[j].exerciseId];
      if (tires(early, late))
        return `${exercise(early).name} comes before ${exercise(late).name}, so you may manage fewer reps on the second.`;
    }
  return null;
}
