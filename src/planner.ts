import { muscles } from "./model";
import type { Muscle, Plan, Priority, Profile } from "./model";
import { dayName, readSchedule } from "./planning/calendar";
import { ORDER, setsByMuscle } from "./planning/dose";
import {
  cutGuidance,
  describe,
  describeFocused,
  isFocused,
  isGeneratedName,
  nameDays,
  planName,
  planWarnings,
  shapeName,
} from "./planning/explain";
import { focusedWeek } from "./planning/focused";
import { defaultVolume } from "./planning/levels";
import { decisive, search } from "./planning/search";

export {
  MAX_SLOT_SETS,
  dayMinutes,
  defaultProfile,
  eligibleExercises,
  targetSets,
} from "./planning/dose";
export {
  dayCap,
  defaultVolume,
  levelOf,
  weeklyCeiling,
  withExperience,
} from "./planning/levels";
export { planWarnings, currentSchedule } from "./planning/explain";

/** The old split was not generated for these goals. Don't reuse its rationale. */
export function keepWorkouts(plan: Plan, profile: Profile): Plan {
  const totals = setsByMuscle(plan.days);
  const trained = ORDER.filter((m) => totals[m]);
  const next = { ...profile };
  // Dates apply by position, so they only make sense for the same day count.
  const unmatched =
    !!next.schedule && next.schedule.length !== plan.days.length;
  if (unmatched) delete next.schedule;
  const kept: Plan = {
    ...plan,
    profile: next,
    name: isGeneratedName(plan.profile, plan.name)
      ? planName(next, plan.days)
      : plan.name,
    reasons: [
      "You kept your workouts when changing goals. Your days, exercises and sets are unchanged.",
      ...(unmatched
        ? [
            `Your chosen weekdays don’t match these ${plan.days.length} workouts, so they were cleared.`,
          ]
        : []),
      ...cutGuidance(next, trained),
    ],
  };
  return { ...kept, warnings: planWarnings(kept) };
}

/**
 * Suggest a week for the profile. The same profile always gives the same plan.
 * With weekdays, a plan that needs fewer days keeps only the dates it uses,
 * because schedule entries belong to plan positions.
 */
export function generatePlan(input: Profile): Plan {
  const limit = (value: number, low: number, high: number, fallback: number) =>
    Number.isFinite(value)
      ? Math.min(high, Math.max(low, Math.floor(value)))
      : fallback;
  // Setup requests 2–6 days. An accepted plan may only need one of them.
  const single = input.days === 1 && readSchedule(input, 1);
  const days = limit(input.days, single ? 1 : 2, 6, 4);
  const schedule = readSchedule(input, days);
  const { schedule: _, ...rest } = input;
  const profile: Profile = {
    ...rest,
    ...(schedule && { schedule }),
    ...(input.accessories && { accessories: [...input.accessories] }),
    days,
    minutes: limit(input.minutes, 20, 120, 60),
    equipment: [...input.equipment],
    excluded: [...input.excluded],
    priorities: Object.fromEntries(
      muscles.map((m) => [m, input.priorities[m] ?? "off"]),
    ) as Record<Muscle, Priority>,
    recent: { ...input.recent },
    // The one place a default level is applied. Saved plans without a level
    // never pass through here, so opening or editing them changes nothing.
    volume: input.volume ?? defaultVolume(input.experience),
  };

  const focused = isFocused(profile) ? focusedWeek(profile, schedule) : null;
  const found = focused ? null : search(profile, schedule);
  const used = focused?.used ?? found!.candidates[0].used;
  const week = nameDays(
    profile,
    focused?.days ?? found!.build(found!.candidates[0]),
  );
  let free: string[] = [];
  if (schedule && week.length && week.length < days) {
    free = schedule.flatMap((d, i) =>
      used.includes(i) ? [] : [dayName(d.weekday)],
    );
    profile.schedule = used.map((i) => schedule[i]);
    profile.days = week.length;
  }

  const context = () => ({
    usual: input.keepOtherVolume
      ? generatePlan({ ...input, keepOtherVolume: false })
      : undefined,
    free,
    offered: days,
  });
  let reasons: string[] = [];
  if (week.length && focused)
    reasons = describeFocused(profile, week, context());
  else if (week.length && found) {
    const [best, ...rest] = found.candidates;
    const shape = shapeName(profile, week);
    const other = rest.flatMap((candidate) => {
      const name = shapeName(profile, found.build(candidate));
      return candidate.refined && name && name !== shape
        ? [{ name, total: candidate.total, reason: decisive(best, candidate) }]
        : [];
    })[0];
    reasons = describe(profile, week, { other, ...context() });
  }
  if (days !== input.days || profile.minutes !== input.minutes)
    reasons.unshift(
      `Planned for ${days} days of ${profile.minutes} min. Formline supports 2–6 days and 20–120 min.`,
    );
  if (input.schedule?.length && !schedule)
    reasons.unshift(
      `Your weekdays don’t match ${days} training days, so this plan ignores them. Choose them again to plan the spacing.`,
    );
  const plan: Plan = {
    name: planName(profile, week),
    profile,
    days: week,
    reasons,
    warnings: [],
  };
  return { ...plan, warnings: planWarnings(plan) };
}
