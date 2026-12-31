import type { Entry } from "../model";

/**
 * Exact lifts only. A set on one movement says nothing reliable about another,
 * so no variant, machine or dumbbell is translated.
 */
export const STARTING_LIFTS = ["barbell-bench-press", "back-squat"];

/** Beyond this, rep-based estimates spread too far to be worth showing. */
export const MAX_SET_REPS = 10;
export const MAX_TARGET_REPS = 20;
/** A further margin below the estimate, so a first set starts light. */
export const MARGIN = 0.9;

/**
 * Offered only where nothing better exists: a first time on that exact lift,
 * no target from history, no deload, swap or discomfort.
 */
export function offersStartingWeight({
  entry,
  hasHistory,
  deload,
  swapped,
  caution,
}: {
  entry: Entry;
  hasHistory: boolean;
  deload: boolean;
  swapped: boolean;
  caution: boolean;
}): boolean {
  return (
    STARTING_LIFTS.includes(entry.slot.exerciseId) &&
    entry.sets.every((set) => set === null) &&
    entry.target.kg === null &&
    !hasHistory &&
    !deload &&
    !swapped &&
    !caution
  );
}

/**
 * A conservative load for `targetReps` from one recent controlled set of
 * `kg` × `reps`. Takes the lower of Epley and Brzycki, never more
 * than the set entered, 90% of that, rounded down to the lift's increment.
 * Not a max and not a target: null when the inputs can't support one.
 */
export function startingWeight(
  kg: number,
  reps: number,
  targetReps: number,
  increment: number,
): number | null {
  if (
    !(kg > 0) ||
    !Number.isFinite(kg) ||
    !Number.isInteger(reps) ||
    reps < 1 ||
    reps > MAX_SET_REPS ||
    !Number.isInteger(targetReps) ||
    targetReps < 1 ||
    targetReps > MAX_TARGET_REPS ||
    !(increment > 0) ||
    !Number.isFinite(increment)
  )
    return null;
  // Each formula there and back: the same reps give back the same load.
  const at = Math.min(
    (kg * (1 + reps / 30)) / (1 + targetReps / 30),
    (kg * (37 - targetReps)) / (37 - reps),
  );
  const load = Math.min(kg, at) * MARGIN;
  // Don't lose a whole increment to floating-point drift at an exact step.
  const steps = Math.floor(load / increment + 1e-9);
  const rounded = Math.round(steps * increment * 100) / 100;
  return rounded > 0 && Number.isFinite(rounded) && rounded <= kg
    ? rounded
    : null;
}
