import { applyDeloadOverride, shouldComputeProgressionFromPhase } from './index';
import type {
  DeloadExerciseInput,
  DeloadOverrideInput,
  ExerciseTarget,
  VolumeLandmark,
  WeekPhase,
} from './index';

const baseTarget: ExerciseTarget = {
  slotId: 'upper-a:chest',
  exerciseId: 'bench-press',
  muscleGroup: 'chest',
  type: 'barbell',
  targetSets: 5,
  repLow: 8,
  repHigh: 12,
  targetReps: 11,
  targetWeight: 100,
  targetRir: 0,
  loadIncrement: 2.5,
  isUnilateral: false,
};

function makeExercise(
  overrides: Partial<ExerciseTarget> = {},
  lastWorkingWeight = 100,
): DeloadExerciseInput {
  return {
    lastAccumulationTarget: { ...baseTarget, ...overrides },
    lastWorkingWeight,
  };
}

const baseLandmark: VolumeLandmark = {
  muscleGroup: 'chest',
  mv: 6,
  mev: 10,
  mav: 16,
  mrv: 20,
};

function makeInput(overrides: Partial<DeloadOverrideInput> = {}): DeloadOverrideInput {
  return {
    exercises: [
      makeExercise(),
      makeExercise({ exerciseId: 'incline-dumbbell-press', type: 'dumbbell' }, 50),
    ],
    landmark: baseLandmark,
    targetRir: 5,
    ...overrides,
  };
}

describe('applyDeloadOverride', () => {
  it('applies the canonical MV sets, ~60% load, and restorative RIR override', () => {
    const result = applyDeloadOverride(makeInput());

    expect(result).toEqual([
      { ...baseTarget, targetSets: 3, targetWeight: 60, targetRir: 5 },
      {
        ...baseTarget,
        exerciseId: 'incline-dumbbell-press',
        type: 'dumbbell',
        targetSets: 3,
        targetWeight: 30,
        targetRir: 5,
      },
    ]);
  });

  describe('sets per muscle target MV with a documented 50% fallback', () => {
    it.each([
      {
        label: 'distributes an odd MV round-robin in caller priority order',
        landmark: { ...baseLandmark, mv: 5 },
        exercises: makeInput().exercises,
        expected: [3, 2],
      },
      {
        label: 'raises a low MV to the 2 sets/exercise restorative minimum',
        landmark: { ...baseLandmark, mv: 3 },
        exercises: makeInput().exercises,
        expected: [2, 2],
      },
      {
        label: 'preserves a legitimate zero MV while enforcing the per-exercise minimum',
        landmark: { ...baseLandmark, mv: 0 },
        exercises: makeInput().exercises,
        expected: [2, 2],
      },
      {
        label: 'keeps the exact 2 sets/exercise minimum when MV matches it',
        landmark: { ...baseLandmark, mv: 4 },
        exercises: makeInput().exercises,
        expected: [2, 2],
      },
      {
        label: 'keeps the exact 6 sets/exercise hard ceiling when MV matches it',
        landmark: { ...baseLandmark, mv: 12 },
        exercises: makeInput().exercises,
        expected: [6, 6],
      },
      {
        label: 'caps a just-over-maximum MV at the standard hard ceiling',
        landmark: { ...baseLandmark, mv: 13 },
        exercises: makeInput().exercises,
        expected: [6, 6],
      },
      {
        label: 'caps each retained exercise at the standard 6-set hard ceiling',
        landmark: { ...baseLandmark, mv: 99 },
        exercises: makeInput().exercises,
        expected: [6, 6],
      },
      {
        label: 'falls back to half of final accumulation volume when MV is NaN',
        landmark: { ...baseLandmark, mv: Number.NaN },
        exercises: [makeExercise({ targetSets: 6 }), makeExercise({ targetSets: 4 })],
        expected: [3, 2],
      },
      {
        label: 'falls back to half of final accumulation volume when MV is Infinity',
        landmark: { ...baseLandmark, mv: Number.POSITIVE_INFINITY },
        exercises: [makeExercise({ targetSets: 6 }), makeExercise({ targetSets: 6 })],
        expected: [3, 3],
      },
      {
        label: 'sanitises malformed accumulation set counts before the 50% fallback',
        landmark: { ...baseLandmark, mv: Number.NaN },
        exercises: [
          makeExercise({ targetSets: Number.NaN }),
          makeExercise({ targetSets: -4 }),
          makeExercise({ targetSets: 12.6 }),
        ],
        expected: [3, 2, 2],
      },
    ])('$label', ({ landmark, exercises, expected }) => {
      const result = applyDeloadOverride(makeInput({ landmark, exercises }));
      expect(result.map((exercise) => exercise.targetSets)).toEqual(expected);
    });

    it('returns an empty plan for a muscle with no retained exercises', () => {
      expect(applyDeloadOverride(makeInput({ exercises: [] }))).toEqual([]);
    });
  });

  describe('load is ~60% of the final accumulation working weight', () => {
    it.each([
      {
        label: 'rounds the reduced load onto loadIncrement',
        exercise: makeExercise({ loadIncrement: 2.5 }, 77),
        expected: 45,
      },
      {
        label: 'keeps bodyweight load at zero',
        exercise: makeExercise({ type: 'bodyweight', loadIncrement: 0 }, 120),
        expected: 0,
      },
      {
        label: 'sanitises a negative working weight to zero',
        exercise: makeExercise({}, -10),
        expected: 0,
      },
      {
        label: 'sanitises a NaN working weight to zero',
        exercise: makeExercise({}, Number.NaN),
        expected: 0,
      },
      {
        label: 'sanitises an Infinity working weight to zero',
        exercise: makeExercise({}, Number.POSITIVE_INFINITY),
        expected: 0,
      },
      {
        label: 'keeps the finite reduced load when increment is zero',
        exercise: makeExercise({ loadIncrement: 0 }, 77),
        expected: 46.2,
      },
      {
        label: 'keeps the finite reduced load when increment is invalid',
        exercise: makeExercise({ loadIncrement: Number.NaN }, 77),
        expected: 46.2,
      },
    ])('$label', ({ exercise, expected }) => {
      const [result] = applyDeloadOverride(
        makeInput({ exercises: [exercise], landmark: { ...baseLandmark, mv: 2 } }),
      );
      expect(result.targetWeight).toBeCloseTo(expected);
    });
  });

  describe('RIR remains in the conservative deload band', () => {
    it.each([
      { label: 'preserves Axis-C RIR 4', targetRir: 4, expected: 4 },
      { label: 'preserves Axis-C RIR 5', targetRir: 5, expected: 5 },
      { label: 'raises an accidental low RIR to 4', targetRir: 0, expected: 4 },
      { label: 'caps an accidental high RIR at 5', targetRir: 9, expected: 5 },
      { label: 'defaults NaN RIR to 5', targetRir: Number.NaN, expected: 5 },
      { label: 'rounds a fractional RIR before clamping', targetRir: 4.4, expected: 4 },
      { label: 'rounds a fractional RIR up before clamping', targetRir: 4.6, expected: 5 },
    ])('$label', ({ targetRir, expected }) => {
      const result = applyDeloadOverride(makeInput({ targetRir }));
      expect(result.every((exercise) => exercise.targetRir === expected)).toBe(true);
    });
  });

  it('carries stable exercise fields through unchanged', () => {
    const exercise = makeExercise({
      exerciseId: 'cable-fly',
      muscleGroup: 'chest',
      type: 'cable',
      repLow: 10,
      repHigh: 20,
      targetReps: 17,
      isUnilateral: true,
    });
    const [result] = applyDeloadOverride(
      makeInput({ exercises: [exercise], landmark: { ...baseLandmark, mv: 2 }, targetRir: 4 }),
    );

    expect(result).not.toBe(exercise.lastAccumulationTarget);
    expect(result).toEqual({
      ...exercise.lastAccumulationTarget,
      targetSets: 2,
      targetWeight: 60,
      targetRir: 4,
    });
  });

  it('never emits non-finite or out-of-range deload targets', () => {
    const malformedInput = makeInput({
      exercises: [
        makeExercise(
          { targetSets: Number.POSITIVE_INFINITY, loadIncrement: Number.NEGATIVE_INFINITY },
          Number.NaN,
        ),
        makeExercise({ targetSets: -12, type: 'bodyweight' }, Number.POSITIVE_INFINITY),
      ],
      landmark: { ...baseLandmark, mv: Number.NEGATIVE_INFINITY },
      targetRir: Number.POSITIVE_INFINITY,
    });

    for (const target of applyDeloadOverride(malformedInput)) {
      expect(Number.isFinite(target.targetSets)).toBe(true);
      expect(Number.isInteger(target.targetSets)).toBe(true);
      expect(target.targetSets).toBeGreaterThanOrEqual(2);
      expect(target.targetSets).toBeLessThanOrEqual(6);
      expect(Number.isFinite(target.targetWeight)).toBe(true);
      expect(target.targetWeight).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(target.targetRir)).toBe(true);
      expect(Number.isInteger(target.targetRir)).toBe(true);
      expect(target.targetRir).toBeGreaterThanOrEqual(4);
      expect(target.targetRir).toBeLessThanOrEqual(5);
    }
  });
});

describe('shouldComputeProgressionFromPhase', () => {
  it.each<{ phase: WeekPhase; expected: boolean }>([
    { phase: 'accumulation', expected: true },
    { phase: 'deload', expected: false },
  ])('returns $expected for $phase', ({ phase, expected }) => {
    expect(shouldComputeProgressionFromPhase(phase)).toBe(expected);
  });
});
