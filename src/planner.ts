import type { Plan, Profile } from "./model";
import { dayName } from "./planning/calendar";
import { CHOSEN_REASON, ORDER, setsByMuscle } from "./planning/dose";
import {
  cutGuidance,
  describe,
  describeFocused,
  isGeneratedName,
  nameDays,
  planName,
  planWarnings,
  shapeName,
} from "./planning/explain";
import { decisive } from "./planning/search";
import { prepare, solve } from "./planning/solve";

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
      // It also says how to count them, so it stays.
      ...(plan.reasons.includes(CHOSEN_REASON) ? [CHOSEN_REASON] : []),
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
  const { profile, schedule } = prepare(input);
  const { days } = profile;
  const { days: solved, used, focused, found } = solve({ profile, schedule });
  // A solved week is shared, so this plan gets its own copy to edit.
  const week = nameDays(profile, structuredClone(solved));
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
