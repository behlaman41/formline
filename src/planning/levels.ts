import type { Muscle, Profile, VolumeLevel } from "../model";

// Volume levels. Every number is an editable Formline starting assumption. The
// ranges are RP Strength's published planning conventions, not validated
// limits. Sources and reasoning: research/volume/01-volume-levels.md.

export const EXPERIENCE = { beginner: 0.7, intermediate: 1, advanced: 1.15 };

interface Row {
  /** RP's weekly minimum for growth, low end. A focus never trims below it. */
  floor: number;
  /** Top of RP's weekly range at two sessions, then at three or more. */
  ceiling: [two: number, more: number];
  /** Direct weekly sets for an intermediate lifter, normally or as a focus. */
  standard: { grow: number; focus: number };
  high: { grow: number; focus: number };
}

const row = (
  floor: number,
  ceiling: number | [number, number],
  standard: [grow: number, focus: number],
  high: [grow: number, focus: number],
): Row => ({
  floor,
  ceiling: typeof ceiling === "number" ? [ceiling, ceiling] : ceiling,
  standard: { grow: standard[0], focus: standard[1] },
  high: { grow: high[0], focus: high[1] },
});

/** Lean has no column here: it is STARTER in dose.ts, unchanged. */
export const VOLUME: Record<Muscle, Row> = {
  chest: row(4, 24, [12, 18], [16, 22]),
  back: row(10, [20, 25], [12, 16], [16, 20]),
  quads: row(4, 18, [10, 14], [14, 18]),
  hamstrings: row(2, 14, [8, 12], [10, 14]),
  glutes: row(6, 30, [10, 15], [14, 20]),
  side_delts: row(6, 30, [10, 16], [16, 24]),
  rear_delts: row(4, 20, [8, 12], [12, 18]),
  front_delts: row(0, 12, [6, 8], [8, 12]),
  biceps: row(8, [20, 25], [10, 16], [14, 20]),
  triceps: row(4, 20, [10, 15], [14, 20]),
  calves: row(4, 24, [10, 15], [14, 20]),
  traps: row(0, 20, [8, 12], [12, 16]),
  forearms: row(8, [15, 20], [8, 10], [10, 14]),
  abs: row(6, 25, [8, 12], [12, 16]),
};

/** Most direct sets a new plan starts any muscle on, whatever its range. */
const MOST_PLANNED = 24;

/** Most direct sets for one muscle in one day, for planning and progression. */
const DAY_CAP: Record<VolumeLevel, number> = {
  lean: 8,
  standard: 10,
  high: 12,
};

/**
 * The level in force. Plans saved before levels existed have none and are read
 * as lean. Use profile.volume itself to tell those older plans apart: they also
 * keep their old trim and have no weekly ceiling.
 */
export const levelOf = (profile: Pick<Profile, "volume">): VolumeLevel =>
  profile.volume ?? "lean";

export const dayCap = (profile: Pick<Profile, "volume">): number =>
  DAY_CAP[levelOf(profile)];

/** What a new plan uses when nobody chose. Only generatePlan applies it. */
export const defaultVolume = (experience: Profile["experience"]): VolumeLevel =>
  (({ beginner: "lean", intermediate: "standard", advanced: "high" }) as const)[
    experience
  ];

/**
 * Change experience and let a level that was only the default follow it. A
 * level that differs from the old default was a choice, so it stays.
 */
export function withExperience(
  profile: Profile,
  experience: Profile["experience"],
): Profile {
  const next = { ...profile, experience };
  if (profile.volume === defaultVolume(profile.experience))
    next.volume = defaultVolume(experience);
  return next;
}

/** RP gives lower minimums for beginners without numbers, so scale them. */
export const floorSets = (
  muscle: Muscle,
  experience: Profile["experience"],
): number =>
  Math.round(
    VOLUME[muscle].floor *
      (experience === "beginner" ? EXPERIENCE.beginner : 1),
  );

/** Top of the usual weekly range for a muscle trained on this many days. */
export const weeklyCeiling = (muscle: Muscle, sessions = 2): number =>
  VOLUME[muscle].ceiling[sessions > 2 ? 1 : 0];

/** The most a new plan asks for before anyone has trained it. */
export const planCeiling = (muscle: Muscle): number =>
  Math.min(MOST_PLANNED, weeklyCeiling(muscle));
