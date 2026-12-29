import type { Day, Plan, Profile, TrainingDay } from "../model";
import { exampleWeek, MAX_DAYS } from "./edit";

/* Real weekdays are optional. Entries follow the order of the workouts, Monday first. */

export const MIN_DAYS = 2;
export const weekdays = [
  ["M", "Mon", "Monday"],
  ["T", "Tue", "Tuesday"],
  ["W", "Wed", "Wednesday"],
  ["T", "Thu", "Thursday"],
  ["F", "Fri", "Friday"],
  ["S", "Sat", "Saturday"],
  ["S", "Sun", "Sunday"],
] as const;

const byWeekday = (a: TrainingDay, b: TrainingDay) => a.weekday - b.weekday;

const STANDARD_MINUTES: readonly number[] = Array.from(
  { length: 21 },
  (_, i) => 20 + i * 5,
);

export const minuteOptions = (current: number): readonly number[] =>
  current >= 20 && current <= 120 && current % 5 === 0
    ? STANDARD_MINUTES
    : [...new Set([...STANDARD_MINUTES, current])].sort((a, b) => a - b);

export const seedSchedule = (days: number, minutes: number): TrainingDay[] =>
  exampleWeek(days).map((weekday) => ({ weekday, minutes }));

export function withoutSchedule(profile: Profile): Profile {
  if (!("schedule" in profile)) return profile;
  const { schedule: _, ...rest } = profile;
  return rest;
}

/** Adds or removes one weekday and keeps the day count in step. null at 2 or 6 days. */
export function toggleWeekday(
  profile: Profile,
  weekday: number,
): Profile | null {
  const now = profile.schedule ?? [];
  const schedule = now.some((d) => d.weekday === weekday)
    ? now.filter((d) => d.weekday !== weekday)
    : [...now, { weekday, minutes: profile.minutes }].sort(byWeekday);
  if (schedule.length < MIN_DAYS || schedule.length > MAX_DAYS) return null;
  return { ...profile, schedule, days: schedule.length };
}

export const setWeekdayMinutes = (
  profile: Profile,
  weekday: number,
  minutes: number,
): Profile => ({
  ...profile,
  schedule: profile.schedule?.map((d) =>
    d.weekday === weekday ? { ...d, minutes } : d,
  ),
});

/** Where each workout falls: real weekdays when they are set, otherwise an example. */
export const weekOf = (plan: Plan): number[] => {
  const real = plan.profile.schedule;
  return real && real.length >= plan.days.length
    ? real.slice(0, plan.days.length).map((d) => d.weekday)
    : exampleWeek(plan.days.length);
};

/** A plan can hold fewer workouts than the days asked for. Drops the unused days. */
function used(plan: Plan): TrainingDay[] | null {
  const real = plan.profile.schedule;
  return real && plan.days.length > 0 && real.length >= plan.days.length
    ? real.slice(0, plan.days.length)
    : null;
}

const place = (plan: Plan, schedule: TrainingDay[], days: Day[]): Plan => ({
  ...plan,
  days,
  profile: { ...plan.profile, days: days.length, schedule },
});

/** Gives an unscheduled plan real weekdays, starting from the example week. */
export const startSchedule = (plan: Plan): Plan =>
  plan.days.length < MIN_DAYS
    ? plan
    : place(
        plan,
        seedSchedule(plan.days.length, plan.profile.minutes),
        plan.days,
      );

/**
 * Moves a workout to another weekday. A free day takes its time limit along. A
 * taken day swaps the two workouts, and each weekday keeps its own limit.
 */
export function moveToWeekday(
  plan: Plan,
  dayId: string,
  weekday: number,
): Plan {
  const schedule = used(plan);
  const from = plan.days.findIndex((d) => d.id === dayId);
  if (!schedule || from < 0 || schedule[from].weekday === weekday) return plan;
  const taken = schedule.findIndex((d) => d.weekday === weekday);
  if (taken >= 0) {
    const days = [...plan.days];
    [days[from], days[taken]] = [days[taken], days[from]];
    return place(plan, schedule, days);
  }
  const pairs = schedule
    .map((at, i) => ({
      at: i === from ? { ...at, weekday } : at,
      day: plan.days[i],
    }))
    .sort((a, b) => byWeekday(a.at, b.at));
  return place(
    plan,
    pairs.map((p) => p.at),
    pairs.map((p) => p.day),
  );
}

export function setDayMinutes(
  plan: Plan,
  dayId: string,
  minutes: number,
): Plan {
  const schedule = used(plan);
  const at = plan.days.findIndex((d) => d.id === dayId);
  if (!schedule || at < 0) return plan;
  return place(
    plan,
    schedule.map((d, i) => (i === at ? { ...d, minutes } : d)),
    plan.days,
  );
}

/** Takes a removed workout's weekday with it, so the others stay where they are. */
export function scheduleWithout(plan: Plan, index: number): Profile {
  const schedule = used(plan)?.filter((_, i) => i !== index);
  // One workout cannot fill a two-day week, so the weekdays no longer apply.
  return schedule && schedule.length >= MIN_DAYS
    ? { ...plan.profile, schedule }
    : withoutSchedule(plan.profile);
}

/** The next free weekday after the last workout, or the latest free one. */
export function scheduleWith(plan: Plan): {
  profile: Profile;
  index: number;
} {
  const schedule = used(plan);
  const index = plan.days.length;
  if (!schedule) return { profile: withoutSchedule(plan.profile), index };
  const free = weekdays
    .map((_, i) => i)
    .filter((i) => !schedule.some((d) => d.weekday === i));
  const last = schedule[schedule.length - 1].weekday;
  const weekday = free.find((i) => i > last) ?? free[free.length - 1];
  const next = [...schedule, { weekday, minutes: plan.profile.minutes }].sort(
    byWeekday,
  );
  return {
    profile: { ...plan.profile, schedule: next },
    index: next.findIndex((d) => d.weekday === weekday),
  };
}
