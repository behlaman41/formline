import {
  exercise,
  muscles,
  type Day,
  type Muscle,
  type Plan,
  type Priority,
  type Profile,
  type Slot,
} from "../model";
import { planWarnings } from "../planner";
import { scheduleWith, scheduleWithout } from "./schedule";

export const MAX_DAYS = 6;
export const MAX_SETS = 10;

export const muscleNames: Record<Muscle, string> = {
  chest: "Chest",
  back: "Back",
  side_delts: "Side delts",
  rear_delts: "Rear delts",
  front_delts: "Front delts",
  biceps: "Biceps",
  triceps: "Triceps",
  quads: "Quads",
  hamstrings: "Hamstrings",
  glutes: "Glutes",
  calves: "Calves",
  abs: "Abs",
  traps: "Traps",
  forearms: "Forearms",
};

export const EDITED_REASON =
  "You changed the original suggestion, so some of these reasons may describe exercises or days you have since edited.";

const clamp = (n: number, low: number, high: number) =>
  Math.min(high, Math.max(low, n));

export function newId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let id: string;
  do {
    id = `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  } while (used.has(id));
  return id;
}

/* Goal and muscle priorities */

export const canAllowCutAdditions = (profile: Profile): boolean =>
  profile.cutting && profile.goal !== "maintain";

/** Drops the extra-set opt-in when it no longer applies, so it never returns by itself. */
export function clearCutOptIn(profile: Profile): Profile {
  if (canAllowCutAdditions(profile) || !("allowCutAdditions" in profile))
    return profile;
  const { allowCutAdditions: _, ...rest } = profile;
  return rest;
}

/** Full volume for other muscles only means something in a focus plan. */
export function clearOtherVolume(profile: Profile): Profile {
  if (
    !("keepOtherVolume" in profile) ||
    (profile.goal === "specialize" && profile.keepOtherVolume)
  )
    return profile;
  const { keepOtherVolume: _, ...rest } = profile;
  return rest;
}

export function setGoal(profile: Profile, goal: Profile["goal"]): Profile {
  if (goal === profile.goal) return profile;
  const level: Priority = goal === "maintain" ? "maintain" : "grow";
  const priorities = { ...profile.priorities };
  for (const m of muscles) if (priorities[m] !== "off") priorities[m] = level;
  return clearOtherVolume(clearCutOptIn({ ...profile, goal, priorities }));
}

/** The goal follows the muscle choices, so the two can never contradict. */
export function reconcileGoal(profile: Profile): Profile {
  const chosen = muscles
    .map((m) => profile.priorities[m])
    .filter((p) => p !== "off");
  if (!chosen.length) return profile;
  const goal = chosen.includes("emphasize")
    ? "specialize"
    : chosen.every((p) => p === "maintain")
      ? "maintain"
      : "balanced";
  return goal === profile.goal
    ? profile
    : clearOtherVolume(clearCutOptIn({ ...profile, goal }));
}

export function musclesProblem(profile: Profile): string | null {
  const levels = muscles.map((m) => profile.priorities[m]);
  if (levels.every((p) => p === "off"))
    return "Choose at least one muscle to train.";
  if (profile.goal === "specialize" && !levels.includes("emphasize"))
    return "Set at least one muscle to Focus.";
  return null;
}

/* Plan edits. Every function returns a new plan and leaves untouched ids alone. */

export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(clamp(to, 0, next.length), 0, item);
  return next;
}

const withDays = (plan: Plan, days: Day[], profile: Profile): Plan => ({
  ...plan,
  days,
  profile: { ...profile, days: clamp(days.length, 2, MAX_DAYS) },
});

const editDay = (plan: Plan, dayId: string, fn: (day: Day) => Day): Plan => ({
  ...plan,
  days: plan.days.map((d) => (d.id === dayId ? fn(d) : d)),
});

export const moveDay = (plan: Plan, dayId: string, to: number): Plan => ({
  ...plan,
  days: move(
    plan.days,
    plan.days.findIndex((d) => d.id === dayId),
    to,
  ),
});

export const removeDay = (plan: Plan, dayId: string): Plan =>
  plan.days.length <= 1
    ? plan
    : withDays(
        plan,
        plan.days.filter((d) => d.id !== dayId),
        scheduleWithout(
          plan,
          plan.days.findIndex((d) => d.id === dayId),
        ),
      );

export function addDay(plan: Plan): { plan: Plan; dayId: string } | null {
  if (plan.days.length >= MAX_DAYS) return null;
  const names = new Set(plan.days.map((d) => d.name));
  let n = plan.days.length + 1;
  while (names.has(`Day ${n}`)) n++;
  const day: Day = {
    id: newId(
      "day",
      plan.days.map((d) => d.id),
    ),
    name: `Day ${n}`,
    slots: [],
  };
  const { profile, index } = scheduleWith(plan);
  const days = [...plan.days];
  days.splice(index, 0, day);
  return { plan: withDays(plan, days, profile), dayId: day.id };
}

export const renameDay = (plan: Plan, dayId: string, name: string): Plan =>
  name.trim()
    ? editDay(plan, dayId, (d) => ({ ...d, name: name.trim() }))
    : plan;

export const moveSlot = (
  plan: Plan,
  dayId: string,
  slotId: string,
  by: number,
): Plan =>
  editDay(plan, dayId, (d) => {
    const from = d.slots.findIndex((s) => s.id === slotId);
    return { ...d, slots: move(d.slots, from, from + by) };
  });

export const removeSlot = (plan: Plan, dayId: string, slotId: string): Plan =>
  editDay(plan, dayId, (d) => ({
    ...d,
    slots: d.slots.filter((s) => s.id !== slotId),
  }));

export const patchSlot = (
  plan: Plan,
  dayId: string,
  slotId: string,
  patch: Partial<Omit<Slot, "id">>,
): Plan =>
  editDay(plan, dayId, (d) => ({
    ...d,
    slots: d.slots.map((s) => {
      if (s.id !== slotId) return s;
      const next = { ...s, ...patch };
      if (next.increment === undefined) delete next.increment;
      next.sets = clamp(Math.round(next.sets), 1, MAX_SETS);
      return next;
    }),
  }));

/** A swap keeps the slot and its sets. The weight step belongs to the old exercise. */
export const swapSlot = (
  plan: Plan,
  dayId: string,
  slotId: string,
  exerciseId: string,
): Plan => patchSlot(plan, dayId, slotId, { exerciseId, increment: undefined });

export function addSlot(plan: Plan, dayId: string, exerciseId: string): Plan {
  const priority = plan.profile.priorities[exercise(exerciseId).muscleGroup];
  const slot: Slot = {
    id: newId(
      "slot",
      plan.days.flatMap((d) => d.slots.map((s) => s.id)),
    ),
    exerciseId,
    sets: priority === "maintain" ? 2 : 3,
  };
  return editDay(plan, dayId, (d) => ({ ...d, slots: [...d.slots, slot] }));
}

export const emptyDays = (plan: Plan): Day[] =>
  plan.days.filter((d) => !d.slots.length);

/** null means the text is not a usable weight step. */
export function parseStep(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(clean)) return null;
  const n = Number(clean);
  return n >= 0.1 && n <= 50 ? n : null;
}

export const isPriorityDay = (plan: Plan, day: Day): boolean =>
  day.slots.some(
    (s) =>
      plan.profile.priorities[exercise(s.exerciseId).muscleGroup] ===
      "emphasize",
  );

/* Without chosen weekdays, this spaces the plan's order across an example week. */
const spacing: Record<number, number[]> = {
  1: [0],
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 3, 4, 5],
  6: [0, 1, 2, 3, 4, 5],
};
export const exampleWeek = (count: number): number[] =>
  spacing[count] ?? Array.from({ length: Math.min(count, 7) }, (_, i) => i);

/** Compares by value. Switching an option off and on can change key order. */
const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );
export const same = (a: unknown, b: unknown): boolean =>
  stable(a) === stable(b);

/** Keeps the saved warnings and reasons in step with an edited plan. */
export function refresh(before: Plan, next: Plan): Plan {
  const reworked =
    !same(before.days, next.days) ||
    !same(before.profile.schedule, next.profile.schedule) ||
    before.profile.minutes !== next.profile.minutes;
  return {
    ...next,
    warnings: planWarnings(next),
    reasons:
      reworked && !next.reasons.includes(EDITED_REASON)
        ? [...next.reasons, EDITED_REASON]
        : next.reasons,
  };
}
