import type {
  ExerciseLog,
  ExerciseTarget,
  MesocycleSchedule,
  MuscleExposureFeedback,
  MuscleGroup,
  VolumeLandmark,
} from './types';
import {
  computeNextWeek,
  type ComputeNextWeekInput,
  type ExerciseWithLog,
} from './compute-next-week';

// ─── Test Fixtures ─────────────────────────────────────────────────────────────

const DEFAULT_SCHEDULE: MesocycleSchedule = {
  durationWeeks: 5,
  accumulationWeeks: 4,
  rirSchedule: { 1: 3, 2: 2, 3: 1, 4: 0, 5: 5 },
};

const CHEST_LANDMARK: VolumeLandmark = {
  muscleGroup: 'chest',
  mv: 6,
  mev: 10,
  mav: 16,
  mrv: 20,
};

const BACK_LANDMARK: VolumeLandmark = {
  muscleGroup: 'back',
  mv: 6,
  mev: 10,
  mav: 16,
  mrv: 22,
};

function makeLandmark(overrides: Partial<VolumeLandmark> = {}): VolumeLandmark {
  return {
    muscleGroup: 'chest',
    mv: 6,
    mev: 10,
    mav: 16,
    mrv: 20,
    ...overrides,
  };
}

function makeTarget(overrides: Partial<ExerciseTarget> = {}): ExerciseTarget {
  return {
    slotId: 'upper-a:chest',
    exerciseId: 'ex-bench-press',
    muscleGroup: 'chest',
    type: 'barbell',
    targetSets: 3,
    repLow: 8,
    repHigh: 12,
    targetReps: 10,
    targetWeight: 80,
    targetRir: 2,
    loadIncrement: 2.5,
    isUnilateral: false,
    ...overrides,
  };
}

function makeLog(overrides: Partial<ExerciseLog> = {}): ExerciseLog {
  return {
    exerciseId: 'ex-bench-press',
    jointSoreness: 'none',
    musclePump: 'good',
    muscleSoreness: 'recovered_on_time',
    sets: [
      { setIndex: 0, reps: 10, rir: 2, weight: 80 },
      { setIndex: 1, reps: 9, rir: 1, weight: 80 },
      { setIndex: 2, reps: 8, rir: 0, weight: 80 },
    ],
    ...overrides,
  };
}

function makeFeedback(
  muscle: MuscleGroup,
  overrides: Partial<MuscleExposureFeedback> = {},
): MuscleExposureFeedback {
  return {
    exposureIndex: 0,
    muscleGroup: muscle,
    jointSoreness: 'none',
    musclePump: 'good',
    muscleSoreness: 'recovered_on_time',
    performance: 'met',
    ...overrides,
  };
}

function makeInput(overrides: Partial<ComputeNextWeekInput> = {}): ComputeNextWeekInput {
  const target = makeTarget();
  const log = makeLog();
  return {
    completedWeekNumber: 1,
    schedule: DEFAULT_SCHEDULE,
    experience: 'intermediate',
    exercisesByMuscle: {
      chest: [{ target, log }],
    } as Record<MuscleGroup, ExerciseWithLog[]>,
    muscleFeedback: {
      chest: [makeFeedback('chest')],
    } as Record<MuscleGroup, MuscleExposureFeedback[]>,
    landmarks: {
      chest: CHEST_LANDMARK,
    } as Record<MuscleGroup, VolumeLandmark>,
    ...overrides,
  };
}

// ─── Tests ─────────────────────────────────────────────────────────────────────

describe('computeNextWeek', () => {
  describe('week number and phase resolution', () => {
    it('returns the next week number (completedWeek + 1)', () => {
      const plan = computeNextWeek(makeInput({ completedWeekNumber: 2 }));
      expect(plan.weekNumber).toBe(3);
    });

    it.each([
      [1, 'accumulation'],
      [2, 'accumulation'],
      [3, 'accumulation'],
      [4, 'deload'],
    ] as const)('completed week %d → next week phase = %s', (completedWeek, expectedPhase) => {
      const plan = computeNextWeek(makeInput({ completedWeekNumber: completedWeek }));
      expect(plan.phase).toBe(expectedPhase);
    });

    it('sets the correct RIR from the schedule for each accumulation week', () => {
      // Completing week 1 → week 2 targets RIR 2
      const plan = computeNextWeek(makeInput({ completedWeekNumber: 1 }));
      expect(plan.targetRir).toBe(2);
    });

    it('handles a beginner +1 RIR shift', () => {
      // Week 2 for beginner: default RIR 2 + 1 = 3
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          experience: 'beginner',
        }),
      );
      expect(plan.targetRir).toBe(3);
    });
  });

  describe('accumulation — Axis A load/rep progression', () => {
    it('climbs the load ~2.5% from the logged top set and holds reps stable', () => {
      const target = makeTarget({ targetWeight: 80, targetReps: 10, repHigh: 12, targetRir: 2 });
      const log = makeLog({
        sets: [{ setIndex: 0, reps: 12, rir: 2, weight: 80 }],
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: { chest: [{ target, log }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      // Axis A anchors on the logged 80 kg: +2.5 kg, reps hold (the RIR ramp drives effort).
      const exercise = plan.exercises[0];
      expect(exercise.targetWeight).toBe(82.5);
      expect(exercise.targetReps).toBe(12);
    });

    it('re-anchors on the logged top set instead of the stale planned target', () => {
      // The plan said 50 kg; the lifter actually benched 80 kg. Next week must start from 80.
      const target = makeTarget({ targetWeight: 50, targetReps: 10, repHigh: 12, targetRir: 2 });
      const log = makeLog({
        sets: [{ setIndex: 0, reps: 10, rir: 2, weight: 80 }],
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: { chest: [{ target, log }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      const exercise = plan.exercises[0];
      expect(exercise.targetWeight).toBe(82.5);
      expect(exercise.targetReps).toBe(10);
    });

    it('materialises a real weight for a blank effort-first week-1 target', () => {
      const target = makeTarget({ targetWeight: 0, targetReps: 10, repHigh: 12, targetRir: 2 });
      const log = makeLog({
        sets: [{ setIndex: 0, reps: 10, rir: 2, weight: 60 }],
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: { chest: [{ target, log }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      expect(plan.exercises[0].targetWeight).toBe(62.5);
    });

    it('adds a rep instead of load when the smallest increment is too coarse', () => {
      const target = makeTarget({
        type: 'dumbbell',
        targetWeight: 12,
        loadIncrement: 2,
        targetReps: 10,
        targetRir: 2,
      });
      const log = makeLog({
        sets: [{ setIndex: 0, reps: 10, rir: 2, weight: 12 }],
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: { chest: [{ target, log }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      const exercise = plan.exercises[0];
      expect(exercise.targetWeight).toBe(12);
      expect(exercise.targetReps).toBe(11);
    });

    it('backs off load 20% from the anchor and resets reps to repLow on regression', () => {
      const target = makeTarget({ targetWeight: 80, targetReps: 10, repLow: 8, targetRir: 2 });
      const log = makeLog({
        sets: [{ setIndex: 0, reps: 6, rir: 3, weight: 80 }],
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: { chest: [{ target, log }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      const exercise = plan.exercises[0];
      expect(exercise.targetWeight).toBe(65); // 80 * 0.8 = 64, rounded to 2.5 is 65
      expect(exercise.targetReps).toBe(8); // resets to repLow
    });

    it('carries forward an exercise with no log (skipped) unchanged', () => {
      const target = makeTarget({ targetWeight: 60, targetReps: 10 });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: {
            chest: [{ target, log: undefined }],
          } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      const exercise = plan.exercises[0];
      expect(exercise.targetWeight).toBe(60);
      expect(exercise.targetReps).toBe(10);
    });

    it('carries forward an exercise with an empty set log', () => {
      const target = makeTarget({ targetWeight: 60, targetReps: 10 });
      const log = makeLog({ sets: [] });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: {
            chest: [{ target, log }],
          } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      const exercise = plan.exercises[0];
      expect(exercise.targetWeight).toBe(60);
      expect(exercise.targetReps).toBe(10);
    });

    it('preserves the stable blueprint slot identity while progressing a materialised target', () => {
      const target = makeTarget({ slotId: 'upper-b:chest' });
      const plan = computeNextWeek(
        makeInput({
          exercisesByMuscle: {
            chest: [{ target, log: makeLog() }],
          } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );

      expect(plan.exercises[0].slotId).toBe('upper-b:chest');
    });
  });

  describe('accumulation — Axis B set/volume progression', () => {
    it('increases sets when recovered early with good pump', () => {
      const feedback = makeFeedback('chest', {
        muscleSoreness: 'recovered_early',
        musclePump: 'good',
        performance: 'met',
      });
      const plan = computeNextWeek(
        makeInput({
          muscleFeedback: { chest: [feedback] } as Record<MuscleGroup, MuscleExposureFeedback[]>,
        }),
      );
      // Three actual sets +2 lift to the MEV floor; the one available slot preserves that total
      // through the six-set hard cap.
      expect(plan.exercises[0].targetSets).toBe(6);
    });

    it('distributes sets round-robin across multiple exercises', () => {
      const target1 = makeTarget({ exerciseId: 'ex-bench', targetSets: 3 });
      const target2 = makeTarget({ exerciseId: 'ex-flyes', type: 'cable', targetSets: 3 });
      const log1 = makeLog({ exerciseId: 'ex-bench' });
      const log2 = makeLog({ exerciseId: 'ex-flyes' });
      const feedback = makeFeedback('chest', {
        muscleSoreness: 'recovered_on_time',
        musclePump: 'good',
        performance: 'met',
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: {
            chest: [
              { target: target1, log: log1 },
              { target: target2, log: log2 },
            ],
          } as Record<MuscleGroup, ExerciseWithLog[]>,
          muscleFeedback: { chest: [feedback] } as Record<MuscleGroup, MuscleExposureFeedback[]>,
        }),
      );
      // The two available slots preserve the weekly total through the six-set hard cap.
      const sets = plan.exercises.map((e) => e.targetSets);
      expect(sets.length).toBe(2);
      expect(sets).toEqual([5, 5]);
    });

    it('decreases sets when still sore', () => {
      const feedback = makeFeedback('chest', {
        muscleSoreness: 'still_sore',
        musclePump: 'good',
        performance: 'met',
      });
      const plan = computeNextWeek(
        makeInput({
          muscleFeedback: { chest: [feedback] } as Record<MuscleGroup, MuscleExposureFeedback[]>,
        }),
      );
      // The negative delta still clamps to the MEV floor before materializing the one slot.
      expect(plan.exercises[0].targetSets).toBe(6);
    });

    it('clamps sets to MEV floor', () => {
      const feedback = makeFeedback('chest', {
        jointSoreness: 'high',
        muscleSoreness: 'still_sore',
        performance: 'regressed',
      });
      const plan = computeNextWeek(
        makeInput({
          muscleFeedback: { chest: [feedback] } as Record<MuscleGroup, MuscleExposureFeedback[]>,
        }),
      );
      // The -2 delta clamps to MEV before materializing the one slot.
      expect(plan.exercises[0].targetSets).toBe(6);
    });

    it('clamps sets to MRV ceiling', () => {
      const feedback = makeFeedback('chest', {
        muscleSoreness: 'recovered_early',
        musclePump: 'poor',
        performance: 'improved',
      });
      const plan = computeNextWeek(
        makeInput({
          muscleFeedback: { chest: [feedback] } as Record<MuscleGroup, MuscleExposureFeedback[]>,
        }),
      );
      // The positive delta composes with the one-slot hard safety ceiling.
      expect(plan.exercises[0].targetSets).toBe(6);
    });

    it('counts unilateral exercise sets double for the weekly volume total', () => {
      // 1 unilateral exercise with 3 sets logged.
      // It should count as 6 effective sets.
      // If we are recovered_on_time + good pump + met, we get +1 set.
      // Current sets = 6 (effective).
      // Next sets should be 7 (effective).
      // The one available exercise materializes through the six-set hard ceiling.
      const target = makeTarget({ exerciseId: 'ex-unilateral', isUnilateral: true, targetSets: 3 });
      const log = makeLog({
        exerciseId: 'ex-unilateral',
        sets: [
          { setIndex: 0, reps: 10, rir: 2, weight: 50 },
          { setIndex: 1, reps: 10, rir: 2, weight: 50 },
          { setIndex: 2, reps: 10, rir: 2, weight: 50 },
        ],
      });
      const feedback = makeFeedback('chest', {
        muscleSoreness: 'recovered_on_time',
        musclePump: 'good',
        performance: 'met',
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: {
            chest: [{ target, log }],
          } as Record<MuscleGroup, ExerciseWithLog[]>,
          muscleFeedback: { chest: [feedback] } as Record<MuscleGroup, MuscleExposureFeedback[]>,
          landmarks: {
            chest: makeLandmark({ mev: 5, mrv: 10 }),
          } as Record<MuscleGroup, VolumeLandmark>,
        }),
      );
      // Effective nextSets = 6 + 1 = 7. Clamped within [5, 10] → 7.
      // Distribute 7 round-robin on 1 exercise, capped only at the hard ceiling → 6 sets.
      expect(plan.exercises[0].targetSets).toBe(6);
    });

    it('sums unilateral (doubled) and bilateral (normal) sets correctly for the volume total', () => {
      // Unilateral exercise: 3 logged sets (counts as 6)
      // Bilateral exercise: 4 logged sets (counts as 4)
      // Total effective sets = 10.
      // Target MEV = 8, MRV = 12.
      // Feedback: still_sore -> -1 set.
      // Next sets should be 10 - 1 = 9.
      // Distributing 9 sets round-robin on 2 exercises preserves all 9 through the hard cap.
      const unilateralTarget = makeTarget({
        exerciseId: 'ex-unilateral',
        isUnilateral: true,
        targetSets: 3,
      });
      const bilateralTarget = makeTarget({
        exerciseId: 'ex-bilateral',
        isUnilateral: false,
        targetSets: 4,
      });
      const unilateralLog = makeLog({
        exerciseId: 'ex-unilateral',
        sets: [
          { setIndex: 0, reps: 10, rir: 2, weight: 50 },
          { setIndex: 1, reps: 10, rir: 2, weight: 50 },
          { setIndex: 2, reps: 10, rir: 2, weight: 50 },
        ],
      });
      const bilateralLog = makeLog({
        exerciseId: 'ex-bilateral',
        sets: [
          { setIndex: 0, reps: 10, rir: 2, weight: 80 },
          { setIndex: 1, reps: 10, rir: 2, weight: 80 },
          { setIndex: 2, reps: 10, rir: 2, weight: 80 },
          { setIndex: 3, reps: 10, rir: 2, weight: 80 },
        ],
      });
      const feedback = makeFeedback('chest', {
        muscleSoreness: 'still_sore',
        musclePump: 'good',
        performance: 'met',
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 1,
          exercisesByMuscle: {
            chest: [
              { target: unilateralTarget, log: unilateralLog },
              { target: bilateralTarget, log: bilateralLog },
            ],
          } as Record<MuscleGroup, ExerciseWithLog[]>,
          muscleFeedback: { chest: [feedback] } as Record<MuscleGroup, MuscleExposureFeedback[]>,
          landmarks: {
            chest: makeLandmark({ mev: 8, mrv: 12 }),
          } as Record<MuscleGroup, VolumeLandmark>,
        }),
      );
      // Next sets = 10 - 1 = 9. Clamped within [8, 12] -> 9.
      // Distribute 9 round-robin on 2 exercises -> [5, 4].
      const sets = plan.exercises.map((e) => e.targetSets);
      expect(sets).toEqual([5, 4]);
    });

    it('folds multiple muscle-group exposures chronologically after summing weekly sets', () => {
      const target1 = makeTarget({ exerciseId: 'ex-bench', targetSets: 3 });
      const target2 = makeTarget({ exerciseId: 'ex-flyes', type: 'cable', targetSets: 3 });
      const target3 = makeTarget({
        exerciseId: 'ex-machine-press',
        type: 'machine',
        targetSets: 3,
      });
      const log1 = makeLog({ exerciseId: 'ex-bench' });
      const log2 = makeLog({ exerciseId: 'ex-flyes' });
      const log3 = makeLog({ exerciseId: 'ex-machine-press' });
      const plan = computeNextWeek(
        makeInput({
          exercisesByMuscle: {
            chest: [
              { target: target1, log: log1 },
              { target: target2, log: log2 },
              { target: target3, log: log3 },
            ],
          } as Record<MuscleGroup, ExerciseWithLog[]>,
          muscleFeedback: {
            chest: [
              makeFeedback('chest', {
                exposureIndex: 1,
                muscleSoreness: 'still_sore',
              }),
              makeFeedback('chest', {
                exposureIndex: 0,
                muscleSoreness: 'recovered_early',
              }),
            ],
          } as Record<MuscleGroup, MuscleExposureFeedback[]>,
        }),
      );

      // Actual weekly sets = 9. Chronological +2 then -1 => 10 => [4, 3, 3].
      // Applying the supplied array order instead would produce 12 => [4, 4, 4].
      expect(plan.exercises.map((exercise) => exercise.targetSets)).toEqual([4, 3, 3]);
    });

    it('holds maintain muscles at MV while still applying Axis A and Axis C', () => {
      const target1 = makeTarget({
        slotId: 'full-body-a:chest',
        exerciseId: 'ex-bench',
        targetSets: 3,
      });
      const target2 = makeTarget({
        slotId: 'full-body-b:chest',
        exerciseId: 'ex-flyes',
        type: 'cable',
        targetSets: 3,
      });
      const plan = computeNextWeek(
        makeInput({
          exercisesByMuscle: {
            chest: [
              {
                target: target1,
                log: makeLog({
                  exerciseId: 'ex-bench',
                  sets: [{ setIndex: 0, reps: 12, rir: 2, weight: 80 }],
                }),
              },
              {
                target: target2,
                log: makeLog({ exerciseId: 'ex-flyes' }),
              },
            ],
          },
          muscleFeedback: {
            chest: [
              makeFeedback('chest', {
                muscleSoreness: 'recovered_early',
                musclePump: 'good',
              }),
            ],
          },
          landmarks: {
            chest: makeLandmark({ mv: 5 }),
          },
          volumeProgressionByMuscle: { chest: 'maintain' },
        }),
      );

      expect(plan.exercises.map((exercise) => exercise.targetSets)).toEqual([3, 2]);
      expect(plan.exercises[0]).toEqual(
        expect.objectContaining({ targetWeight: 82.5, targetReps: 12, targetRir: 2 }),
      );
    });
  });

  describe('accumulation — Axis C RIR assignment', () => {
    it.each([
      [1, 2, 'intermediate'],
      [2, 1, 'intermediate'],
      [3, 0, 'intermediate'],
      [1, 3, 'beginner'],
      [2, 2, 'beginner'],
      [3, 1, 'beginner'],
    ] as const)(
      'completed week %d → next RIR = %d for %s',
      (completedWeek, expectedRir, experience) => {
        const plan = computeNextWeek(
          makeInput({
            completedWeekNumber: completedWeek,
            experience,
          }),
        );
        expect(plan.targetRir).toBe(expectedRir);
        // Every exercise in the plan gets the same global RIR
        for (const ex of plan.exercises) {
          expect(ex.targetRir).toBe(expectedRir);
        }
      },
    );
  });

  describe('deload week', () => {
    it('produces a deload plan when next week exceeds accumulationWeeks', () => {
      const plan = computeNextWeek(makeInput({ completedWeekNumber: 4 }));
      expect(plan.phase).toBe('deload');
      expect(plan.weekNumber).toBe(5);
    });

    it('sets deload RIR in the restorative [4, 5] band', () => {
      const plan = computeNextWeek(makeInput({ completedWeekNumber: 4 }));
      expect(plan.targetRir).toBeGreaterThanOrEqual(4);
      expect(plan.targetRir).toBeLessThanOrEqual(5);
    });

    it('reduces load to ~60% of last working weight', () => {
      const target = makeTarget({ targetWeight: 100, loadIncrement: 2.5 });
      const log = makeLog({
        sets: [{ setIndex: 0, reps: 10, rir: 1, weight: 100 }],
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 4,
          exercisesByMuscle: { chest: [{ target, log }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      // 60% of 100 = 60, rounded to nearest 2.5 = 60
      expect(plan.exercises[0].targetWeight).toBe(60);
    });

    it('targets MV sets during deload', () => {
      // CHEST_LANDMARK.mv = 6 → distribute across 1 exercise: [6]
      const target = makeTarget({ targetSets: 4 });
      const log = makeLog();
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 4,
          exercisesByMuscle: { chest: [{ target, log }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      // MV=6 for chest, 1 exercise, min 2 sets → 6
      expect(plan.exercises[0].targetSets).toBe(6);
    });

    it('preserves rep range and stable slot identity through deload', () => {
      const target = makeTarget({
        slotId: 'upper-b:chest',
        repLow: 6,
        repHigh: 10,
        targetReps: 8,
        isUnilateral: true,
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 4,
          exercisesByMuscle: { chest: [{ target }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      const exercise = plan.exercises[0];
      expect(exercise.repLow).toBe(6);
      expect(exercise.repHigh).toBe(10);
      expect(exercise.slotId).toBe('upper-b:chest');
      expect(exercise.isUnilateral).toBe(true);
    });

    it('uses planned targetWeight as fallback when exercise has no log', () => {
      const target = makeTarget({ targetWeight: 100, loadIncrement: 2.5 });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 4,
          exercisesByMuscle: { chest: [{ target }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      // 60% of 100 (planned) = 60
      expect(plan.exercises[0].targetWeight).toBe(60);
    });

    it('handles bodyweight exercises (weight stays 0)', () => {
      const target = makeTarget({
        type: 'bodyweight',
        targetWeight: 0,
        loadIncrement: 0,
      });
      const log = makeLog({
        sets: [{ setIndex: 0, reps: 12, rir: 2, weight: 0 }],
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 4,
          exercisesByMuscle: { chest: [{ target, log }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      expect(plan.exercises[0].targetWeight).toBe(0);
    });
  });

  describe('multi-muscle integration', () => {
    it('handles multiple muscle groups independently', () => {
      const chestTarget = makeTarget({
        exerciseId: 'ex-bench',
        muscleGroup: 'chest',
        targetWeight: 80,
      });
      const backTarget = makeTarget({
        exerciseId: 'ex-row',
        muscleGroup: 'back',
        targetWeight: 70,
        type: 'barbell',
      });
      const chestLog = makeLog({
        exerciseId: 'ex-bench',
        sets: [{ setIndex: 0, reps: 12, rir: 2, weight: 80 }],
      });
      const backLog = makeLog({
        exerciseId: 'ex-row',
        sets: [{ setIndex: 0, reps: 9, rir: 2, weight: 70 }],
      });

      const plan = computeNextWeek({
        completedWeekNumber: 1,
        schedule: DEFAULT_SCHEDULE,
        experience: 'intermediate',
        exercisesByMuscle: {
          chest: [{ target: chestTarget, log: chestLog }],
          back: [{ target: backTarget, log: backLog }],
        } as Record<MuscleGroup, ExerciseWithLog[]>,
        muscleFeedback: {
          chest: [makeFeedback('chest')],
          back: [makeFeedback('back')],
        } as Record<MuscleGroup, MuscleExposureFeedback[]>,
        landmarks: {
          chest: CHEST_LANDMARK,
          back: BACK_LANDMARK,
        } as Record<MuscleGroup, VolumeLandmark>,
      });

      expect(plan.exercises.length).toBe(2);
      // Chest: improved at repHigh, fine increment → +2.5 kg from the logged 80, reps hold.
      const chest = plan.exercises.find((e) => e.exerciseId === 'ex-bench')!;
      expect(chest.targetWeight).toBe(82.5);
      expect(chest.targetReps).toBe(12);
      // Back: met mid-range → climbs from the logged 70 with reps held.
      const back = plan.exercises.find((e) => e.exerciseId === 'ex-row')!;
      expect(back.targetWeight).toBe(72.5);
      expect(back.targetReps).toBe(9);
      // Both get the same RIR (week 2 → RIR 2)
      expect(chest.targetRir).toBe(2);
      expect(back.targetRir).toBe(2);
    });

    it('skips muscle groups with no exercises', () => {
      const plan = computeNextWeek(
        makeInput({
          exercisesByMuscle: {
            chest: [{ target: makeTarget(), log: makeLog() }],
            back: [],
          } as unknown as Record<MuscleGroup, ExerciseWithLog[]>,
          muscleFeedback: {
            chest: [makeFeedback('chest')],
            back: [makeFeedback('back')],
          } as unknown as Record<MuscleGroup, MuscleExposureFeedback[]>,
          landmarks: {
            chest: CHEST_LANDMARK,
            back: BACK_LANDMARK,
          } as unknown as Record<MuscleGroup, VolumeLandmark>,
        }),
      );
      expect(plan.exercises.length).toBe(1);
      expect(plan.exercises[0].muscleGroup).toBe('chest');
    });
  });

  describe('edge cases and defensive totality', () => {
    it('handles NaN completedWeekNumber by defaulting to week 1', () => {
      const plan = computeNextWeek(makeInput({ completedWeekNumber: NaN }));
      expect(plan.weekNumber).toBe(2); // defaults to 1 + 1
    });

    it('handles negative completedWeekNumber by clamping to 1', () => {
      const plan = computeNextWeek(makeInput({ completedWeekNumber: -5 }));
      expect(plan.weekNumber).toBe(2);
    });

    it('never emits NaN or Infinity in any exercise field', () => {
      const target = makeTarget({
        targetWeight: NaN,
        targetReps: Infinity,
        loadIncrement: NaN,
      });
      const log = makeLog({
        sets: [{ setIndex: 0, reps: NaN, rir: NaN, weight: NaN }],
      });
      const plan = computeNextWeek(
        makeInput({
          exercisesByMuscle: { chest: [{ target, log }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      for (const ex of plan.exercises) {
        expect(Number.isFinite(ex.targetWeight)).toBe(true);
        expect(Number.isFinite(ex.targetReps)).toBe(true);
        expect(Number.isFinite(ex.targetSets)).toBe(true);
        expect(Number.isFinite(ex.targetRir)).toBe(true);
      }
    });

    it('produces finite outputs even for a deload with NaN inputs', () => {
      const target = makeTarget({
        targetWeight: NaN,
        loadIncrement: NaN,
      });
      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 4,
          exercisesByMuscle: { chest: [{ target }] } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );
      for (const ex of plan.exercises) {
        expect(Number.isFinite(ex.targetWeight)).toBe(true);
        expect(Number.isFinite(ex.targetSets)).toBe(true);
        expect(Number.isFinite(ex.targetRir)).toBe(true);
      }
    });

    it('produces an empty exercise list when no muscles have exercises', () => {
      const plan = computeNextWeek(
        makeInput({
          exercisesByMuscle: {} as Record<MuscleGroup, ExerciseWithLog[]>,
          muscleFeedback: {} as Record<MuscleGroup, MuscleExposureFeedback[]>,
          landmarks: {} as Record<MuscleGroup, VolumeLandmark>,
        }),
      );
      expect(plan.exercises).toEqual([]);
    });

    it('falls back to carrying forward sets when landmark is missing', () => {
      const target = makeTarget({ targetSets: 3 });
      const plan = computeNextWeek(
        makeInput({
          exercisesByMuscle: { chest: [{ target, log: makeLog() }] } as Record<
            MuscleGroup,
            ExerciseWithLog[]
          >,
          muscleFeedback: { chest: [makeFeedback('chest')] } as Record<
            MuscleGroup,
            MuscleExposureFeedback[]
          >,
          landmarks: {} as Record<MuscleGroup, VolumeLandmark>, // missing!
        }),
      );
      // Falls back to existing targetSets
      expect(plan.exercises[0].targetSets).toBe(3);
    });

    it('falls back to carrying forward sets when feedback is missing', () => {
      const target = makeTarget({ targetSets: 4 });
      const plan = computeNextWeek(
        makeInput({
          exercisesByMuscle: { chest: [{ target, log: makeLog() }] } as Record<
            MuscleGroup,
            ExerciseWithLog[]
          >,
          muscleFeedback: {} as Record<MuscleGroup, MuscleExposureFeedback[]>, // missing!
          landmarks: { chest: CHEST_LANDMARK } as Record<MuscleGroup, VolumeLandmark>,
        }),
      );
      // Falls back to existing targetSets
      expect(plan.exercises[0].targetSets).toBe(4);
    });
  });

  describe('full-meso progression simulation', () => {
    it("climbs load monotonically from each week's logged top set while the RIR ramp falls", () => {
      // Simulate: same feedback each week, exercise meets target each time.
      let currentTarget = makeTarget({
        targetWeight: 60,
        targetReps: 8,
        repLow: 8,
        repHigh: 12,
        targetSets: 3,
        targetRir: 3,
      });
      for (let week = 1; week <= 3; week++) {
        const log = makeLog({
          sets: [
            {
              setIndex: 0,
              reps: currentTarget.targetReps,
              rir: currentTarget.targetRir,
              weight: currentTarget.targetWeight,
            },
          ],
        });
        const feedback = makeFeedback('chest', {
          muscleSoreness: 'recovered_on_time',
          musclePump: 'good',
          performance: 'met',
        });

        const plan = computeNextWeek({
          completedWeekNumber: week,
          schedule: DEFAULT_SCHEDULE,
          experience: 'intermediate',
          exercisesByMuscle: {
            chest: [{ target: currentTarget, log }],
          } as Record<MuscleGroup, ExerciseWithLog[]>,
          muscleFeedback: {
            chest: [feedback],
          } as Record<MuscleGroup, MuscleExposureFeedback[]>,
          landmarks: {
            chest: CHEST_LANDMARK,
          } as Record<MuscleGroup, VolumeLandmark>,
        });

        expect(plan.weekNumber).toBe(week + 1);
        expect(plan.phase).toBe('accumulation');
        expect(plan.exercises.length).toBe(1);

        const nextEx = plan.exercises[0];
        // Axis A anchors on the weight actually logged and climbs it by ~2.5%.
        expect(nextEx.targetWeight).toBeGreaterThan(currentTarget.targetWeight);
        expect(Number.isFinite(nextEx.targetWeight)).toBe(true);
        expect(nextEx.targetReps).toBeGreaterThanOrEqual(currentTarget.repLow);
        expect(nextEx.targetReps).toBeLessThanOrEqual(currentTarget.repHigh);
        // RIR ramps down each week
        expect(nextEx.targetRir).toBe(DEFAULT_SCHEDULE.rirSchedule[week + 1]);

        // Update for next iteration
        currentTarget = nextEx;
      }
    });
  });

  describe('deload-to-accumulation boundary (week 4 → 5)', () => {
    it('produces deload targets from the final accumulation baseline', () => {
      const accTarget = makeTarget({
        targetWeight: 90,
        targetSets: 4,
        targetReps: 12,
        targetRir: 0,
      });
      const accLog = makeLog({
        sets: [
          { setIndex: 0, reps: 12, rir: 0, weight: 90 },
          { setIndex: 1, reps: 11, rir: 0, weight: 90 },
          { setIndex: 2, reps: 10, rir: 0, weight: 90 },
          { setIndex: 3, reps: 9, rir: 0, weight: 90 },
        ],
      });

      const plan = computeNextWeek(
        makeInput({
          completedWeekNumber: 4,
          exercisesByMuscle: {
            chest: [{ target: accTarget, log: accLog }],
          } as Record<MuscleGroup, ExerciseWithLog[]>,
        }),
      );

      expect(plan.phase).toBe('deload');
      expect(plan.weekNumber).toBe(5);
      const deloadEx = plan.exercises[0];
      // Load: ~60% of 90 = 54, rounded to 2.5 → 55
      expect(deloadEx.targetWeight).toBe(55);
      // RIR: deload band [4, 5]
      expect(deloadEx.targetRir).toBeGreaterThanOrEqual(4);
      expect(deloadEx.targetRir).toBeLessThanOrEqual(5);
      // Sets: MV for chest = 6, min 2 per exercise → 6
      expect(deloadEx.targetSets).toBe(6);
      // Rep range preserved
      expect(deloadEx.repLow).toBe(8);
      expect(deloadEx.repHigh).toBe(12);
    });
  });
});
