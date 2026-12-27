import { volumeLevels } from "../model";
import type { Muscle, Plan, Profile, VolumeLevel } from "../model";
import { dayMinutes, defaultVolume, generatePlan } from "../planner";
import {
  ORDER,
  eligibleExercises,
  setsByMuscle,
  sum,
  targetSets,
} from "./dose";

const STEP = 5;
const LONGEST = 120;

export interface VolumeOption {
  level: VolumeLevel;
  /** The level a new plan gets when nobody chooses. */
  isDefault: boolean;
  /** Direct sets a week this level asks for, without muscles nothing can train. */
  sets: number;
  /** Direct sets a week the plan really holds in the time available. */
  planned: number;
  /** Estimated minutes for each workout of that plan, and the longest one. */
  dayMinutes: number[];
  longestDay: number;
  /** True when every set has a place. */
  fits: boolean;
  /**
   * More minutes per workout, in steps of five, until everything fits. 0 when
   * it already does. Null when no workout length up to 120 minutes is enough,
   * so only another day or a lower level helps.
   */
  extraMinutes: number | null;
  /** Muscles below their starting sets, in the app's usual order. */
  short: { muscle: Muscle; planned: number; target: number }[];
}

function shortfall({ profile, days }: Plan): VolumeOption["short"] {
  const totals = setsByMuscle(days);
  return ORDER.flatMap((muscle) => {
    const target = eligibleExercises(profile, muscle).length
      ? targetSets(profile, muscle)
      : 0;
    const planned = totals[muscle] ?? 0;
    return planned < target ? [{ muscle, planned, target }] : [];
  });
}

const longer = (profile: Profile, extra: number): Profile => ({
  ...profile,
  minutes: Math.min(LONGEST, profile.minutes + extra),
  ...(profile.schedule && {
    schedule: profile.schedule.map((d) => ({
      ...d,
      minutes: Math.min(LONGEST, d.minutes + extra),
    })),
  }),
});

/** What one level means for this profile. Builds real plans, so it is exact. */
export function volumeOption(input: Profile, level: VolumeLevel): VolumeOption {
  const profile = { ...input, volume: level };
  const plan = generatePlan(profile);
  const short = shortfall(plan);
  const minutes = plan.days.map(dayMinutes);
  const planned = sum(Object.values(setsByMuscle(plan.days)));
  const shortest = Math.min(
    ...(profile.schedule?.map((d) => d.minutes) ?? [profile.minutes]),
  );
  let extraMinutes: number | null = short.length ? null : 0;
  for (
    let extra = STEP;
    extraMinutes === null && shortest + extra <= LONGEST;
    extra += STEP
  )
    if (!shortfall(generatePlan(longer(profile, extra))).length)
      extraMinutes = extra;
  return {
    level,
    isDefault: level === defaultVolume(profile.experience),
    sets: planned + sum(short.map((x) => x.target - x.planned)),
    planned,
    dayMinutes: minutes,
    longestDay: Math.max(0, ...minutes),
    fits: !short.length,
    extraMinutes,
    short,
  };
}

/** All three levels, lean first. Pure. Memoize it on the profile in the UI. */
export const volumeOptions = (profile: Profile): VolumeOption[] =>
  volumeLevels.map((level) => volumeOption(profile, level));
