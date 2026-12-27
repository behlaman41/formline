import type { ExerciseType } from './types';
import { isFiniteNumber, roundToIncrement, toFinite } from './safety';

/**
 * One step of an unlogged warm-up ramp.
 *
 * Warm-ups are **guidance, never data**: they are recomputed for display and never persisted as
 * sets, so they can never feed Axis A, Axis B, or weekly volume. Only working sets progress a plan.
 */
export type WarmupStep =
  /** A concrete prescribed warm-up weight, derived from the working weight. */
  | { readonly kind: 'weighted'; readonly weightKg: number; readonly reps: number }
  /** No prescribed weight yet: pick a load by feel, described as a rough rep-max. */
  | { readonly kind: 'find_load'; readonly feel: 'rm30' | 'rm20' | 'rm10'; readonly reps: number }
  /** A bodyweight movement: one easy submaximal set of the movement itself. */
  | { readonly kind: 'bodyweight'; readonly reps: number };

/** Inputs for one exercise's warm-up ramp. All fields are denormalised by the caller. */
export interface WarmupRampInput {
  /** Equipment type; `bodyweight` has no external load to ramp. */
  readonly type: ExerciseType;
  /** The prescribed working weight in kilograms; `0` means "no prescribed weight yet". */
  readonly workingWeightKg: number;
  /** The exercise's loadable weight step in kilograms (`0` when there is no usable step). */
  readonly loadIncrement: number;
  /** The working set's target reps, used to size the bodyweight warm-up set. */
  readonly targetReps: number;
}

/**
 * RP's percent-of-working-weight warm-up ramp: progressively heavier, progressively fewer reps, so
 * the lifter arrives at the working set primed rather than pre-fatigued.
 */
export const WARMUP_PERCENT_RAMP: readonly { readonly pct: number; readonly reps: number }[] = [
  { pct: 0.5, reps: 8 },
  { pct: 0.7, reps: 4 },
  { pct: 0.9, reps: 1 },
];

/**
 * RP's find-the-load ramp for an exercise with no prescribed weight (effort-first week 1). Each
 * step is described by feel — "a weight you could lift about N times" — because the lifter has no
 * number to take a percentage of. Copy is the UI/Cadence layer's job.
 */
export const WARMUP_FIND_LOAD_RAMP: readonly {
  readonly feel: 'rm30' | 'rm20' | 'rm10';
  readonly reps: number;
}[] = [
  { feel: 'rm30', reps: 12 },
  { feel: 'rm20', reps: 8 },
  { feel: 'rm10', reps: 4 },
];

/** A bodyweight warm-up is one easy set at roughly half the working reps, never fewer than one. */
const BODYWEIGHT_WARMUP_REP_RATIO = 0.5;

/**
 * Compute the unlogged warm-up ramp for one exercise (contract: "warm-ups are guidance, never
 * logged"; RP prescribes a short ascending ramp before the first working set).
 *
 * Three shapes, selected deterministically:
 *
 * - **Bodyweight** → a single easy set of the movement at `max(1, round(targetReps / 2))` reps.
 * - **Loaded with a prescribed working weight** → {@link WARMUP_PERCENT_RAMP}, each step rounded
 *   onto `loadIncrement`. A step is dropped when its rounded weight lands at or below `0`, at or
 *   above the working weight, or on the same weight as the step before it — which is why a coarse
 *   increment on a light load naturally collapses to fewer steps (and may collapse to none at all,
 *   meaning "no ramp needed, just start").
 * - **Loaded with no prescribed weight** (`workingWeightKg === 0`, effort-first week 1) →
 *   {@link WARMUP_FIND_LOAD_RAMP}: `~30RM × 12 → ~20RM × 8 → ~10RM × 4`, the lifter's own
 *   calibration ramp.
 *
 * Pure and total: every emitted weight is finite and strictly positive, every emitted rep count is
 * a positive integer, and the ramp is always strictly ascending in weight.
 *
 * @param input - the exercise's type, prescribed working weight, loadable increment, and target reps
 * @returns the ordered warm-up steps to display (possibly empty for a very light loaded working set)
 */
export function computeWarmupRamp(input: WarmupRampInput): readonly WarmupStep[] {
  if (input.type === 'bodyweight') {
    const targetReps = Math.max(0, toFinite(input.targetReps));
    const reps = Math.max(1, Math.round(targetReps * BODYWEIGHT_WARMUP_REP_RATIO));
    return [{ kind: 'bodyweight', reps }];
  }

  const workingWeight = Math.max(0, toFinite(input.workingWeightKg));
  if (workingWeight <= 0) {
    return WARMUP_FIND_LOAD_RAMP.map((step) => ({
      kind: 'find_load' as const,
      feel: step.feel,
      reps: step.reps,
    }));
  }

  const increment = Math.max(0, toFinite(input.loadIncrement));
  const steps: WarmupStep[] = [];
  let previousWeight = 0;
  for (const { pct, reps } of WARMUP_PERCENT_RAMP) {
    const rounded = roundToIncrement(workingWeight * pct, increment);
    if (!isFiniteNumber(rounded)) continue;
    if (rounded <= 0 || rounded >= workingWeight || rounded === previousWeight) continue;
    steps.push({ kind: 'weighted', weightKg: rounded, reps });
    previousWeight = rounded;
  }
  return steps;
}
