import { hasExercise, type Day } from "../model";
import { shapeOf } from "./lifts";
import type { Draft } from "./model";

/*
 * The days someone said are finished. A mark is what the day held at that
 * moment, so any change to its lifts opens the day again and an Undo closes it.
 * It goes with the last lift: what is put on an empty day was never finished.
 * Marks belong to the draft on this device: no plan, copy or check knows them.
 */

export type DayState = "empty" | "open" | "changed" | "done";

const markOf = ({ slots }: Day): string =>
  JSON.stringify(
    slots.map(({ exerciseId, sets, increment }) => [
      exerciseId,
      sets,
      increment ?? null,
    ]),
  );

/** It has lifts, and the library knows them all. */
const canFinish = ({ slots }: Day): boolean =>
  slots.length > 0 && slots.every((slot) => hasExercise(slot.exerciseId));

/** `changed` is a day that was done, until its lifts became others. */
export function dayState(d: Draft, day: Day): DayState {
  if (!day.slots.length) return "empty";
  if (!d.done || !Object.hasOwn(d.done, day.id)) return "open";
  return canFinish(day) && d.done[day.id] === markOf(day) ? "done" : "changed";
}

/** The next day in the week that is not done, from the start after the end. */
export function nextOpenDay(d: Draft, fromId: string): Day | null {
  const { days } = d.plan;
  const at = days.findIndex((day) => day.id === fromId);
  return (
    [...days.slice(at + 1), ...days.slice(0, Math.max(at, 0))].find(
      (day) => dayState(d, day) !== "done",
    ) ?? null
  );
}

/** Nothing of what was looked for on another day, and every list at its top. */
const cleared = {
  filter: "browse",
  query: "",
  muscle: undefined,
  shortlist: undefined,
  scroll: 0,
  muscleScroll: undefined,
  searchScroll: undefined,
  dayScroll: undefined,
} satisfies Partial<Draft>;

/** Opens a day from its top, where an empty one gets its first lifts. */
const enter = (d: Draft, day: Day): Draft => ({
  ...d,
  ...cleared,
  dayId: day.id,
  view: day.slots.length ? "day" : "lifts",
  shortlist: Object.hasOwn(d.shapes, day.id)
    ? shapeOf(d.shapes[day.id])
    : undefined,
});

/**
 * Marks a day as done and goes on to the next one that is not, or to Week after
 * the last. The same draft if the day is gone, empty or has an unmatched lift.
 */
export function finishDay(d: Draft, dayId: string): Draft {
  const day = d.plan.days.find((one) => one.id === dayId);
  if (!day || !canFinish(day)) return d;
  const marked = { ...d, done: { ...d.done, [dayId]: markOf(day) } };
  const next = nextOpenDay(marked, dayId);
  return next
    ? enter(marked, next)
    : { ...marked, ...cleared, dayId, view: "week", weekScroll: undefined };
}

/** Opens an empty day for its first lifts. The same draft for any other day. */
export function startDay(d: Draft, dayId: string): Draft {
  const day = d.plan.days.find((one) => one.id === dayId);
  return day && !day.slots.length ? enter(d, day) : d;
}

/* Storage */

function isMark(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const lifts: unknown = JSON.parse(value);
    return (
      Array.isArray(lifts) &&
      lifts.length > 0 &&
      lifts.every(
        (lift) =>
          Array.isArray(lift) &&
          lift.length === 3 &&
          typeof lift[0] === "string" &&
          !!lift[0].trim() &&
          typeof lift[1] === "number" &&
          (lift[2] === null || typeof lift[2] === "number"),
      ) &&
      // Written in any other way it could never match a day.
      JSON.stringify(lifts) === value
    );
  } catch {
    return false;
  }
}

/** The marks that can be read, for days that have lifts, or undefined. */
export function readMarks(value: unknown, days: readonly Day[]): Draft["done"] {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return undefined;
  const marks = Object.entries(value).filter(
    ([id, mark]) =>
      days.some((day) => day.id === id && day.slots.length) && isMark(mark),
  );
  return marks.length ? Object.fromEntries(marks) : undefined;
}
