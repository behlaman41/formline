import {
  muscles,
  type Muscle,
  type Plan,
  type Profile,
  type VolumeLevel,
} from "../model";
import { countFor, priorityOf, shortfall } from "../planning/dose";
import { clearOtherVolume } from "./edit";

const MAX_MINUTES = 120;

export const volumeNames: Record<VolumeLevel, string> = {
  lean: "Lean",
  standard: "Standard",
  high: "High",
};

/** Recent sets only count for muscles that are still being trained. */
export const cleanedProfile = (profile: Profile): Profile => ({
  ...clearOtherVolume(profile),
  recent: Object.fromEntries(
    Object.entries(profile.recent).filter(
      ([m]) => profile.priorities[m as keyof Profile["priorities"]] !== "off",
    ),
  ),
});

/** True when logged training has at least one set for a currently trained muscle. */
export const hasActiveRecent = (
  profile: Profile,
  sets: Partial<Record<Muscle, number>>,
): boolean =>
  Object.entries(sets).some(
    ([m, count]) =>
      count !== undefined &&
      count > 0 &&
      profile.priorities[m as Muscle] !== "off",
  );

/** Raises session time (and every weekday limit when weekdays are on) to fit. */
export function applyExtraMinutes(profile: Profile, extra: number): Profile {
  const cap = (m: number) => Math.min(MAX_MINUTES, m + extra);
  return {
    ...profile,
    minutes: cap(profile.minutes),
    ...(profile.schedule && {
      schedule: profile.schedule.map((d) => ({
        ...d,
        minutes: cap(d.minutes),
      })),
    }),
  };
}

/** Total direct weekly sets across all workouts in a plan. */
export const weeklySets = (plan: Plan): number =>
  plan.days.reduce(
    (total, day) => total + day.slots.reduce((sum, slot) => sum + slot.sets, 0),
    0,
  );

/**
 * Quiet one-line volume summary for the review screen and Plan tab.
 * Returns null for older plans without a level and for maintenance plans, so
 * nothing misleading is shown.
 */
export function volumeSummary(plan: Plan): string | null {
  const { volume, goal, priorities, recent } = plan.profile;
  if (!volume || goal === "maintain") return null;
  const total = weeklySets(plan);
  const setsText = `${total} ${total === 1 ? "set" : "sets"}/week`;
  const active = muscles.filter((m) => priorities[m] !== "off");
  if (active.length && active.every((m) => recent[m] === 0))
    return `Starting volume · ${setsText}`;
  const fromRecent = active.filter((m) => recent[m] !== undefined).length;
  if (fromRecent > 0 && fromRecent === active.length)
    return `Recent volume · ${setsText}`;
  if (fromRecent > 0)
    return `${volumeNames[volume]} + recent volume · ${setsText}`;
  return `${volumeNames[volume]} · ${setsText}`;
}

export interface PlanShortfall {
  planned: number;
  requested: number;
  short: { muscle: Muscle; planned: number; target: number; focus: boolean }[];
}

/**
 * Unresolved shortfall between a plan's actual direct sets and its profile's
 * requested starting sets. Returns null when every eligible muscle meets its
 * target, for maintenance plans, or for legacy plans without a volume level.
 */
export function planShortfall(plan: Plan): PlanShortfall | null {
  const { profile } = plan;
  if (!profile.volume || profile.goal === "maintain") return null;
  const raw = shortfall(profile, plan.days, countFor(plan));
  if (!raw.length) return null;
  const short = raw
    .map((item) => ({
      ...item,
      focus: priorityOf(profile, item.muscle) === "emphasize",
    }))
    .sort((a, b) => Number(b.focus) - Number(a.focus));
  const planned = weeklySets(plan);
  const requested =
    planned +
    short.reduce((sum, item) => sum + (item.target - item.planned), 0);
  return { planned, requested, short };
}
