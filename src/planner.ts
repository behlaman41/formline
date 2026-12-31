import type { Day, Plan, Profile } from "./model";
import { dayName } from "./planning/calendar";
import { CHOSEN_REASON, ORDER, countFor } from "./planning/dose";
import {
  cutGuidance,
  describe,
  describeFocused,
  isGeneratedName,
  layoutReason,
  nameDays,
  planName,
  planWarnings,
  shapeName,
} from "./planning/explain";
import type { Alternative } from "./planning/explain";
import { decisive } from "./planning/search";
import { prepare, solve } from "./planning/solve";
import type { Prepared } from "./planning/solve";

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
  const totals = countFor(plan)(plan.days);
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
  const prepared = prepare(input);
  const solved = solve(prepared);
  const { found, focused } = solved;
  let other: Alternative | undefined;
  if (solved.days.length && !focused && found) {
    const { profile } = prepared;
    const [best, ...rest] = found.candidates;
    const shape = shapeName(profile, nameDays(profile, solved.days));
    other = rest.flatMap((candidate) => {
      const name = shapeName(profile, found.build(candidate));
      return candidate.refined && name && name !== shape
        ? [{ name, total: candidate.total, reason: decisive(best, candidate) }]
        : [];
    })[0];
  }
  return planOf(input, prepared, { ...solved, focused: !!focused, other });
}

/** A solved week, and what it is compared with. */
export interface Week {
  /** Unnamed days for the offered positions in `used`. */
  days: Day[];
  used: number[];
  focused: boolean;
  other?: Alternative;
  /** A template's name and its day names, which the days keep. */
  template?: { name: string; days: string[] };
}

/** The plan for a week of a prepared profile, named and explained. */
export function planOf(input: Profile, prepared: Prepared, week: Week): Plan {
  const { schedule } = prepared;
  const profile = { ...prepared.profile };
  const { days } = profile;
  const { used, focused, other, template } = week;
  // A solved week is shared, so this plan gets its own copy to edit.
  const copy = structuredClone(week.days);
  const named = template
    ? copy.map((day, i) => ({ ...day, name: template.days[i] }))
    : nameDays(profile, copy);
  let free: string[] = [];
  if (schedule && named.length && named.length < days) {
    free = schedule.flatMap((d, i) =>
      used.includes(i) ? [] : [dayName(d.weekday)],
    );
    profile.schedule = used.map((i) => schedule[i]);
    profile.days = named.length;
  }

  const context = () => ({
    usual:
      input.keepOtherVolume && !template
        ? generatePlan({
            ...input,
            splitStyle: profile.splitStyle,
            keepOtherVolume: false,
          })
        : undefined,
    free,
    offered: days,
  });
  let reasons: string[] = [];
  if (named.length && focused)
    reasons = describeFocused(profile, named, context());
  else if (named.length && template) {
    const on = named.map((day, i) =>
      profile.schedule
        ? `${dayName(profile.schedule[i].weekday)} ${day.name}`
        : day.name,
    );
    reasons = [
      layoutReason(template.name, on),
      // The usual first line names the shape, which the template already did.
      ...describe(profile, named, { ...context(), fixed: true }).slice(1),
    ];
  } else if (named.length)
    reasons = describe(profile, named, { other, ...context() });
  if (days !== input.days || profile.minutes !== input.minutes)
    reasons.unshift(
      `Planned for ${days} days of ${profile.minutes} min. Formline supports 2–6 days and 20–120 min.`,
    );
  if (input.schedule?.length && !schedule)
    reasons.unshift(
      `Your weekdays don’t match ${days} training days, so this plan ignores them. Choose them again to plan the spacing.`,
    );
  const plan: Plan = {
    name: planName(profile, named),
    profile,
    days: named,
    reasons,
    warnings: [],
  };
  return { ...plan, warnings: planWarnings(plan) };
}
