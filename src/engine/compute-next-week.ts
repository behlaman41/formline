import type {
  BuilderVolumeProgression,
  ExerciseLog,
  ExerciseTarget,
  MesocycleSchedule,
  MuscleExposureFeedback,
  MuscleGroup,
  TrainingExperience,
  VolumeLandmark,
  WeekPlan,
  WeekPhase,
} from './types';
import { clamp, toFinite } from './safety';
import {
  computeNextLoadAndReps,
  resolveLoggedTopSetWeight,
  type LoadRepProgression,
} from './axis-a-load-rep';
import { distributeSetsRoundRobin } from './axis-b-volume';
import { computeWeekRir } from './axis-c-rir';
import { applyDeloadOverride, type DeloadExerciseInput } from './deload';
import { foldSequentialMuscleExposures, sumEffectiveWeeklySets } from './fold-muscle-exposures';

/**
 * Per-exercise data pairing the planned target with its completed log — the input the top-level
 * orchestrator needs to run Axis A progression on each exercise. Exercises without a log (e.g. the
 * lifter skipped them) must still be included so their targets carry forward unchanged.
 */
export interface ExerciseWithLog {
  /** This week's planned target for the exercise. */
  readonly target: ExerciseTarget;
  /** The exercise's completed log, or `undefined` if it was skipped / not logged. */
  readonly log?: ExerciseLog;
}

/**
 * All inputs the top-level `computeNextWeek` orchestrator needs to materialise next week's plan.
 *
 * The caller (API layer) denormalises Prisma rows into this shape before calling the pure engine.
 * The engine imports nothing and performs no I/O.
 */
export interface ComputeNextWeekInput {
  /** 1-based week number of the completed week whose feedback drives the next plan. */
  readonly completedWeekNumber: number;
  /** The mesocycle's schedule: duration, accumulation weeks, and the RIR ramp. */
  readonly schedule: MesocycleSchedule;
  /** The lifter's training experience (shifts the RIR ramp for beginners). */
  readonly experience: TrainingExperience;
  /**
   * This week's exercise targets paired with their logs, grouped by muscle.
   *
   * The outer key is the muscle group. Within each muscle, exercises must be in stable blueprint
   * priority order — the order determines round-robin set distribution bias.
   */
  readonly exercisesByMuscle: Readonly<Partial<Record<MuscleGroup, readonly ExerciseWithLog[]>>>;
  /**
   * Per-muscle chronological workout feedback from the completed week. The caller derives each
   * exposure from one muscle-group workout's `ExerciseLog`s and supplies stable zero-based
   * `exposureIndex` order. At rollover the engine folds them sequentially through Axis B.
   */
  readonly muscleFeedback: Readonly<
    Partial<Record<MuscleGroup, readonly MuscleExposureFeedback[]>>
  >;
  /** Volume landmarks for every trained muscle (from the static `VolumeLandmark` table). */
  readonly landmarks: Readonly<Partial<Record<MuscleGroup, VolumeLandmark>>>;
  /**
   * Per-muscle blueprint volume policy. Maintain muscles hold at `MV`; omitted muscles default to
   * Axis B so existing callers preserve the standard grow/emphasize behavior.
   */
  readonly volumeProgressionByMuscle?: Readonly<
    Partial<Record<MuscleGroup, BuilderVolumeProgression>>
  >;
}

/**
 * Resolve whether a 1-based week number falls in the accumulation or deload portion of the meso.
 *
 * @param weekNumber - the 1-based week to classify
 * @param schedule - the mesocycle's duration and accumulation-week configuration
 * @returns `'accumulation'` or `'deload'`
 */
function resolveWeekPhase(weekNumber: number, schedule: MesocycleSchedule): WeekPhase {
  const week = Math.max(1, Math.round(toFinite(weekNumber, 1)));
  const durationWeeks = Math.max(1, Math.round(toFinite(schedule.durationWeeks, 1)));
  const rawAccum = toFinite(schedule.accumulationWeeks, Math.max(0, durationWeeks - 1));
  const accumulationWeeks = clamp(Math.round(rawAccum), 0, durationWeeks);
  return week > accumulationWeeks ? 'deload' : 'accumulation';
}

/**
 * The Axis-A result used for an exercise that was skipped (no log at all).
 *
 * The target carries forward untouched, and the performance signal is the neutral `'met'` so Axis B
 * neither rewards nor punishes a muscle for a session that never happened. The anchor is the
 * planned weight itself, so nothing downstream can mistake a skip for a re-anchor.
 *
 * @param target - the planned target being carried forward
 * @returns an Axis-A slice that holds the target exactly as planned
 */
export function holdTargetWithoutLog(target: ExerciseTarget): LoadRepProgression {
  const heldWeight = Math.max(0, toFinite(target.targetWeight));
  return {
    targetWeight: target.targetWeight,
    targetReps: target.targetReps,
    performance: 'met',
    reasonCode: 'target_held_no_log',
    anchorWeight: heldWeight,
    anchorAdjusted: false,
  };
}

/**
 * Apply Axis A progression to one exercise and merge the result into a new target for next week.
 *
 * If the exercise has no log (skipped), the current target carries forward unchanged with the
 * `'met'` performance signal so Axis B treats it neutrally.
 *
 * @param exerciseWithLog - the current target and its optional log
 * @returns the Axis-A-progressed target for next week (sets and RIR are patched later by B and C)
 */
function progressExerciseAxisA(exerciseWithLog: ExerciseWithLog): {
  target: ExerciseTarget;
  axisA: LoadRepProgression;
} {
  const { target, log } = exerciseWithLog;

  if (!log || log.sets.length === 0) {
    // No log: carry forward unchanged with a neutral performance signal.
    return { target, axisA: holdTargetWithoutLog(target) };
  }

  const axisA = computeNextLoadAndReps(target, log);
  return {
    target: {
      ...target,
      targetWeight: axisA.targetWeight,
      targetReps: axisA.targetReps,
    },
    axisA,
  };
}

/**
 * Compute the materialised plan for the next week of a mesocycle — the top-level orchestrator that
 * composes the three independent progression axes and the deload override into a complete
 * {@link WeekPlan}.
 *
 * **Accumulation weeks** (standard progression):
 * 1. **Axis A** (per exercise) — progress each exercise's load/reps from its logged top set.
 * 2. **Axis B** (per muscle) — maintain muscles hold at `MV`; grow/emphasize muscles compute the
 *    next per-muscle set count from recovery feedback, clamped into `[MEV, MRV]`. Distribute the
 *    resulting set count round-robin across the muscle's exercises.
 * 3. **Axis C** (per week) — compute the global target RIR from the configurable ramp.
 * 4. Merge: each exercise gets its Axis-A weight/reps, Axis-B sets, and Axis-C RIR.
 *
 * **Deload weeks** bypass accumulation progression entirely:
 * - Sets target the muscle's `MV` (maintenance volume), load ≈ 60% of last working weight,
 *   and RIR is constrained to the restorative `[4, 5]` band. The deload override reads the
 *   final accumulation targets, never feedback from a completed deload.
 *
 * Pure and total: every numeric output is finite and within safety clamps. An exercise without a
 * log carries forward unchanged with a neutral `'met'` signal. Empty muscle groups produce no
 * exercises in the plan.
 *
 * @param input - the completed week's targets, logs, feedback, landmarks, and schedule
 * @returns the materialised `WeekPlan` for the next week
 *
 * @see {@link computeNextLoadAndReps} — Axis A (load/rep per exercise)
 * @see {@link computeNextMuscleSets} — Axis B (set/volume per muscle)
 * @see {@link computeWeekRir} — Axis C (RIR per week)
 * @see {@link applyDeloadOverride} — deload override (final week)
 */
export function computeNextWeek(input: ComputeNextWeekInput): WeekPlan {
  const completedWeek = Math.max(1, Math.round(toFinite(input.completedWeekNumber, 1)));
  const nextWeekNumber = completedWeek + 1;
  const nextPhase = resolveWeekPhase(nextWeekNumber, input.schedule);
  const nextRir = computeWeekRir(input.schedule, nextWeekNumber, input.experience);

  const muscles = Object.keys(input.exercisesByMuscle) as MuscleGroup[];
  const allExercises: ExerciseTarget[] = [];

  if (nextPhase === 'deload') {
    // ── Deload: bypass Axis A/B, apply the deload override per muscle ─────────────
    for (const muscle of muscles) {
      const exercisesWithLogs = input.exercisesByMuscle[muscle];
      if (!exercisesWithLogs || exercisesWithLogs.length === 0) continue;

      const landmark = input.landmarks[muscle];
      if (!landmark) continue;

      // The deload reads the final accumulation targets and last working weights.
      const deloadInputs: DeloadExerciseInput[] = exercisesWithLogs.map((ewl) => ({
        lastAccumulationTarget: ewl.target,
        lastWorkingWeight: resolveLastWorkingWeight(ewl),
      }));

      const deloadTargets = applyDeloadOverride({
        exercises: deloadInputs,
        landmark,
        targetRir: nextRir,
      });

      allExercises.push(...deloadTargets);
    }
  } else {
    // ── Accumulation: compose Axis A → Axis B → Axis C ────────────────────────────
    for (const muscle of muscles) {
      const exercisesWithLogs = input.exercisesByMuscle[muscle];
      if (!exercisesWithLogs || exercisesWithLogs.length === 0) continue;

      const landmark = input.landmarks[muscle];
      const exposures = input.muscleFeedback[muscle];

      // Step 1: Axis A — progress each exercise's load/reps.
      const axisAResults = exercisesWithLogs.map(progressExerciseAxisA);

      // Step 2: Axis B — compute next per-muscle set count and distribute.
      let setDistribution: number[];
      if (landmark && input.volumeProgressionByMuscle?.[muscle] === 'maintain') {
        setDistribution = distributeSetsRoundRobin(landmark.mv, axisAResults.length);
      } else if (landmark && exposures && exposures.length > 0) {
        const actualWeeklySets = sumEffectiveWeeklySets(
          exercisesWithLogs.map((ewl) => ({
            loggedSets: ewl.log?.sets.length ?? 0,
            isUnilateral: ewl.target.isUnilateral,
          })),
        );
        const { nextSets } = foldSequentialMuscleExposures(actualWeeklySets, exposures, landmark);
        setDistribution = distributeSetsRoundRobin(nextSets, axisAResults.length);
      } else {
        // No landmark or feedback: carry forward each exercise's existing set count.
        setDistribution = axisAResults.map((r) =>
          Math.max(1, Math.round(toFinite(r.target.targetSets, 1))),
        );
      }

      // Step 3: Merge Axis A weight/reps, Axis B sets, and Axis C RIR into final targets.
      for (let i = 0; i < axisAResults.length; i++) {
        const progressed = axisAResults[i].target;
        const sets = setDistribution[i] ?? 1;
        allExercises.push({
          ...progressed,
          targetSets: sets,
          targetRir: nextRir,
        });
      }
    }
  }

  return {
    weekNumber: nextWeekNumber,
    phase: nextPhase,
    targetRir: nextRir,
    exercises: allExercises,
  };
}

/**
 * Resolve the last working weight from an exercise's log — the weight used on the first (top) set,
 * falling back to the planned `targetWeight` when no usable log exists.
 *
 * Shares {@link resolveLoggedTopSetWeight} with the Axis-A anchor so "what the lifter actually
 * lifted" has exactly one definition in the engine.
 *
 * @param ewl - the exercise with its optional log
 * @returns the last working weight in kilograms (`≥ 0`)
 */
function resolveLastWorkingWeight(ewl: ExerciseWithLog): number {
  return resolveLoggedTopSetWeight(ewl.log, ewl.target.targetWeight);
}
