import { volumeLevels } from "../model";
import type { Muscle, Profile, VolumeLevel } from "../model";
import {
  ORDER,
  dayMinutes,
  priorityOf,
  recentOf,
  setsByMuscle,
  sum,
} from "./dose";
import { fitOf } from "./fit";
import type { Cause } from "./fit";
import { defaultVolume } from "./levels";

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
   * so only another day, other equipment or a lower level helps.
   */
  extraMinutes: number | null;
  /** Muscles below their starting sets, in the app's usual order. */
  short: {
    muscle: Muscle;
    planned: number;
    target: number;
    /** What would fix it: time, another training day, or other exercises. */
    cause?: Cause;
  }[];
  /**
   * Growing muscles whose sets come from recent training, in the app's usual
   * order. The level does not change them, so say so when options look alike.
   */
  fixedByRecent?: Muscle[];
}

/** What one level means for this profile. Builds the real week, so it is exact. */
export function volumeOption(input: Profile, level: VolumeLevel): VolumeOption {
  const { solved, extraMinutes, causes } = fitOf({ ...input, volume: level });
  const { days, short } = solved;
  const minutes = days.map(dayMinutes);
  const planned = sum(Object.values(setsByMuscle(days)));
  return {
    level,
    isDefault: level === defaultVolume(input.experience),
    sets: planned + sum(short.map((x) => x.target - x.planned)),
    planned,
    dayMinutes: minutes,
    longestDay: Math.max(0, ...minutes),
    fits: !short.length,
    extraMinutes,
    short: short.map((x) => ({ ...x, cause: causes.get(x.muscle) })),
    fixedByRecent: fixedByRecent(input),
  };
}

/** Growing muscles that start from recent sets, so no level changes them. */
export const fixedByRecent = (profile: Profile): Muscle[] =>
  ORDER.filter(
    (m) =>
      ["grow", "emphasize"].includes(priorityOf(profile, m)) &&
      recentOf(profile, m) !== undefined,
  );

/** All three levels, lean first. Pure, and quick to repeat for one profile. */
export const volumeOptions = (profile: Profile): VolumeOption[] =>
  volumeLevels.map((level) => volumeOption(profile, level));
