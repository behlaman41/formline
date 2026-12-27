import {
  muscles,
  type Muscle,
  type Plan,
  type Profile,
  type VolumeLevel,
} from "../model";
import {
  volumeOption,
  volumeOptions,
  type VolumeOption,
} from "../planning/volume";
import { clearOtherVolume, muscleNames } from "./edit";

const MAX_MINUTES = 120;
const CACHE_LIMIT = 12;

export const volumeNames: Record<VolumeLevel, string> = {
  lean: "Lean",
  standard: "Standard",
  high: "High",
};

export const volumeMeta: Record<
  VolumeLevel,
  { name: string; summary: string }
> = {
  lean: {
    name: "Lean",
    summary:
      "Fewer sets per muscle. Suits beginners, busy weeks, or faster recovery.",
  },
  standard: {
    name: "Standard",
    summary:
      "A balanced weekly load. Suits most lifters looking for steady growth.",
  },
  high: {
    name: "High",
    summary:
      "More exercises and sets per week. Suits experienced lifters who recover well.",
  },
};

export const experienceNames: Record<Profile["experience"], string> = {
  beginner: "beginner",
  intermediate: "intermediate",
  advanced: "advanced",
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

/** Key of only the profile fields that change volume option calculations. */
export function volumeCacheKey(profile: Profile): string {
  const clean = cleanedProfile(profile);
  const recent = Object.keys(clean.recent)
    .sort()
    .map((m) => [m, clean.recent[m as Muscle]]);
  const priorities = muscles.map((m) => clean.priorities[m]);
  return JSON.stringify({
    goal: clean.goal,
    cutting: clean.cutting,
    experience: clean.experience,
    days: clean.days,
    minutes: clean.minutes,
    splitStyle: clean.splitStyle ?? "flexible",
    keepOtherVolume: !!clean.keepOtherVolume,
    equipment: [...clean.equipment].sort(),
    accessories: clean.accessories ? [...clean.accessories].sort() : null,
    excluded: [...clean.excluded].sort(),
    schedule: clean.schedule ?? null,
    priorities,
    recent,
  });
}

const optionsCache = new Map<string, VolumeOption[]>();
const singleCache = new Map<string, VolumeOption>();

function putCache<T>(cache: Map<string, T>, key: string, value: T): T {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return value;
}

/** Memoized volumeOptions on a cleaned profile. */
export function cachedVolumeOptions(profile: Profile): VolumeOption[] {
  const clean = cleanedProfile(profile);
  const key = volumeCacheKey(clean);
  const hit = optionsCache.get(key);
  if (hit) return hit;
  return putCache(optionsCache, key, volumeOptions(clean));
}

/** Memoized single-level volumeOption (used for logged training preview). */
export function cachedVolumeOption(
  profile: Profile,
  level: VolumeLevel,
): VolumeOption {
  const clean = cleanedProfile(profile);
  const key = `${level}:${volumeCacheKey(clean)}`;
  const hit = singleCache.get(key);
  if (hit) return hit;
  return putCache(singleCache, key, volumeOption(clean, level));
}

/** Typical-to-longest workout duration text, e.g. "44–53" or "60". */
export function minutesRange(option: VolumeOption): string {
  const active = option.dayMinutes.filter((m) => m > 0).map(Math.round);
  if (!active.length) return "0";
  const low = Math.min(...active);
  const high = Math.round(option.longestDay);
  return low === high ? `${high}` : `${low}–${high}`;
}

export function minutesRangeSpoken(option: VolumeOption): string {
  const active = option.dayMinutes.filter((m) => m > 0).map(Math.round);
  if (!active.length) return "0 minutes";
  const low = Math.min(...active);
  const high = Math.round(option.longestDay);
  return low === high
    ? `about ${high} minutes per workout`
    : `${low} to ${high} minutes per workout`;
}

export function volumeAriaLabel(
  option: VolumeOption,
  experience: Profile["experience"],
): string {
  const { name, summary } = volumeMeta[option.level];
  const suggested = option.isDefault
    ? `, suggested for ${experienceNames[experience]}`
    : "";
  const time = option.fits
    ? `${option.sets} sets a week, ${minutesRangeSpoken(option)}. Fits your time.`
    : `${option.sets} sets a week, ${option.planned} fit in your current time, ${minutesRangeSpoken(option)}. ${
        option.extraMinutes !== null
          ? `Needs about ${option.extraMinutes} more minutes per workout.`
          : "Needs more training days."
      }`;
  return `${name}${suggested}. ${time} ${summary}`;
}

export function loggedAriaLabel(option: VolumeOption, weeks: number): string {
  const time = option.fits
    ? `${option.sets} sets a week, ${minutesRangeSpoken(option)}. Fits your time.`
    : `${option.sets} sets a week, ${option.planned} fit in your current time, ${minutesRangeSpoken(option)}. ${
        option.extraMinutes !== null
          ? `Needs about ${option.extraMinutes} more minutes per workout.`
          : "Needs more training days."
      }`;
  return `Start from my logged training, based on ${weeks} weeks. ${time} Starts each muscle from the weekly sets you’ve been logging.`;
}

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

export function raiseMinutesLabel(profile: Profile, extra: number): string {
  if (!profile.schedule) {
    return `Raise session time to ${Math.min(MAX_MINUTES, profile.minutes + extra)} min`;
  }
  const next = profile.schedule.map((d) =>
    Math.min(MAX_MINUTES, d.minutes + extra),
  );
  const low = Math.min(...next);
  const high = Math.max(...next);
  return low === high
    ? `Raise each workout to ${high} min`
    : `Add ${extra} min to each weekday (${low}–${high} min)`;
}

/** Highest volume level that fits the user's current time, or null if none fit. */
export function bestFittingLevel(
  options: readonly VolumeOption[],
): VolumeOption | null {
  for (let i = options.length - 1; i >= 0; i--) {
    if (options[i].fits) return options[i];
  }
  return null;
}

/** Plain-language caution bullets for the shared Notes layout. */
export function cautionNotes(option: VolumeOption, label: string): string[] {
  const head =
    option.extraMinutes !== null
      ? `Needs about ${option.extraMinutes} more minutes per workout. ${label} asks for ${option.sets} sets a week, and ${option.planned} fit right now.`
      : `More training days are needed. Even 120-minute workouts can’t hold all ${option.sets} sets — ${option.planned} fit right now.`;
  if (!option.short.length) return [head];
  const shortList = option.short
    .map(
      (s) =>
        `${muscleNames[s.muscle].toLowerCase()} ${s.planned} of ${s.target}`,
    )
    .join(", ");
  return [head, `Would fall short: ${shortList}.`];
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
