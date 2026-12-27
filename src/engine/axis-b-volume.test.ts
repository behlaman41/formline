import {
  computeNextMuscleSets,
  computeSetsToAdd,
  distributeSetsRoundRobin,
  EXCESSIVE_WORKLOAD_RATING,
} from './index';
import type {
  JointSoreness,
  MuscleFeedback,
  MusclePump,
  MuscleSoreness,
  PerformanceSignal,
  VolumeLandmark,
} from './types';

const baseFeedback: MuscleFeedback = {
  muscleGroup: 'chest',
  currentSets: 12,
  jointSoreness: 'none',
  musclePump: 'good',
  muscleSoreness: 'recovered_on_time',
  performance: 'met',
};

function makeFeedback(overrides: Partial<MuscleFeedback> = {}): MuscleFeedback {
  return { ...baseFeedback, ...overrides };
}

const baseLandmark: VolumeLandmark = {
  muscleGroup: 'chest',
  mv: 6,
  mev: 10,
  mav: 16,
  mrv: 20,
};

function makeLandmark(overrides: Partial<VolumeLandmark> = {}): VolumeLandmark {
  return { ...baseLandmark, ...overrides };
}

// Independent transcription of the recovery-first matrix plus the excessive-workload cap
// (spec §2 + the RP deep dive), used only to lock every combination against accidental reordering.
function referenceSetsToAdd(f: MuscleFeedback): number {
  const delta = referenceMatrixSetsToAdd(f);
  if (
    f.workloadRating !== undefined &&
    Number.isFinite(f.workloadRating) &&
    f.workloadRating >= 5
  ) {
    return Math.min(delta, 0);
  }
  return delta;
}

function referenceMatrixSetsToAdd(f: MuscleFeedback): number {
  if (f.jointSoreness === 'high' && f.muscleSoreness === 'still_sore') return -2;
  if (f.jointSoreness === 'high' || f.muscleSoreness === 'still_sore') return -1;
  if (f.performance === 'regressed') return -1;
  if (
    f.muscleSoreness === 'recovered_early' &&
    (f.musclePump === 'poor' || f.musclePump === 'good')
  ) {
    return 2;
  }
  if (
    (f.muscleSoreness === 'recovered_early' && f.musclePump === 'insane') ||
    (f.muscleSoreness === 'recovered_on_time' &&
      (f.musclePump === 'good' || f.musclePump === 'insane'))
  ) {
    return 1;
  }
  return 0;
}

const ALL_JOINT_SORENESS: readonly JointSoreness[] = ['none', 'low', 'high'];
const ALL_MUSCLE_PUMP: readonly MusclePump[] = ['poor', 'good', 'insane'];
const ALL_MUSCLE_SORENESS: readonly MuscleSoreness[] = [
  'recovered_early',
  'recovered_on_time',
  'still_sore',
];
const ALL_PERFORMANCE: readonly PerformanceSignal[] = ['improved', 'met', 'regressed'];
// undefined (not asked) · below the threshold · at and above the "too much" threshold.
const ALL_WORKLOAD_RATINGS: readonly (number | undefined)[] = [undefined, 1, 2, 4, 5, 6];

describe('computeSetsToAdd', () => {
  it.each([
    {
      label: 'adds two sets when recovered early with a good pump and met performance',
      feedback: makeFeedback({ muscleSoreness: 'recovered_early', musclePump: 'good' }),
      expected: 2,
    },
    {
      label: 'adds two sets when recovered early with a poor pump and improved performance',
      feedback: makeFeedback({
        muscleSoreness: 'recovered_early',
        musclePump: 'poor',
        performance: 'improved',
      }),
      expected: 2,
    },
    {
      label: 'adds one set when recovered early with an insane pump',
      feedback: makeFeedback({ muscleSoreness: 'recovered_early', musclePump: 'insane' }),
      expected: 1,
    },
    {
      label: 'adds one set when recovered on time with a good pump and met performance',
      feedback: makeFeedback({ muscleSoreness: 'recovered_on_time', musclePump: 'good' }),
      expected: 1,
    },
    {
      label: 'adds one set when recovered on time with an insane pump and met performance',
      feedback: makeFeedback({ muscleSoreness: 'recovered_on_time', musclePump: 'insane' }),
      expected: 1,
    },
    {
      label: 'adds one set when recovered on time with a good pump and improved performance',
      feedback: makeFeedback({
        muscleSoreness: 'recovered_on_time',
        musclePump: 'good',
        performance: 'improved',
      }),
      expected: 1,
    },
    {
      label: 'adds one set when recovered on time with an insane pump and improved performance',
      feedback: makeFeedback({
        muscleSoreness: 'recovered_on_time',
        musclePump: 'insane',
        performance: 'improved',
      }),
      expected: 1,
    },
    {
      label: 'backs off one set when recovered on time but performance regressed',
      feedback: makeFeedback({ muscleSoreness: 'recovered_on_time', performance: 'regressed' }),
      expected: -1,
    },
    {
      label:
        'backs off one set when recovered early but performance regressed (regression beats +2)',
      feedback: makeFeedback({
        muscleSoreness: 'recovered_early',
        musclePump: 'good',
        performance: 'regressed',
      }),
      expected: -1,
    },
    {
      label: 'backs off one set when still sore regardless of an otherwise strong pump',
      feedback: makeFeedback({
        muscleSoreness: 'still_sore',
        musclePump: 'insane',
        performance: 'improved',
      }),
      expected: -1,
    },
    {
      label: 'backs off one set when joint soreness is high even if recovered early',
      feedback: makeFeedback({
        jointSoreness: 'high',
        muscleSoreness: 'recovered_early',
        musclePump: 'good',
      }),
      expected: -1,
    },
    {
      label: 'backs off two sets when still sore and joint soreness is high',
      feedback: makeFeedback({
        jointSoreness: 'high',
        muscleSoreness: 'still_sore',
      }),
      expected: -2,
    },
  ])('$label', ({ feedback, expected }) => {
    expect(computeSetsToAdd(feedback)).toBe(expected);
  });

  // Precedence locks: soreness/joint strictly beat performance, `improved` ≥ `met` for the add
  // tiers, and the remaining documented matrix gap holds at 0.
  it.each([
    {
      label: 'backs off one set when still sore AND performance regressed — soreness wins',
      feedback: makeFeedback({ muscleSoreness: 'still_sore', performance: 'regressed' }),
      expected: -1,
    },
    {
      label: 'backs off one set when joint soreness is high AND performance regressed — joint wins',
      feedback: makeFeedback({ jointSoreness: 'high', performance: 'regressed' }),
      expected: -1,
    },
    {
      label: 'holds the documented gap: recovered on time with a poor pump',
      feedback: makeFeedback({ muscleSoreness: 'recovered_on_time', musclePump: 'poor' }),
      expected: 0,
    },
  ])('$label', ({ feedback, expected }) => {
    expect(computeSetsToAdd(feedback)).toBe(expected);
  });

  it('keeps every feedback combination total, in-domain, and recovery-first', () => {
    const seen = new Set<number>();
    for (const jointSoreness of ALL_JOINT_SORENESS) {
      for (const musclePump of ALL_MUSCLE_PUMP) {
        for (const muscleSoreness of ALL_MUSCLE_SORENESS) {
          for (const performance of ALL_PERFORMANCE) {
            for (const workloadRating of ALL_WORKLOAD_RATINGS) {
              const feedback = makeFeedback({
                jointSoreness,
                musclePump,
                muscleSoreness,
                performance,
                workloadRating,
              });
              const got = computeSetsToAdd(feedback);
              seen.add(got);

              // Totality + domain: only ever {-2, -1, 0, 1, 2}.
              expect([-2, -1, 0, 1, 2]).toContain(got);

              // Recovery-first precedence: under-recovery always removes sets.
              if (jointSoreness === 'high' && muscleSoreness === 'still_sore') {
                expect(got).toBe(-2);
              } else if (jointSoreness === 'high' || muscleSoreness === 'still_sore') {
                expect(got).toBe(-1);
              }

              // Excessive workload can never add sets, and never overrides a reduction.
              if (workloadRating !== undefined && workloadRating >= EXCESSIVE_WORKLOAD_RATING) {
                expect(got).toBeLessThanOrEqual(0);
                expect(got).toBe(
                  Math.min(
                    computeSetsToAdd(
                      makeFeedback({
                        jointSoreness,
                        musclePump,
                        muscleSoreness,
                        performance,
                      }),
                    ),
                    0,
                  ),
                );
              }

              // Full-matrix lock against accidental branch reordering.
              expect(got).toBe(referenceSetsToAdd(feedback));
            }
          }
        }
      }
    }
    // The matrix must actually exercise every outcome across the input space.
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
  });

  describe('the excessive-workload cap (contract E4)', () => {
    it('publishes the shared "too much" threshold', () => {
      expect(EXCESSIVE_WORKLOAD_RATING).toBe(5);
    });

    it.each([
      {
        label: '"too much" cancels a +2 add on a fully recovered muscle',
        feedback: makeFeedback({
          muscleSoreness: 'recovered_early',
          musclePump: 'good',
          workloadRating: 5,
        }),
        expected: 0,
      },
      {
        label: '"too much" cancels a +1 add',
        feedback: makeFeedback({ musclePump: 'good', workloadRating: 5 }),
        expected: 0,
      },
      {
        label: 'a rating above the threshold also caps the add',
        feedback: makeFeedback({
          muscleSoreness: 'recovered_early',
          musclePump: 'good',
          workloadRating: 6,
        }),
        expected: 0,
      },
      {
        label: '"pushed my limits" (4) is legitimate and never caps',
        feedback: makeFeedback({
          muscleSoreness: 'recovered_early',
          musclePump: 'good',
          workloadRating: 4,
        }),
        expected: 2,
      },
      {
        label: '"easy" (1) never caps',
        feedback: makeFeedback({ musclePump: 'good', workloadRating: 1 }),
        expected: 1,
      },
      {
        label: 'recovery-driven reductions still win over the cap',
        feedback: makeFeedback({
          jointSoreness: 'high',
          muscleSoreness: 'still_sore',
          workloadRating: 5,
        }),
        expected: -2,
      },
      {
        label: 'a single recovery reduction survives the cap',
        feedback: makeFeedback({ muscleSoreness: 'still_sore', workloadRating: 5 }),
        expected: -1,
      },
      {
        label: 'a hold stays a hold under the cap',
        feedback: makeFeedback({ musclePump: 'poor', workloadRating: 5 }),
        expected: 0,
      },
      {
        label: 'a NaN workload rating cannot cap anything',
        feedback: makeFeedback({ musclePump: 'good', workloadRating: Number.NaN }),
        expected: 1,
      },
      {
        label: 'an infinite workload rating cannot cap anything',
        feedback: makeFeedback({
          musclePump: 'good',
          workloadRating: Number.POSITIVE_INFINITY,
        }),
        expected: 1,
      },
    ])('$label', ({ feedback, expected }) => {
      expect(computeSetsToAdd(feedback)).toBe(expected);
    });

    it('clamps the capped delta into the landmark band like any other delta', () => {
      const feedback = makeFeedback({
        currentSets: 12,
        muscleSoreness: 'recovered_early',
        musclePump: 'good',
        workloadRating: 5,
      });
      expect(computeNextMuscleSets(feedback, makeLandmark())).toEqual({
        setsToAdd: 0,
        nextSets: 12,
      });
    });
  });
});

describe('computeNextMuscleSets', () => {
  it.each([
    {
      label: 'adds one set within the band on a met, recovered-on-time week',
      feedback: makeFeedback(),
      landmark: makeLandmark(),
      expected: { setsToAdd: 1, nextSets: 13 },
    },
    {
      label: 'adds two sets when recovered early',
      feedback: makeFeedback({ muscleSoreness: 'recovered_early', musclePump: 'good' }),
      landmark: makeLandmark(),
      expected: { setsToAdd: 2, nextSets: 14 },
    },
    {
      label: 'backs off one set when still sore',
      feedback: makeFeedback({ muscleSoreness: 'still_sore' }),
      landmark: makeLandmark(),
      expected: { setsToAdd: -1, nextSets: 11 },
    },
    {
      label: 'backs off two sets when still sore and joint soreness is high',
      feedback: makeFeedback({ jointSoreness: 'high', muscleSoreness: 'still_sore' }),
      landmark: makeLandmark(),
      expected: { setsToAdd: -2, nextSets: 10 },
    },
    {
      label: 'backs off one set when performance regressed',
      feedback: makeFeedback({ performance: 'regressed' }),
      landmark: makeLandmark(),
      expected: { setsToAdd: -1, nextSets: 11 },
    },
    {
      label: 'holds at MRV when already at the ceiling and the signal says add',
      feedback: makeFeedback({ muscleSoreness: 'recovered_early', currentSets: 20 }),
      landmark: makeLandmark(),
      expected: { setsToAdd: 2, nextSets: 20 },
    },
    {
      label: 'clamps to MRV when an add would overshoot the ceiling',
      feedback: makeFeedback({ muscleSoreness: 'recovered_early', currentSets: 19 }),
      landmark: makeLandmark(),
      expected: { setsToAdd: 2, nextSets: 20 },
    },
    {
      label: 'never drops below MEV when backing off at the floor',
      feedback: makeFeedback({ performance: 'regressed', currentSets: 10 }),
      landmark: makeLandmark(),
      expected: { setsToAdd: -1, nextSets: 10 },
    },
    {
      label: 'never drops below MEV when backing off two sets at the floor',
      feedback: makeFeedback({
        jointSoreness: 'high',
        muscleSoreness: 'still_sore',
        currentSets: 10,
      }),
      landmark: makeLandmark(),
      expected: { setsToAdd: -2, nextSets: 10 },
    },
    {
      label: 'rounds a fractional current set count up before adding',
      feedback: makeFeedback({ currentSets: 12.6 }),
      landmark: makeLandmark(),
      expected: { setsToAdd: 1, nextSets: 14 },
    },
    {
      label: 'rounds a fractional current set count down before adding',
      feedback: makeFeedback({ currentSets: 12.4 }),
      landmark: makeLandmark(),
      expected: { setsToAdd: 1, nextSets: 13 },
    },
  ])('$label', ({ feedback, landmark, expected }) => {
    expect(computeNextMuscleSets(feedback, landmark)).toEqual(expected);
  });

  it.each([
    {
      label: 'lifts a negative current set count up to MEV',
      feedback: makeFeedback({ muscleSoreness: 'still_sore', currentSets: -5 }),
      landmark: makeLandmark(),
      expected: { setsToAdd: -1, nextSets: 10 },
    },
    {
      label: 'sanitises a NaN current set count to MEV',
      feedback: makeFeedback({ muscleSoreness: 'still_sore', currentSets: Number.NaN }),
      landmark: makeLandmark(),
      expected: { setsToAdd: -1, nextSets: 10 },
    },
    {
      label: 'sanitises an infinite current set count to MEV',
      feedback: makeFeedback({
        muscleSoreness: 'still_sore',
        currentSets: Number.POSITIVE_INFINITY,
      }),
      landmark: makeLandmark(),
      expected: { setsToAdd: -1, nextSets: 10 },
    },
    {
      label: 'collapses a landmark whose MRV sits below MEV onto MEV',
      feedback: makeFeedback(),
      landmark: makeLandmark({ mev: 10, mrv: 5 }),
      expected: { setsToAdd: 1, nextSets: 10 },
    },
    {
      label: 'sanitises a fully non-finite landmark to a degenerate [0, 0] band',
      feedback: makeFeedback(),
      landmark: makeLandmark({ mev: Number.NaN, mrv: Number.NaN }),
      expected: { setsToAdd: 1, nextSets: 0 },
    },
  ])('$label', ({ feedback, landmark, expected }) => {
    expect(computeNextMuscleSets(feedback, landmark)).toEqual(expected);
  });
});

describe('distributeSetsRoundRobin', () => {
  it.each([
    {
      label: 'splits evenly across exercises at the default cap',
      totalSets: 6,
      exerciseCount: 3,
      cap: undefined,
      expected: [2, 2, 2],
    },
    {
      label: 'gives the spare set to the earlier (priority) exercise on an uneven split',
      totalSets: 7,
      exerciseCount: 3,
      cap: undefined,
      expected: [3, 2, 2],
    },
    {
      label: 'fills earlier exercises first when two spare sets remain',
      totalSets: 8,
      exerciseCount: 3,
      cap: undefined,
      expected: [3, 3, 2],
    },
    {
      label: 'uses the hard ceiling rather than dropping volume past the soft target',
      totalSets: 9,
      exerciseCount: 2,
      cap: undefined,
      expected: [5, 4],
    },
    {
      label: 'honours an explicit hard cap of six',
      totalSets: 9,
      exerciseCount: 2,
      cap: 6,
      expected: [5, 4],
    },
    {
      label: 'caps both exercises at six and drops the remainder',
      totalSets: 15,
      exerciseCount: 2,
      cap: 6,
      expected: [6, 6],
    },
    {
      label: 'clamps a cap above the hard ceiling back down to six',
      totalSets: 20,
      exerciseCount: 2,
      cap: 10,
      expected: [6, 6],
    },
    {
      label: 'leaves trailing exercises empty when sets under-fill the slots',
      totalSets: 2,
      exerciseCount: 3,
      cap: undefined,
      expected: [1, 1, 0],
    },
    {
      label: 'returns an empty array when there are no exercises',
      totalSets: 8,
      exerciseCount: 0,
      cap: undefined,
      expected: [],
    },
    {
      label: 'returns all zeros when there are no sets to place',
      totalSets: 0,
      exerciseCount: 3,
      cap: undefined,
      expected: [0, 0, 0],
    },
    {
      label: 'returns all zeros when the cap is zero',
      totalSets: 6,
      exerciseCount: 3,
      cap: 0,
      expected: [0, 0, 0],
    },
    {
      label: 'uses a fifth set when one slot is the only way to preserve the weekly total',
      totalSets: 5,
      exerciseCount: 1,
      cap: undefined,
      expected: [5],
    },
    {
      label: 'floors a fractional set total before distributing',
      totalSets: 7.9,
      exerciseCount: 3,
      cap: undefined,
      expected: [3, 2, 2],
    },
    {
      label: 'sanitises a NaN set total to zero sets',
      totalSets: Number.NaN,
      exerciseCount: 3,
      cap: undefined,
      expected: [0, 0, 0],
    },
    {
      label: 'sanitises an infinite set total to zero sets',
      totalSets: Number.POSITIVE_INFINITY,
      exerciseCount: 3,
      cap: undefined,
      expected: [0, 0, 0],
    },
    {
      label: 'returns an empty array when the exercise count is NaN',
      totalSets: 6,
      exerciseCount: Number.NaN,
      cap: undefined,
      expected: [],
    },
    {
      label: 'returns an empty array when the exercise count is negative',
      totalSets: 6,
      exerciseCount: -2,
      cap: undefined,
      expected: [],
    },
    {
      label: 'falls back to the hard cap when the optional cap is NaN',
      totalSets: 9,
      exerciseCount: 2,
      cap: Number.NaN,
      expected: [5, 4],
    },
    {
      label: 'treats a negative cap as zero',
      totalSets: 6,
      exerciseCount: 2,
      cap: -3,
      expected: [0, 0],
    },
  ])('$label', ({ totalSets, exerciseCount, cap, expected }) => {
    expect(distributeSetsRoundRobin(totalSets, exerciseCount, cap)).toEqual(expected);
  });
});
