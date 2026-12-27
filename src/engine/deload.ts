import type { ExerciseTarget, VolumeLandmark, WeekPhase } from './types';
import { clamp, isFiniteNumber, roundToIncrement, toFinite } from './safety';

/** RP's programmed deload keeps roughly 60% of the final accumulation working weight. */
const DELOAD_LOAD_RATIO = 0.6;

/** Fallback deload volume when a maintenance-volume landmark is unusable: halve accumulation sets. */
const DELOAD_VOLUME_RATIO = 0.5;

/** Every retained exercise receives at least two restorative working sets during the deload. */
const MIN_DELOAD_SETS_PER_EXERCISE = 2;

/** The standard engine safety cap still applies during the deload. */
const MAX_DELOAD_SETS_PER_EXERCISE = 6;

/** RP's restorative deload stays well short of failure. */
const MIN_DELOAD_RIR = 4;
const MAX_DELOAD_RIR = 5;

/**
 * One exercise's final accumulation target plus the last working weight actually used. The deload
 * deliberately reads the accumulation baseline, never feedback or logs from a completed deload.
 */
export interface DeloadExerciseInput {
  /** The final accumulation-week target whose stable fields carry into the deload. */
  readonly lastAccumulationTarget: ExerciseTarget;
  /** Final accumulation working weight actually used, in kilograms (`0` for bodyweight). */
  readonly lastWorkingWeight: number;
}

/**
 * Inputs for one muscle's deterministic programmed-deload override.
 *
 * Call once per muscle group so its exercises can share the maintenance-volume target. Axis C owns
 * the configurable RIR ramp and passes its deload-week value into this override.
 */
export interface DeloadOverrideInput {
  /** Final accumulation exercise targets for one muscle group, in caller priority order. */
  readonly exercises: readonly DeloadExerciseInput[];
  /** Volume landmarks for that muscle; `mv` is the primary deload set target. */
  readonly landmark: VolumeLandmark;
  /** Axis C's deload-week RIR, constrained here to RP's restorative `[4, 5]` band. */
  readonly targetRir: number;
}

function sanitiseSetCount(value: number): number {
  return Math.max(0, Math.round(toFinite(value)));
}

function computeDeloadSetDistribution(input: DeloadOverrideInput): number[] {
  const exerciseCount = input.exercises.length;
  if (exerciseCount === 0) return [];

  const lastAccumulationSets = input.exercises.reduce((total, exercise) => {
    return toFinite(total + sanitiseSetCount(exercise.lastAccumulationTarget.targetSets), total);
  }, 0);
  const fallbackSets = Math.round(lastAccumulationSets * DELOAD_VOLUME_RATIO);
  const maintenanceSets = isFiniteNumber(input.landmark.mv)
    ? sanitiseSetCount(input.landmark.mv)
    : fallbackSets;
  const minimumSets = exerciseCount * MIN_DELOAD_SETS_PER_EXERCISE;
  const maximumSets = exerciseCount * MAX_DELOAD_SETS_PER_EXERCISE;
  const totalSets = clamp(Math.max(maintenanceSets, minimumSets), minimumSets, maximumSets);

  const distribution = new Array<number>(exerciseCount).fill(MIN_DELOAD_SETS_PER_EXERCISE);
  let remaining = totalSets - minimumSets;
  let index = 0;
  while (remaining > 0) {
    if (distribution[index] < MAX_DELOAD_SETS_PER_EXERCISE) {
      distribution[index] += 1;
      remaining -= 1;
    }
    index = (index + 1) % exerciseCount;
  }
  return distribution;
}

function computeDeloadWeight(exercise: DeloadExerciseInput): number {
  if (exercise.lastAccumulationTarget.type === 'bodyweight') return 0;

  const lastWorkingWeight = Math.max(0, toFinite(exercise.lastWorkingWeight));
  const reducedWeight = roundToIncrement(
    lastWorkingWeight * DELOAD_LOAD_RATIO,
    exercise.lastAccumulationTarget.loadIncrement,
  );
  return Math.max(0, toFinite(reducedWeight));
}

/**
 * Apply RP's programmed deload to one muscle's final accumulation targets.
 *
 * The override replaces accumulation on both fatigue-driving axes:
 *
 * - sets target the muscle's `MV`; if `MV` is unusable, they fall back to roughly 50% of the final
 *   accumulation volume, distributed round-robin with `2` sets/exercise minimum and `6` maximum;
 * - load becomes roughly 60% of the last working weight, rounded onto `loadIncrement`;
 * - RIR comes from Axis C but is constrained to the restorative `[4, 5]` band.
 *
 * Rep-range fields and every other stable target field carry through unchanged. The function accepts only the
 * final accumulation baseline and emits deload targets; it never computes overload from deload
 * feedback. Use {@link shouldComputeProgressionFromPhase} at rollover to reject deload progression.
 *
 * Pure and total: emitted sets are finite integers in `[2, 6]`, emitted weights are finite and
 * non-negative (`0` for bodyweight), and emitted RIR is a finite integer in `[4, 5]`.
 *
 * @param input - one muscle's final accumulation targets, landmark, and Axis-C deload RIR
 * @returns cloned exercise targets with restorative deload sets, load, and RIR
 */
export function applyDeloadOverride(input: DeloadOverrideInput): ExerciseTarget[] {
  const distribution = computeDeloadSetDistribution(input);
  const targetRir = clamp(
    Math.round(toFinite(input.targetRir, MAX_DELOAD_RIR)),
    MIN_DELOAD_RIR,
    MAX_DELOAD_RIR,
  );

  return input.exercises.map((exercise, index) => ({
    ...exercise.lastAccumulationTarget,
    targetSets: distribution[index],
    targetWeight: computeDeloadWeight(exercise),
    targetRir,
  }));
}

/**
 * Decide whether a completed week may feed week-over-week overload progression.
 *
 * Accumulation weeks progress normally. A deload week is fatigue dissipation, not overload, so it
 * must never become the baseline for Axis A/B progression into a new mesocycle.
 *
 * @param phase - phase of the completed week at rollover
 * @returns `true` only for an accumulation week; `false` for a deload
 */
export function shouldComputeProgressionFromPhase(phase: WeekPhase): boolean {
  return phase === 'accumulation';
}
