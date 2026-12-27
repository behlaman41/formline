import {
  muscles,
  type Muscle,
  type Plan,
  type Profile,
  type VolumeLevel,
} from "../model";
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
  const setsText = `${total} ${total === 1 ? "set" : "sets"} a week`;
  const active = muscles.filter((m) => priorities[m] !== "off");
  const fromRecent = active.filter((m) => recent[m] !== undefined).length;
  if (fromRecent > 0 && fromRecent === active.length)
    return `Recent training volume, ${setsText}`;
  if (fromRecent > 0)
    return `${volumeNames[volume]} volume + recent sets, ${setsText}`;
  return `${volumeNames[volume]} volume, ${setsText}`;
}
