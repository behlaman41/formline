import {
  exercise,
  hasExercise,
  type Day,
  type Exercise,
  type Muscle,
  type Plan,
  type Slot,
} from "../model";
import { dayMinutes, directSets } from "../planning/dose";
import { move, parseStep, same } from "../setup/edit";
import { suggestedOrder } from "../setup/order";
import { counted, missingFocus, withoutEmptyMarks, type Draft } from "./model";

/* What Day and the lift editor need besides the draft model: the numbers a
   change leads to, the order of a day, and a way back. A lift that is not in the
   library has no exercise, so nothing here looks one up without asking first. */

export interface Found {
  day: Day;
  slot: Slot;
  index: number;
}

export function findSlot(plan: Plan, slotId: string): Found | null {
  for (const day of plan.days) {
    const index = day.slots.findIndex((s) => s.id === slotId);
    if (index >= 0) return { day, slot: day.slots[index], index };
  }
  return null;
}

/** The library lift, or null for a name that is only kept in the draft. */
export const liftOf = (slot: Slot): Exercise | null =>
  hasExercise(slot.exerciseId) ? exercise(slot.exerciseId) : null;

export const nameOf = (draft: Draft, slot: Slot): string =>
  liftOf(slot)?.name ?? draft.unknown[slot.id] ?? "Unnamed lift";

export const range = (lift: Exercise) =>
  `${lift.repLow}–${lift.repHigh}${lift.isUnilateral ? " a side" : ""}`;

/* Numbers */

/** The estimate for one day of the whole draft, without uncounted lifts. */
export function minutesOf(plan: Plan, dayId: string): number {
  const day = counted(plan).days.find((d) => d.id === dayId);
  return day ? dayMinutes(day) : 0;
}

export const weekSets = (plan: Plan, muscle: Muscle): number =>
  directSets(counted(plan).days)[muscle] ?? 0;

// A number stays with its unit, and the arrow with what it leads to.
const kg = (n: number) => (n ? `${n}\u00a0kg` : "none");

/**
 * What becomes of a weight step set by hand when another lift takes the place.
 * `saved` is the one in the draft, when `was` is typed over it but not saved.
 */
export const stepText = ({
  was,
  saved,
  now,
}: {
  was: number;
  saved?: number;
  now: number;
}): string =>
  saved !== undefined
    ? `Weight step ${kg(was)} (saved ${kg(saved)}) →\u00a0${kg(now)}`
    : was === now
      ? `Weight step ${kg(now)}, as now`
      : `Weight step ${kg(was)} →\u00a0${kg(now)}`;

/* Edits */

export const withSlots = (plan: Plan, dayId: string, slots: Slot[]): Plan => ({
  ...plan,
  days: plan.days.map((d) => (d.id === dayId ? { ...d, slots } : d)),
});

/** Puts one lift at a place in its day, counted from 0. */
export function placeSlot(plan: Plan, slotId: string, to: number): Plan {
  const found = findSlot(plan, slotId);
  if (!found || found.index === to) return plan;
  return withSlots(plan, found.day.id, move(found.day.slots, found.index, to));
}

/** null while the text is no usable step. Empty means the library's own. */
export function readStep(
  text: string,
  standard: number,
): { increment: number | undefined } | null {
  if (!text.trim() || Number(text.trim().replace(",", ".")) === standard)
    return { increment: undefined };
  const increment = parseStep(text);
  return increment === null ? null : { increment };
}

/** The suggested sequence. What it knows nothing about stays where it is. */
export function suggestedSlots(plan: Plan, dayId: string): Slot[] | null {
  const day = plan.days.find((d) => d.id === dayId);
  const known = counted(plan).days.find((d) => d.id === dayId);
  if (!day || !known || known.slots.length < 2) return null;
  const next = suggestedOrder(known, plan.profile);
  if (!next) return null;
  let at = 0;
  return day.slots.map((s) => (liftOf(s) ? next.slots[at++] : s));
}

/* Undo */

/** A change and what it takes to go back, whatever happens elsewhere. */
export interface Change {
  text: string;
  /** The row it was made at, or a plain word for a place on the screen. */
  at: string;
  dayId: string;
  /** Where the row was, when it is not on that day any more. */
  gone?: number;
  time: number;
  days: { id: string; before: Slot[]; after: Slot[] }[];
  /** Names that were kept for the lifts it touched. */
  labels: Draft["unknown"];
  /** What days were finished with, if it took their last lift. */
  marks?: Draft["done"];
  /** Focus muscles that were left without work on purpose. */
  accepted?: Muscle[];
}

export function changeOf(
  before: Draft,
  after: Draft,
  { text, at, dayId }: Pick<Change, "text" | "at" | "dayId">,
): Change {
  const slots = (draft: Draft, id: string) =>
    draft.plan.days.find((d) => d.id === id)?.slots ?? [];
  const was = slots(before, dayId).findIndex((s) => s.id === at);
  const stays = slots(after, dayId).some((s) => s.id === at);
  // A swap can empty a day and fill it again, so its lifts alone do not tell.
  const marks = Object.entries(before.done ?? {}).filter(
    ([id]) => !Object.hasOwn(after.done ?? {}, id),
  );
  return {
    text,
    at,
    dayId,
    gone: was >= 0 && !stays ? was : undefined,
    time: Date.now(),
    days: before.plan.days
      .map(({ id, slots: old }) => ({
        id,
        before: old,
        after: slots(after, id),
      }))
      .filter((d) => !same(d.before, d.after)),
    labels: Object.fromEntries(
      Object.entries(before.unknown).filter(([id]) => !(id in after.unknown)),
    ),
    marks: marks.length ? Object.fromEntries(marks) : undefined,
    accepted: before.acceptedFocus ? before.acceptedFor : undefined,
  };
}

/**
 * The draft without that change, or null when a later one is in its way. Names,
 * other days and where someone is now stay as they are.
 */
export function undoChange(draft: Draft, change: Change): Draft | null {
  const current = new Map(draft.plan.days.map((d) => [d.id, d.slots]));
  if (!change.days.every((d) => same(current.get(d.id), d.after))) return null;
  const back = new Map(change.days.map((d) => [d.id, d.before]));
  // It can also take the last lift, from a day that was finished since.
  const next = withoutEmptyMarks({
    ...draft,
    ...(change.marks && { done: { ...draft.done, ...change.marks } }),
    plan: {
      ...draft.plan,
      days: draft.plan.days.map((d) => ({
        ...d,
        slots: back.get(d.id) ?? d.slots,
      })),
    },
    unknown: { ...draft.unknown, ...change.labels },
  });
  // A yes comes back only for the very gaps it was about.
  const { accepted } = change;
  const missing = missingFocus(next);
  return accepted &&
    !next.acceptedFocus &&
    missing.length > 0 &&
    missing.every((m) => accepted.includes(m))
    ? { ...next, acceptedFocus: true, acceptedFor: accepted }
    : next;
}
