import { foldSequentialMuscleExposures, sumEffectiveWeeklySets } from './index';
import type { MuscleExposureFeedback, VolumeLandmark } from './index';

const CHEST_LANDMARK: VolumeLandmark = {
  muscleGroup: 'chest',
  mv: 4,
  mev: 6,
  mav: 12,
  mrv: 16,
};

function makeExposure(overrides: Partial<MuscleExposureFeedback> = {}): MuscleExposureFeedback {
  return {
    exposureIndex: 0,
    muscleGroup: 'chest',
    jointSoreness: 'none',
    musclePump: 'good',
    muscleSoreness: 'recovered_on_time',
    performance: 'met',
    ...overrides,
  };
}

describe('sumEffectiveWeeklySets', () => {
  it.each([
    {
      label: 'counts bilateral sets once',
      exercises: [{ loggedSets: 3, isUnilateral: false }],
      expected: 3,
    },
    {
      label: 'counts unilateral sets once per side',
      exercises: [{ loggedSets: 3, isUnilateral: true }],
      expected: 6,
    },
    {
      label: 'sums mixed unilateral and bilateral work',
      exercises: [
        { loggedSets: 3, isUnilateral: true },
        { loggedSets: 4, isUnilateral: false },
      ],
      expected: 10,
    },
    {
      label: 'sanitises malformed counts',
      exercises: [
        { loggedSets: Number.NaN, isUnilateral: false },
        { loggedSets: -3, isUnilateral: true },
        { loggedSets: 2.9, isUnilateral: false },
      ],
      expected: 2,
    },
  ])('$label', ({ exercises, expected }) => {
    expect(sumEffectiveWeeklySets(exercises)).toBe(expected);
  });
});

describe('foldSequentialMuscleExposures', () => {
  it('starts from separately summed weekly sets and applies feedback chronologically', () => {
    const result = foldSequentialMuscleExposures(
      10,
      [
        makeExposure({ exposureIndex: 0, muscleSoreness: 'recovered_early' }),
        makeExposure({ exposureIndex: 1, muscleSoreness: 'still_sore' }),
      ],
      CHEST_LANDMARK,
    );

    expect(result).toEqual({
      actualWeeklySets: 10,
      nextSets: 11,
      steps: [
        { exposureIndex: 0, setsToAdd: 2, nextSets: 12 },
        { exposureIndex: 1, setsToAdd: -1, nextSets: 11 },
      ],
    });
  });

  it('sorts explicit exposure indexes before applying the matrix', () => {
    const result = foldSequentialMuscleExposures(
      10,
      [
        makeExposure({ exposureIndex: 1, muscleSoreness: 'still_sore' }),
        makeExposure({ exposureIndex: 0, muscleSoreness: 'recovered_early' }),
      ],
      CHEST_LANDMARK,
    );

    expect(result.steps).toEqual([
      { exposureIndex: 0, setsToAdd: 2, nextSets: 12 },
      { exposureIndex: 1, setsToAdd: -1, nextSets: 11 },
    ]);
  });

  it('clamps after every exposure through the existing Axis-B matrix', () => {
    const result = foldSequentialMuscleExposures(
      15,
      [
        makeExposure({ exposureIndex: 0, muscleSoreness: 'recovered_early' }),
        makeExposure({ exposureIndex: 1, muscleSoreness: 'recovered_early' }),
      ],
      CHEST_LANDMARK,
    );

    expect(result).toEqual({
      actualWeeklySets: 15,
      nextSets: 16,
      steps: [
        { exposureIndex: 0, setsToAdd: 2, nextSets: 16 },
        { exposureIndex: 1, setsToAdd: 2, nextSets: 16 },
      ],
    });
  });

  it("threads each exposure's workload rating into the Axis-B matrix", () => {
    const result = foldSequentialMuscleExposures(
      10,
      [
        makeExposure({ exposureIndex: 0, muscleSoreness: 'recovered_early', workloadRating: 5 }),
        makeExposure({ exposureIndex: 1, muscleSoreness: 'recovered_early', workloadRating: 2 }),
      ],
      CHEST_LANDMARK,
    );

    // Exposure 0 reported "too much", so its +2 is capped to 0; exposure 1 still adds.
    expect(result).toEqual({
      actualWeeklySets: 10,
      nextSets: 12,
      steps: [
        { exposureIndex: 0, setsToAdd: 0, nextSets: 10 },
        { exposureIndex: 1, setsToAdd: 2, nextSets: 12 },
      ],
    });
  });

  it('lets a workload-capped exposure still take a recovery-driven reduction', () => {
    const result = foldSequentialMuscleExposures(
      10,
      [makeExposure({ exposureIndex: 0, muscleSoreness: 'still_sore', workloadRating: 5 })],
      CHEST_LANDMARK,
    );

    expect(result.steps).toEqual([{ exposureIndex: 0, setsToAdd: -1, nextSets: 9 }]);
  });

  it('ignores a workload rating below the excessive threshold', () => {
    const result = foldSequentialMuscleExposures(
      10,
      [makeExposure({ exposureIndex: 0, muscleSoreness: 'recovered_early', workloadRating: 4 })],
      CHEST_LANDMARK,
    );

    expect(result.steps).toEqual([{ exposureIndex: 0, setsToAdd: 2, nextSets: 12 }]);
  });

  it('returns a finite baseline unchanged when there are no exposures', () => {
    expect(foldSequentialMuscleExposures(Number.NaN, [], CHEST_LANDMARK)).toEqual({
      actualWeeklySets: 0,
      nextSets: 0,
      steps: [],
    });
  });
});
