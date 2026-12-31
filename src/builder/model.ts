import { exercise, hasExercise, muscles } from "../model";
import type { Day, Muscle, Plan, Slot, State } from "../model";
import { CHOSEN_REASON, defaultProfile, directSets } from "../planning/dose";
import { defaultVolume } from "../planning/levels";
import { planWarnings } from "../planner";
import {
  addDay,
  addSlot,
  MAX_DAYS,
  MAX_SETS,
  moveDay,
  musclesProblem,
  newId,
  patchSlot,
  removeDay,
  removeSlot,
} from "../setup/edit";
import { applySetup } from "../setup/equipment";
import { MIN_DAYS, startSchedule, withoutSchedule } from "../setup/schedule";
import { cleanedProfile } from "../setup/volume-meta";

/*
 * A split someone is building by hand. It never touches the live plan: it
 * becomes one only in `finalPlan`. Every function here is pure, returns a new
 * draft, and returns the same one when there is nothing to change.
 */

export type Draft = {
  plan: Plan;
  /** The day that picks go to. */
  dayId: string;
  view: "lifts" | "day" | "week";
  filter: "browse" | "muscle" | "search";
  query: string;
  muscle?: Muscle;
  /** The shape whose lifts come first in Browse, whatever day is open. */
  shortlist?: string;
  /* Where each list was left, in pixels from its top. */
  /** Browse. */
  scroll: number;
  /** The lifts of `muscle`. */
  muscleScroll?: number;
  /** The results for `query`. */
  searchScroll?: number;
  /** The day in `dayId`. */
  dayScroll?: number;
  weekScroll?: number;
  /* How Week was left. */
  /** The observations someone put away. */
  dismissed?: string[];
  /** The findings of `review` that someone keeps as they are, by ID. */
  kept?: string[];
  /** Whether "Also trained" is open. */
  alsoOpen?: boolean;
  /**
   * By day ID: the name Formline supplied, without its letter. Empty for a name
   * that only looks supplied, such as a typed Day 3 or a copied one that comes
   * first.
   */
  shapes: Record<string, string>;
  /**
   * By slot ID: what someone typed for a lift that is not in the library. Its
   * slot has an empty `exerciseId`, so pass a plan through `counted` before
   * giving it to anything that looks exercises up.
   */
  unknown: Record<string, string>;
  /**
   * By day ID: the lifts a day had when someone finished it. Read it with
   * `dayState`, because a day that changed since is not done any more. A day
   * that loses its last lift loses this too, and starts anew.
   */
  done?: Record<string, string>;
  reuseWeights: boolean;
  acceptedFocus?: boolean;
  /** The muscles that `acceptedFocus` was about. Written by `settle`. */
  acceptedFor?: Muscle[];
};

export type BuilderProps = {
  draft: Draft;
  update: (next: Draft) => void;
  /** The training log, or null before the first plan. */
  state: State | null;
  onExit: () => void;
  onSave: () => void;
  /** Asks first. */
  onDelete: () => void;
  /** Whether the newest changes are on the device, not only in this window. */
  saved: boolean;
  error?: string;
  retry: () => void;
  saving?: boolean;
};

export const PLAN_NAME = "My split";
export { CHOSEN_REASON };

const letters = ["A", "B", "C", "D", "E", "F"];

/* Reading a draft */

export const currentDay = (d: Draft): Day =>
  d.plan.days.find((day) => day.id === d.dayId) ?? d.plan.days[0];

const isKnown = (slot: Slot) => hasExercise(slot.exerciseId);

/** The plan without lifts that still need a match, for every total and check. */
export const counted = (plan: Plan): Plan =>
  plan.days.every((day) => day.slots.every(isKnown))
    ? plan
    : {
        ...plan,
        days: plan.days.map((day) => ({
          ...day,
          slots: day.slots.filter(isKnown),
        })),
      };

/** Focus muscles that no lift in the week trains directly. */
export function missingFocus({ plan }: Draft): Muscle[] {
  const sets = directSets(counted(plan).days);
  return muscles.filter(
    (m) => plan.profile.priorities[m] === "emphasize" && !sets[m],
  );
}

const hasLift = (day: Day, exerciseId: string) =>
  day.slots.some((slot) => slot.exerciseId === exerciseId);

/* Names */

const isNumber = (name: string) => /^Day \d+$/.test(name);

/** Neither Formline nor the lifter has named this day yet. */
export const isUnnamed = (d: Draft, day: Day): boolean =>
  !Object.hasOwn(d.shapes, day.id) && isNumber(day.name);

/**
 * Numbers the unnamed days by position and letters the supplied names that
 * repeat. A letter stays with its day, so moving Upper B first shows that it
 * moved. Names someone typed are left alone.
 */
function relabel(d: Draft): Draft {
  const { days } = d.plan;
  const names = new Map<string, string>();
  const groups = new Map<string, Day[]>();
  days.forEach((day, i) => {
    const shape = d.shapes[day.id];
    if (shape) groups.set(shape, [...(groups.get(shape) ?? []), day]);
    else if (isUnnamed(d, day)) names.set(day.id, `Day ${i + 1}`);
  });
  for (const [shape, group] of groups) {
    if (group.length === 1) {
      names.set(group[0].id, shape);
      continue;
    }
    const taken = new Set<string>();
    const waiting: Day[] = [];
    for (const day of group) {
      const letter = letters.find((l) => day.name === `${shape} ${l}`);
      if (!letter || taken.has(letter)) waiting.push(day);
      else {
        taken.add(letter);
        names.set(day.id, day.name);
      }
    }
    for (const day of waiting) {
      const letter = letters.find((l) => !taken.has(l)) ?? "";
      taken.add(letter);
      names.set(day.id, `${shape} ${letter}`.trim());
    }
  }
  if (days.every((day) => (names.get(day.id) ?? day.name) === day.name))
    return d;
  return {
    ...d,
    plan: {
      ...d.plan,
      days: days.map((day) => ({
        ...day,
        name: names.get(day.id) ?? day.name,
      })),
    },
  };
}

/** `automatic` when Formline supplied the name, such as Upper from a shortcut. */
export function nameDay(
  d: Draft,
  id: string,
  name: string,
  automatic: boolean,
): Draft {
  const clean = name.trim();
  if (!clean || !d.plan.days.some((day) => day.id === id)) return d;
  const { [id]: _, ...shapes } = d.shapes;
  if (automatic) shapes[id] = clean;
  // Without this it would be taken for the number of a place.
  else if (isNumber(clean)) shapes[id] = "";
  return relabel({
    ...d,
    shapes,
    plan: {
      ...d.plan,
      days: d.plan.days.map((day) =>
        day.id === id ? { ...day, name: clean } : day,
      ),
    },
  });
}

export const renamePlan = (d: Draft, name: string): Draft =>
  name.trim() ? { ...d, plan: { ...d.plan, name: name.trim() } } : d;

/* The start */

/** An empty week. It keeps how someone trains, but none of their workouts. */
export function createDraft(count: number, state: State | null): Draft {
  const days = Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.round(count)));
  const known = state?.plan.profile;
  const profile = withoutSchedule(
    known ? structuredClone(known) : applySetup(defaultProfile(), {}),
  );
  const ids: string[] = [];
  for (let i = 0; i < days; i++) ids.push(newId("day", ids));
  return {
    plan: {
      name: PLAN_NAME,
      profile: {
        ...profile,
        days,
        volume: profile.volume ?? defaultVolume(profile.experience),
      },
      days: ids.map((id, i) => ({ id, name: `Day ${i + 1}`, slots: [] })),
      reasons: [CHOSEN_REASON],
      warnings: [],
    },
    dayId: ids[0],
    view: "lifts",
    filter: "browse",
    query: "",
    scroll: 0,
    shapes: {},
    unknown: {},
    reuseWeights: false,
  };
}

/* Days */

export const openDay = (d: Draft, dayId: string): Draft =>
  dayId === d.dayId || !d.plan.days.some((day) => day.id === dayId)
    ? d
    : { ...d, dayId };

/** A day that is copied into or removed has nothing left that was finished. */
function withoutMark(d: Draft, dayId: string): Draft {
  if (!d.done || !Object.hasOwn(d.done, dayId)) return d;
  const { done, ...rest } = d;
  const { [dayId]: _, ...others } = done;
  return Object.keys(others).length ? { ...rest, done: others } : rest;
}

/** Nor has a day without lifts. The same draft when there is no such mark. */
export const withoutEmptyMarks = (d: Draft): Draft =>
  d.plan.days.reduce(
    (next, day) => (day.slots.length ? next : withoutMark(next, day.id)),
    d,
  );

/** Fills an empty day with the lifts of another, as separate lifts. */
export function copyDay(d: Draft, sourceId: string, targetId: string): Draft {
  const source = d.plan.days.find((day) => day.id === sourceId);
  const target = d.plan.days.find((day) => day.id === targetId);
  if (!source || !target || source === target) return d;
  if (!source.slots.length || target.slots.length) return d;
  const taken = d.plan.days.flatMap((day) => day.slots.map((s) => s.id));
  const unknown = { ...d.unknown };
  const slots = source.slots.map((slot) => {
    const id = newId("slot", taken);
    taken.push(id);
    if (Object.hasOwn(d.unknown, slot.id)) unknown[id] = d.unknown[slot.id];
    return { ...slot, id };
  });
  const shapes = { ...d.shapes };
  // A name someone typed for the empty day wins over the one it copies.
  const typed = !shapes[targetId] && !isUnnamed(d, target);
  if (shapes[sourceId] && !typed) shapes[targetId] = shapes[sourceId];
  return relabel({
    ...withoutMark(d, targetId),
    shapes,
    unknown,
    dayId: targetId,
    view: "day",
    plan: {
      ...d.plan,
      days: d.plan.days.map((day) =>
        day.id === targetId ? { ...day, slots } : day,
      ),
    },
  });
}

/** What a saved plan can hold for a weekday. */
const fitLimit = (minutes: number) =>
  Math.min(120, Math.max(20, Math.round(minutes)));

/**
 * Weekdays start with the time that was set without them, which an older plan
 * can have outside of what a weekday can. That time itself stays as it is.
 */
function fitLimits(plan: Plan): Plan {
  const { schedule } = plan.profile;
  if (!schedule?.some((day) => fitLimit(day.minutes) !== day.minutes))
    return plan;
  const fitted = schedule.map((day) => ({
    ...day,
    minutes: fitLimit(day.minutes),
  }));
  return { ...plan, profile: { ...plan.profile, schedule: fitted } };
}

/** Gives the days weekdays, starting from the example week. */
export const startWeekdays = (plan: Plan): Plan =>
  fitLimits(startSchedule(plan));

/** Null when the week is full. */
export function addDraftDay(d: Draft): Draft | null {
  const added = addDay(d.plan);
  return added && relabel({ ...d, plan: fitLimits(added.plan) });
}

/** Time limits and weekdays stay with their place in the week. */
export const moveDraftDay = (d: Draft, dayId: string, to: number): Draft =>
  relabel({ ...d, plan: moveDay(d.plan, dayId, to) });

/** Two days always remain. To undo, put the earlier draft back. */
export function removeDraftDay(d: Draft, dayId: string): Draft {
  const at = d.plan.days.findIndex((day) => day.id === dayId);
  if (at < 0 || d.plan.days.length <= MIN_DAYS) return d;
  const plan = removeDay(d.plan, dayId);
  const { [dayId]: _, ...shapes } = d.shapes;
  const unknown = { ...d.unknown };
  for (const slot of d.plan.days[at].slots) delete unknown[slot.id];
  return relabel({
    ...withoutMark(d, dayId),
    plan,
    shapes,
    unknown,
    dayId:
      d.dayId === dayId
        ? plan.days[Math.min(at, plan.days.length - 1)].id
        : d.dayId,
  });
}

/* Lifts */

/** Adds to the current day, after what is there. Once per day at most. */
export function addLift(d: Draft, exerciseId: string): Draft {
  const day = currentDay(d);
  if (!hasExercise(exerciseId) || hasLift(day, exerciseId)) return d;
  return { ...d, plan: addSlot(d.plan, day.id, exerciseId) };
}

/** Keeps a lift the library does not have, uncounted until it is matched. */
export function addUnknown(d: Draft, label: string): Draft {
  const clean = label.trim();
  const day = currentDay(d);
  const same = (slot: Slot) =>
    d.unknown[slot.id]?.toLowerCase() === clean.toLowerCase();
  if (!clean || day.slots.some(same)) return d;
  const id = newId(
    "slot",
    d.plan.days.flatMap((x) => x.slots.map((s) => s.id)),
  );
  const slot: Slot = { id, exerciseId: "", sets: 3 };
  return {
    ...d,
    unknown: { ...d.unknown, [id]: clean },
    plan: {
      ...d.plan,
      days: d.plan.days.map((x) =>
        x.id === day.id ? { ...x, slots: [...x.slots, slot] } : x,
      ),
    },
  };
}

const dayOf = (d: Draft, slotId: string) =>
  d.plan.days.find((day) => day.slots.some((slot) => slot.id === slotId));

export function removeLift(d: Draft, slotId: string): Draft {
  const day = dayOf(d, slotId);
  if (!day) return d;
  const { [slotId]: _, ...unknown } = d.unknown;
  return withoutEmptyMarks({
    ...d,
    unknown,
    plan: removeSlot(d.plan, day.id, slotId),
  });
}

/** Keeps the place and the sets. Also how an unknown lift gets its match. */
export function swapLift(d: Draft, slotId: string, exerciseId: string): Draft {
  const day = dayOf(d, slotId);
  if (!day || !hasExercise(exerciseId) || hasLift(day, exerciseId)) return d;
  const { [slotId]: _, ...unknown } = d.unknown;
  return {
    ...d,
    unknown,
    plan: patchSlot(d.plan, day.id, slotId, {
      exerciseId,
      increment: undefined,
    }),
  };
}

/** Moves a lift to the end of another day, unless that day already has it. */
export function moveLift(d: Draft, slotId: string, dayId: string): Draft {
  const from = dayOf(d, slotId);
  const to = d.plan.days.find((day) => day.id === dayId);
  const slot = from?.slots.find((s) => s.id === slotId);
  if (!from || !to || !slot || from === to) return d;
  if (isKnown(slot) && hasLift(to, slot.exerciseId)) return d;
  return withoutEmptyMarks({
    ...d,
    plan: {
      ...d.plan,
      days: d.plan.days.map((day) =>
        day === from
          ? { ...day, slots: day.slots.filter((s) => s !== slot) }
          : day === to
            ? { ...day, slots: [...day.slots, slot] }
            : day,
      ),
    },
  });
}

/* Leaving a focus muscle without direct work */

const covers = (d: Draft) =>
  !!d.acceptedFocus &&
  missingFocus(d).every((m) => d.acceptedFor?.includes(m) ?? false);

/** The lifter agrees to the focus muscles that have no direct work now. */
export const acceptFocus = (d: Draft): Draft => ({
  ...d,
  acceptedFocus: true,
  acceptedFor: missingFocus(d),
});

/**
 * Run on every change, after which a yes counts only for what it was about. A
 * muscle that is trained again, or no longer a focus, has to be asked about
 * anew if its work goes away later.
 */
export function settle(before: Draft, next: Draft): Draft {
  if (!next.acceptedFocus) {
    if (next.acceptedFocus === undefined && !next.acceptedFor) return next;
    const { acceptedFocus: _, acceptedFor: __, ...rest } = next;
    return rest;
  }
  if (!before.acceptedFocus || !next.acceptedFor) return acceptFocus(next);
  const missing = missingFocus(next);
  if (!missing.length || !covers(next)) {
    const { acceptedFocus: _, acceptedFor: __, ...rest } = next;
    return rest;
  }
  return missing.length === next.acceptedFor.length
    ? next
    : { ...next, acceptedFor: missing };
}

/* Saving */

const namesOf = (labels: string[]) =>
  labels.length < 3
    ? labels.join(" and ")
    : `${labels[0]}, ${labels[1]} and ${labels.length - 2} more`;

const spoken = (muscle: Muscle) => muscle.replace(/_/g, " ");

/** What stops this split from becoming the plan, or null. */
export function saveProblem(d: Draft): string | null {
  const { days, profile } = d.plan;
  if (days.length < MIN_DAYS || days.length > MAX_DAYS)
    return `A split has ${MIN_DAYS} to ${MAX_DAYS} days.`;
  const unmatched = days.flatMap((day) =>
    day.slots
      .filter((slot) => !isKnown(slot))
      .map((slot) => d.unknown[slot.id] ?? "a lift"),
  );
  if (unmatched.length)
    return `Choose a library lift for ${namesOf(unmatched)}, or remove ${unmatched.length === 1 ? "it" : "them"}.`;
  const empty = days.find((day) => !day.slots.length);
  if (empty) return `Add a lift to ${empty.name}, or remove the day.`;
  for (const day of days) {
    const seen = new Set<string>();
    for (const { exerciseId, sets, increment } of day.slots) {
      const { name } = exercise(exerciseId);
      if (seen.has(exerciseId)) return `${day.name} has ${name} twice.`;
      seen.add(exerciseId);
      if (!Number.isInteger(sets) || sets < 1 || sets > MAX_SETS)
        return `${name} on ${day.name} needs 1 to ${MAX_SETS} sets.`;
      if (
        increment !== undefined &&
        !(Number.isFinite(increment) && increment > 0)
      )
        return `${name} on ${day.name} needs a weight step above zero.`;
    }
  }
  const muscles = musclesProblem(profile);
  if (muscles) return muscles;
  const missing = missingFocus(d);
  if (missing.length && !covers(d))
    return `${namesOf(missing.map(spoken)).replace(/^./, (c) => c.toUpperCase())} ${missing.length === 1 ? "is a focus but has" : "are a focus but have"} no direct sets. Add a lift, or accept the gap.`;
  return null;
}

/** The split as a plan like any other. Call it once `saveProblem` is null. */
export function finalPlan(d: Draft): Plan {
  const days: Day[] = d.plan.days.map((day, i) => ({
    id: day.id,
    name: day.name.trim() || `Day ${i + 1}`,
    slots: day.slots.map(({ id, exerciseId, sets, increment }) => ({
      id,
      exerciseId,
      sets,
      ...(increment !== undefined && { increment }),
    })),
  }));
  const { schedule } = d.plan.profile;
  const profile = cleanedProfile({ ...d.plan.profile, days: days.length });
  const plan: Plan = {
    name: d.plan.name.trim() || PLAN_NAME,
    // Weekdays go by position, so they mean nothing for another day count.
    profile:
      schedule && schedule.length !== days.length
        ? withoutSchedule(profile)
        : profile,
    days,
    reasons: [CHOSEN_REASON],
    warnings: [],
  };
  return { ...plan, warnings: planWarnings(plan) };
}
