import { dayLimit, exercise, type Day } from "../model";
import { mustPrecede } from "../movements";
import { LEGS, dayMinutes, setsByMuscle } from "../planning/dose";
import { counted, moveLift, removeLift, type Draft } from "./model";
import { sideEffects } from "./observations";
import { findSlot } from "./slot-edits";
import { suits } from "./week-facts";

/* What a week would be with one lift on another day. It counts the lifts that
   are there and never goes by the name of a day. */

/** A number now and then. */
export interface Change {
  was: number;
  now: number;
}

export interface Side {
  day: Day;
  minutes: Change;
  limit: number;
  /** Direct sets for the muscle of the lift that moves. */
  sets: Change;
}

export interface Destination extends Side {
  /** Its place in the week, from 1. */
  number: number;
  /** It has this lift already, and a lift appears once per day. */
  taken: boolean;
  /** What it would join, by the sets that are there: its own half of the body,
      or the other one. */
  kind: "empty" | "same" | "legs" | "upper";
  /** What else would be worth a look on that day, and is not now. */
  effects: string[];
  /**
   * The one day to look at first. "match" trains this already or its half of
   * the body, has room and gets nothing worth a look. "room" only has room.
   */
  pick?: "match" | "room";
}

export interface Comparison {
  from: Side;
  to: Destination[];
}

/**
 * Every other day for one lift of the library. `was` is the week as it is kept,
 * `draft` the one that would move, with sets that may not be kept yet.
 */
export function compareMoves(
  was: Draft,
  draft: Draft,
  slotId: string,
): Comparison | null {
  const found = findSlot(draft.plan, slotId);
  if (!found) return null;
  const { exerciseId } = found.slot;
  const { muscleGroup: muscle } = exercise(exerciseId);
  const old = counted(was.plan);
  const side = (next: Draft, i: number): Side => {
    const [before, after] = [old.days[i], counted(next.plan).days[i]];
    const sets = (day: Day) => setsByMuscle([day])[muscle] ?? 0;
    return {
      day: draft.plan.days[i],
      minutes: { was: dayMinutes(before), now: dayMinutes(after) },
      limit: dayLimit(was.plan, before),
      sets: { was: sets(before), now: sets(after) },
    };
  };
  const to = draft.plan.days.flatMap((day, i): Destination[] => {
    if (day.id === found.day.id) return [];
    const next = moveLift(draft, slotId, day.id);
    const there = old.days[i];
    const base = side(next, i);
    // It goes last, so it may follow a lift that tires it.
    const early = there.slots.find((s) =>
      mustPrecede(exerciseId, s.exerciseId),
    );
    return [
      {
        ...base,
        number: i + 1,
        taken: next === draft,
        kind: !there.slots.length
          ? "empty"
          : base.sets.was || suits(there, muscle)
            ? "same"
            : LEGS.includes(muscle)
              ? "upper"
              : "legs",
        effects:
          next === draft
            ? []
            : [
                ...(early
                  ? [
                      `Comes after ${exercise(early.exerciseId).name}, so you may manage fewer reps.`,
                    ]
                  : []),
                ...sideEffects(draft.plan, next.plan, day.id, muscle),
              ],
      },
    ];
  });
  const room = ({ limit, minutes }: Side) => limit - minutes.now;
  const best = (days: Destination[]) =>
    days.reduce<Destination | undefined>(
      (a, b) => (a && room(a) >= room(b) ? a : b),
      undefined,
    );
  const fits = to.filter((x) => !x.taken && room(x) >= 0);
  const match = best(
    fits.filter(({ kind, effects }) => kind === "same" && !effects.length),
  );
  const first = match ?? best(fits);
  if (first) first.pick = match ? "match" : "room";
  return {
    from: side(removeLift(draft, slotId), draft.plan.days.indexOf(found.day)),
    to,
  };
}
