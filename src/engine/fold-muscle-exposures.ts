import { computeNextMuscleSets } from './axis-b-volume';
import { toFinite } from './safety';
import type { MuscleExposureFeedback, MuscleFeedback, VolumeLandmark } from './types';

/** Logged set-count input used to sum a muscle's actual completed weekly volume. */
export interface WeeklyExerciseSetCount {
  /** Number of working sets actually logged for the exercise. */
  readonly loggedSets: number;
  /** `true` when each logged unilateral set counts once per side. */
  readonly isUnilateral: boolean;
}

/** One transparent Mezo-policy step in the chronological Axis-B exposure fold. */
export interface SequentialExposureFoldStep {
  /** Stable zero-based chronological order supplied for the exposure. */
  readonly exposureIndex: number;
  /** Axis-B delta selected for this exposure. */
  readonly setsToAdd: number;
  /** Running weekly-set target after the exposure is applied and clamped. */
  readonly nextSets: number;
}

/** Result of folding a muscle's chronological workout feedback through the settled Axis-B matrix. */
export interface SequentialExposureFold {
  /** Actual completed weekly sets before feedback deltas, including unilateral doubling. */
  readonly actualWeeklySets: number;
  /** Final next-week muscle-set target after every chronological exposure is folded. */
  readonly nextSets: number;
  /** Auditable fold steps in chronological order. */
  readonly steps: readonly SequentialExposureFoldStep[];
}

/**
 * Sum one muscle's actual completed weekly working sets.
 *
 * RP counts unilateral work once per side, so each logged unilateral set contributes two effective
 * sets. Inputs are sanitised into non-negative integers; malformed values never escape.
 *
 * @param exercises - completed logged set counts for one muscle's exercises
 * @returns finite non-negative effective weekly sets, including unilateral doubling
 */
export function sumEffectiveWeeklySets(exercises: readonly WeeklyExerciseSetCount[]): number {
  return exercises.reduce((sum, exercise) => {
    const loggedSets = Math.max(0, Math.floor(toFinite(exercise.loggedSets)));
    return sum + (exercise.isUnilateral ? loggedSets * 2 : loggedSets);
  }, 0);
}

/**
 * Fold chronological muscle-group workout feedback through the settled Axis-B matrix.
 *
 * **RP-confirmed:** future volume responds continuously to feedback collected after each
 * muscle-group workout. **Mezo-policy:** at week rollover, start from separately summed actual
 * weekly sets, sort by explicit `exposureIndex`, and apply each exposure sequentially through
 * {@link computeNextMuscleSets}. This keeps the proprietary gap transparent and deterministic.
 *
 * Each exposure's own `workloadRating` travels with it, so an exposure that reported excessive
 * workload cannot add sets at that step even if a later, easier exposure still can.
 *
 * @param actualWeeklySets - separately summed effective weekly sets for the completed week
 * @param exposures - per-workout feedback, processed in explicit chronological order
 * @param landmark - static MEV/MRV clamp for the muscle
 * @returns actual weekly baseline, auditable fold steps, and the final next-week set target
 */
export function foldSequentialMuscleExposures(
  actualWeeklySets: number,
  exposures: readonly MuscleExposureFeedback[],
  landmark: VolumeLandmark,
): SequentialExposureFold {
  const baseline = Math.max(0, Math.floor(toFinite(actualWeeklySets)));
  let nextSets = baseline;
  const steps: SequentialExposureFoldStep[] = [];

  const chronological = exposures
    .map((feedback, inputIndex) => ({
      feedback,
      inputIndex,
      exposureIndex: Math.max(0, Math.floor(toFinite(feedback.exposureIndex, inputIndex))),
    }))
    .sort(
      (left, right) =>
        left.exposureIndex - right.exposureIndex || left.inputIndex - right.inputIndex,
    );

  for (const { feedback, exposureIndex } of chronological) {
    const axisBFeedback: MuscleFeedback = {
      muscleGroup: feedback.muscleGroup,
      currentSets: nextSets,
      jointSoreness: feedback.jointSoreness,
      musclePump: feedback.musclePump,
      muscleSoreness: feedback.muscleSoreness,
      workloadRating: feedback.workloadRating,
      performance: feedback.performance,
    };
    const progression = computeNextMuscleSets(axisBFeedback, landmark);
    nextSets = progression.nextSets;
    steps.push({
      exposureIndex,
      setsToAdd: progression.setsToAdd,
      nextSets,
    });
  }

  return {
    actualWeeklySets: baseline,
    nextSets,
    steps,
  };
}
