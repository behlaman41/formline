import { muscles, type Muscle, type Profile, type VolumeLevel } from "../model";
import {
  volumeOption,
  volumeOptions,
  type VolumeOption,
} from "../planning/volume";
import { muscleNames } from "./edit";
import { cleanedProfile } from "./volume-meta";

export {
  applyExtraMinutes,
  cleanedProfile,
  hasActiveRecent,
  planShortfall,
  volumeNames,
  volumeSummary,
  weeklySets,
  type PlanShortfall,
} from "./volume-meta";

const MAX_MINUTES = 120;
const CACHE_LIMIT = 12;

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

/** Returns cached volume options without computing on a miss. */
export function peekVolumeOptions(
  profile: Profile,
): VolumeOption[] | undefined {
  const clean = cleanedProfile(profile);
  return optionsCache.get(volumeCacheKey(clean));
}

/** Stores computed volume options in the LRU cache. */
export function storeVolumeOptions(
  profile: Profile,
  value: VolumeOption[],
): VolumeOption[] {
  const clean = cleanedProfile(profile);
  return putCache(optionsCache, volumeCacheKey(clean), value);
}

/** Memoized volumeOptions on a cleaned profile. */
export function cachedVolumeOptions(profile: Profile): VolumeOption[] {
  const clean = cleanedProfile(profile);
  const key = volumeCacheKey(clean);
  const hit = optionsCache.get(key);
  if (hit) return hit;
  return putCache(optionsCache, key, volumeOptions(clean));
}

/** Returns a cached single-level volume option without computing on a miss. */
export function peekVolumeOption(
  profile: Profile,
  level: VolumeLevel,
): VolumeOption | undefined {
  const clean = cleanedProfile(profile);
  return singleCache.get(`${level}:${volumeCacheKey(clean)}`);
}

/** Stores a computed single-level volume option in the LRU cache. */
export function storeVolumeOption(
  profile: Profile,
  level: VolumeLevel,
  value: VolumeOption,
): VolumeOption {
  const clean = cleanedProfile(profile);
  return putCache(singleCache, `${level}:${volumeCacheKey(clean)}`, value);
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

export function clearVolumeCaches(): void {
  optionsCache.clear();
  singleCache.clear();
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
  noExtra?: string | null,
): string {
  const { name } = volumeMeta[option.level];
  const suggested = option.isDefault
    ? `, suggested for ${experienceNames[experience]}`
    : "";
  const time = option.fits
    ? `${option.sets} sets a week, ${minutesRangeSpoken(option)}. Fits your time.`
    : `${option.planned} of ${option.sets} sets fit, ${minutesRangeSpoken(option)}. ${
        noExtra ? `${noExtra}. ` : ""
      }${
        option.extraMinutes !== null
          ? `Add ${option.extraMinutes} min per workout.`
          : "Needs more training days."
      }`;
  return `${name}${suggested}. ${time}`;
}

/**
 * When a higher volume level fits no more sets than the lower level beneath it,
 * returns a plain-language note naming the user's real time limit.
 */
export function noExtraSetsLabel(
  option: VolumeOption | null,
  options: readonly VolumeOption[] | null,
  profile: Profile,
): string | null {
  if (!option || option.fits || !options) return null;
  const lowerLevel: VolumeLevel | null =
    option.level === "high"
      ? "standard"
      : option.level === "standard"
        ? "lean"
        : null;
  if (!lowerLevel) return null;
  const lower = options.find((o) => o.level === lowerLevel);
  if (!lower || option.planned > lower.planned) return null;
  if (!profile.schedule) {
    return `No extra sets at ${profile.minutes} min`;
  }
  const mins = profile.schedule.map((d) => d.minutes);
  const low = Math.min(...mins);
  const high = Math.max(...mins);
  return low === high
    ? `No extra sets at ${high} min`
    : `No extra sets at ${low}–${high} min`;
}

export function loggedAriaLabel(option: VolumeOption, weeks: number): string {
  const time = option.fits
    ? `${option.sets} sets a week, ${minutesRangeSpoken(option)}. Fits your time.`
    : `${option.planned} of ${option.sets} sets fit, ${minutesRangeSpoken(option)}. ${
        option.extraMinutes !== null
          ? `Add ${option.extraMinutes} min per workout.`
          : "Needs more training days."
      }`;
  return `Start from my logged training, based on ${weeks} weeks. ${time}`;
}

export function raiseMinutesLabel(profile: Profile, extra: number): string {
  if (!profile.schedule) {
    return `Add ${extra} min per workout`;
  }
  const next = profile.schedule.map((d) =>
    Math.min(MAX_MINUTES, d.minutes + extra),
  );
  const low = Math.min(...next);
  const high = Math.max(...next);
  return low === high
    ? `Add ${extra} min to each weekday (${high} min)`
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

/** Shortfall entries ordered with focus ("emphasize") muscles first. */
export function orderedShort(
  option: VolumeOption,
  profile: Profile,
): { muscle: Muscle; planned: number; target: number; focus: boolean }[] {
  return option.short
    .map((s) => ({
      muscle: s.muscle,
      planned: s.planned,
      target: s.target,
      focus: profile.priorities[s.muscle] === "emphasize",
    }))
    .sort((a, b) => Number(b.focus) - Number(a.focus));
}

/** Plain-language caution bullets for non-time constraints or priority impact. */
export function cautionNotes(
  option: VolumeOption,
  label: string,
  profile?: Profile,
): string[] {
  const list = profile
    ? orderedShort(option, profile)
    : option.short.map((s) => ({ ...s, focus: false }));
  const focusShort = list.filter((s) => s.focus);
  const notes: string[] = [];
  if (option.extraMinutes === null) {
    notes.push(
      `More training days are needed. Even 120-minute workouts can’t fit all ${option.sets} sets for ${label.toLowerCase()}.`,
    );
  }
  if (focusShort.length) {
    const names = focusShort
      .map(
        (s) =>
          `${muscleNames[s.muscle]} ·\u00A0${s.planned}\u00A0of\u00A0${s.target}\u00A0sets`,
      )
      .join(", ");
    notes.push(`Focus affected: ${names}.`);
  }
  return notes;
}
