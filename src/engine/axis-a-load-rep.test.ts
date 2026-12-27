import {
  ANCHOR_CLAMP_RATIO,
  ANCHOR_TOLERANCE_RATIO,
  computeNextLoadAndReps,
  MAX_LOAD_JUMP_RATIO,
  resolveLoggedTopSetWeight,
  WEEKLY_LOAD_STEP_RATIO,
  type LoadRepProgression,
} from './index';
import type { ExerciseLog, ExerciseTarget, SetLog } from './types';

const baseTarget: ExerciseTarget = {
  slotId: 'upper-a:chest',
  exerciseId: 'bench-press',
  muscleGroup: 'chest',
  type: 'barbell',
  targetSets: 3,
  repLow: 8,
  repHigh: 12,
  targetReps: 10,
  targetWeight: 100,
  targetRir: 2,
  loadIncrement: 2.5,
  isUnilateral: false,
};

const baseTopSet: SetLog = {
  setIndex: 0,
  reps: 10,
  rir: 2,
  weight: 100,
};

function makeTarget(overrides: Partial<ExerciseTarget> = {}): ExerciseTarget {
  return { ...baseTarget, ...overrides };
}

function makeLog(
  topSetOverrides?: Partial<SetLog>,
  remainingSets: readonly SetLog[] = [],
): ExerciseLog {
  return {
    exerciseId: 'bench-press',
    jointSoreness: 'none',
    musclePump: 'good',
    muscleSoreness: 'recovered_on_time',
    sets:
      topSetOverrides === undefined
        ? []
        : [{ ...baseTopSet, ...topSetOverrides }, ...remainingSets],
  };
}

interface AxisACase {
  readonly label: string;
  readonly target: ExerciseTarget;
  readonly log: ExerciseLog;
  readonly expected: LoadRepProgression;
}

describe('exported Axis-A constants', () => {
  it('locks the RP weekly-climb policy numbers', () => {
    expect(WEEKLY_LOAD_STEP_RATIO).toBe(0.025);
    expect(MAX_LOAD_JUMP_RATIO).toBe(0.1);
    expect(ANCHOR_TOLERANCE_RATIO).toBe(0.05);
    expect(ANCHOR_CLAMP_RATIO).toBe(2);
  });
});

describe('resolveLoggedTopSetWeight', () => {
  it.each([
    { label: 'uses the first logged set weight', log: makeLog({ weight: 82.5 }), expected: 82.5 },
    { label: 'accepts a logged zero weight', log: makeLog({ weight: 0 }), expected: 0 },
    { label: 'falls back when there are no sets', log: makeLog(), expected: 55 },
    {
      label: 'falls back on a NaN logged weight',
      log: makeLog({ weight: Number.NaN }),
      expected: 55,
    },
    {
      label: 'falls back on an infinite logged weight',
      log: makeLog({ weight: Number.POSITIVE_INFINITY }),
      expected: 55,
    },
    {
      label: 'falls back on a negative logged weight',
      log: makeLog({ weight: -20 }),
      expected: 55,
    },
  ])('$label', ({ log, expected }) => {
    expect(resolveLoggedTopSetWeight(log, 55)).toBe(expected);
  });

  it('sanitises an unusable fallback to zero', () => {
    expect(resolveLoggedTopSetWeight(undefined, Number.NaN)).toBe(0);
    expect(resolveLoggedTopSetWeight(undefined, -10)).toBe(0);
  });
});

describe('computeNextLoadAndReps — re-anchoring on the logged top set', () => {
  it.each<AxisACase>([
    {
      label: 'anchors on a heavier logged weight than planned (planned 50, logged 80 → 82.5)',
      target: makeTarget({ targetWeight: 50 }),
      log: makeLog({ reps: 10, rir: 2, weight: 80 }),
      expected: {
        targetWeight: 82.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 80,
        anchorAdjusted: true,
      },
    },
    {
      label: 'clamps a fat-fingered log to 2x the planned target (planned 50, logged 800 → 100)',
      target: makeTarget({ targetWeight: 50 }),
      log: makeLog({ reps: 10, rir: 2, weight: 800 }),
      expected: {
        targetWeight: 102.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: true,
      },
    },
    {
      label:
        'clamps an absurdly light log to half the planned target (planned 100, logged 10 → 50)',
      target: makeTarget({ targetWeight: 100 }),
      log: makeLog({ reps: 10, rir: 2, weight: 10 }),
      expected: {
        targetWeight: 52.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 50,
        anchorAdjusted: true,
      },
    },
    {
      label: 'week 1 with a blank target trusts the discovered weight verbatim (0 → logged 60)',
      target: makeTarget({ targetWeight: 0 }),
      log: makeLog({ reps: 10, rir: 2, weight: 60 }),
      expected: {
        targetWeight: 62.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 60,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a blank target trusts even a very heavy discovered weight (no clamp reference)',
      target: makeTarget({ targetWeight: 0 }),
      log: makeLog({ reps: 10, rir: 2, weight: 200 }),
      expected: {
        targetWeight: 205,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 200,
        anchorAdjusted: false,
      },
    },
    {
      label: 'drift exactly at the 5% tolerance is not reported as an adjustment',
      target: makeTarget({ targetWeight: 100 }),
      log: makeLog({ reps: 10, rir: 2, weight: 105 }),
      expected: {
        targetWeight: 107.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 105,
        anchorAdjusted: false,
      },
    },
    {
      label: 'drift beyond the 5% tolerance is reported as an adjustment',
      target: makeTarget({ targetWeight: 100 }),
      log: makeLog({ reps: 10, rir: 2, weight: 106 }),
      expected: {
        targetWeight: 107.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 106,
        anchorAdjusted: true,
      },
    },
    {
      label: 'an unusable logged weight falls back to the planned target as the anchor',
      target: makeTarget({ targetWeight: 100 }),
      log: makeLog({ reps: 10, rir: 2, weight: Number.NaN }),
      expected: {
        targetWeight: 102.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a negative logged weight falls back to the planned target as the anchor',
      target: makeTarget({ targetWeight: 100 }),
      log: makeLog({ reps: 10, rir: 2, weight: -80 }),
      expected: {
        targetWeight: 102.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'bodyweight movements always anchor at zero, whatever the log claims',
      target: makeTarget({ type: 'bodyweight', targetWeight: 15, loadIncrement: 0 }),
      log: makeLog({ reps: 10, rir: 2, weight: 40 }),
      expected: {
        targetWeight: 0,
        targetReps: 11,
        performance: 'met',
        reasonCode: 'rep_step',
        anchorWeight: 0,
        anchorAdjusted: false,
      },
    },
  ])('$label', ({ target, log, expected }) => {
    expect(computeNextLoadAndReps(target, log)).toEqual(expected);
  });
});

describe('computeNextLoadAndReps — the weekly load climb and double progression', () => {
  it.each<AxisACase>([
    {
      label: 'fine barbell increment steps ~2.5% and holds reps stable (100 + 2.5 → 102.5 @ 11)',
      target: makeTarget({ targetWeight: 100, loadIncrement: 2.5 }),
      log: makeLog({ reps: 11, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 102.5,
        targetReps: 11,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a load step at repHigh keeps reps at repHigh when the jump is affordable',
      target: makeTarget({ targetWeight: 100, loadIncrement: 2.5 }),
      log: makeLog({ reps: 12, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 102.5,
        targetReps: 12,
        performance: 'improved',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a rounded step that lands on the anchor is forced up by one whole increment',
      target: makeTarget({ targetWeight: 50, loadIncrement: 5 }),
      log: makeLog({ reps: 10, rir: 2, weight: 50 }),
      expected: {
        targetWeight: 55,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 50,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a jump of exactly 10% of the anchor is still taken as a load step',
      target: makeTarget({ targetWeight: 25, loadIncrement: 2.5 }),
      log: makeLog({ reps: 10, rir: 2, weight: 25 }),
      expected: {
        targetWeight: 27.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 25,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a coarse dumbbell increment (2 kg on 12 kg) adds a rep instead of load',
      target: makeTarget({ type: 'dumbbell', targetWeight: 12, loadIncrement: 2 }),
      log: makeLog({ reps: 10, rir: 2, weight: 12 }),
      expected: {
        targetWeight: 12,
        targetReps: 11,
        performance: 'met',
        reasonCode: 'rep_step',
        anchorWeight: 12,
        anchorAdjusted: false,
      },
    },
    {
      label: 'the coarse-increment escape hatch takes the jump once reps reach repHigh',
      target: makeTarget({ type: 'dumbbell', targetWeight: 12, loadIncrement: 2 }),
      log: makeLog({ reps: 12, rir: 2, weight: 12 }),
      expected: {
        targetWeight: 14,
        targetReps: 8,
        performance: 'improved',
        reasonCode: 'load_step',
        anchorWeight: 12,
        anchorAdjusted: false,
      },
    },
    {
      label: 'the escape hatch fires on a re-anchored coarse movement too (logged 14, planned 12)',
      target: makeTarget({ type: 'dumbbell', targetWeight: 12, loadIncrement: 2 }),
      log: makeLog({ reps: 12, rir: 2, weight: 14 }),
      expected: {
        targetWeight: 16,
        targetReps: 8,
        performance: 'improved',
        reasonCode: 'load_step',
        anchorWeight: 14,
        anchorAdjusted: true,
      },
    },
    {
      label: 'reps beyond repHigh at a high RIR still take the affordable load step',
      target: makeTarget({ targetWeight: 100, loadIncrement: 2.5 }),
      log: makeLog({ reps: 15, rir: 4, weight: 100 }),
      expected: {
        targetWeight: 102.5,
        targetReps: 12,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a top set exactly at repLow still climbs from the anchor',
      target: makeTarget({ targetWeight: 100, loadIncrement: 2.5 }),
      log: makeLog({ reps: 8, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 102.5,
        targetReps: 8,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
  ])('$label', ({ target, log, expected }) => {
    expect(computeNextLoadAndReps(target, log)).toEqual(expected);
  });
});

describe('computeNextLoadAndReps — rep steps and anchor holds without a loadable step', () => {
  it.each<AxisACase>([
    {
      label: 'bodyweight adds a rep while holding no external load',
      target: makeTarget({ type: 'bodyweight', targetWeight: 0, loadIncrement: 0 }),
      log: makeLog({ reps: 10, rir: 2, weight: 0 }),
      expected: {
        targetWeight: 0,
        targetReps: 11,
        performance: 'met',
        reasonCode: 'rep_step',
        anchorWeight: 0,
        anchorAdjusted: false,
      },
    },
    {
      label: 'bodyweight parked at repHigh holds the anchor (no load step exists)',
      target: makeTarget({ type: 'bodyweight', targetWeight: 0, loadIncrement: 0 }),
      log: makeLog({ reps: 12, rir: 2, weight: 0 }),
      expected: {
        targetWeight: 0,
        targetReps: 12,
        performance: 'improved',
        reasonCode: 'anchor_hold',
        anchorWeight: 0,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a loaded movement with no usable increment rep-steps from the re-anchored weight',
      target: makeTarget({ targetWeight: 100, loadIncrement: 0 }),
      log: makeLog({ reps: 10, rir: 2, weight: 90 }),
      expected: {
        targetWeight: 90,
        targetReps: 11,
        performance: 'met',
        reasonCode: 'rep_step',
        anchorWeight: 90,
        anchorAdjusted: true,
      },
    },
    {
      label: 'a negative increment is unusable and rep-steps instead',
      target: makeTarget({ targetWeight: 100, loadIncrement: -2.5 }),
      log: makeLog({ reps: 10, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 100,
        targetReps: 11,
        performance: 'met',
        reasonCode: 'rep_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a NaN increment is unusable and rep-steps instead',
      target: makeTarget({ targetWeight: 100, loadIncrement: Number.NaN }),
      log: makeLog({ reps: 10, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 100,
        targetReps: 11,
        performance: 'met',
        reasonCode: 'rep_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'an infinite increment is unusable and rep-steps instead',
      target: makeTarget({ targetWeight: 100, loadIncrement: Number.POSITIVE_INFINITY }),
      log: makeLog({ reps: 10, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 100,
        targetReps: 11,
        performance: 'met',
        reasonCode: 'rep_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'an unusable increment at repHigh holds the anchor',
      target: makeTarget({ targetWeight: 100, loadIncrement: 0 }),
      log: makeLog({ reps: 12, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 100,
        targetReps: 12,
        performance: 'improved',
        reasonCode: 'anchor_hold',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a zero anchor on a loaded movement rep-steps rather than inventing a weight',
      target: makeTarget({ targetWeight: 0, loadIncrement: 2.5 }),
      log: makeLog({ reps: 10, rir: 2, weight: 0 }),
      expected: {
        targetWeight: 0,
        targetReps: 11,
        performance: 'met',
        reasonCode: 'rep_step',
        anchorWeight: 0,
        anchorAdjusted: false,
      },
    },
    {
      label: 'an overflowing load step degrades to a hold instead of emitting a non-finite weight',
      target: makeTarget({
        targetWeight: Number.MAX_VALUE,
        loadIncrement: Number.MAX_VALUE,
      }),
      log: makeLog({ reps: 12, rir: 2, weight: Number.MAX_VALUE }),
      expected: {
        targetWeight: Number.MAX_VALUE,
        targetReps: 12,
        performance: 'improved',
        reasonCode: 'anchor_hold',
        anchorWeight: Number.MAX_VALUE,
        anchorAdjusted: false,
      },
    },
  ])('$label', ({ target, log, expected }) => {
    expect(computeNextLoadAndReps(target, log)).toEqual(expected);
  });
});

describe('computeNextLoadAndReps — regression back-off from the anchor', () => {
  it.each<AxisACase>([
    {
      label: 'backs off to 80% of the anchor, rounded onto the increment, at repLow',
      target: makeTarget({ targetWeight: 100 }),
      log: makeLog({ reps: 7, rir: 0, weight: 100 }),
      expected: {
        targetWeight: 80,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'regression_backoff',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'backs off from the logged weight, not the stale plan (planned 50, logged 80 → 65)',
      target: makeTarget({ targetWeight: 50 }),
      log: makeLog({ reps: 6, rir: 0, weight: 80 }),
      expected: {
        targetWeight: 65,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'regression_backoff',
        anchorWeight: 80,
        anchorAdjusted: true,
      },
    },
    {
      label: 'rounds the backed-off weight onto a 2.5 kg increment (11 → 8.8 → 10)',
      target: makeTarget({ targetWeight: 11, loadIncrement: 2.5 }),
      log: makeLog({ reps: 7, weight: 11 }),
      expected: {
        targetWeight: 10,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'regression_backoff',
        anchorWeight: 11,
        anchorAdjusted: false,
      },
    },
    {
      label: 'rounds the backed-off weight onto a 5 kg increment (24 → 19.2 → 20)',
      target: makeTarget({ targetWeight: 24, loadIncrement: 5 }),
      log: makeLog({ reps: 7, weight: 24 }),
      expected: {
        targetWeight: 20,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'regression_backoff',
        anchorWeight: 24,
        anchorAdjusted: false,
      },
    },
    {
      label: 'an unusable increment leaves the backed-off weight unrounded',
      target: makeTarget({ targetWeight: 100, loadIncrement: 0 }),
      log: makeLog({ reps: 7, weight: 100 }),
      expected: {
        targetWeight: 80,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'regression_backoff',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a zero anchor cannot back off below zero',
      target: makeTarget({ targetWeight: 0 }),
      log: makeLog({ reps: 7, weight: 0 }),
      expected: {
        targetWeight: 0,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'regression_backoff',
        anchorWeight: 0,
        anchorAdjusted: false,
      },
    },
    {
      label: 'bodyweight regression resets reps to repLow with no load to shed',
      target: makeTarget({ type: 'bodyweight', targetWeight: 0, targetReps: 10, loadIncrement: 0 }),
      log: makeLog({ reps: 7, weight: 0 }),
      expected: {
        targetWeight: 0,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'regression_backoff',
        anchorWeight: 0,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a week-1 blank target backs off from the discovered weight (60 → 48 → 47.5)',
      target: makeTarget({ targetWeight: 0 }),
      log: makeLog({ reps: 5, weight: 60 }),
      expected: {
        targetWeight: 47.5,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'regression_backoff',
        anchorWeight: 60,
        anchorAdjusted: false,
      },
    },
  ])('$label', ({ target, log, expected }) => {
    expect(computeNextLoadAndReps(target, log)).toEqual(expected);
  });
});

describe('computeNextLoadAndReps — unusable logs hold the planned target', () => {
  it.each<AxisACase>([
    {
      label: 'a missing top set holds the plan',
      target: makeTarget(),
      log: makeLog(),
      expected: {
        targetWeight: 100,
        targetReps: 10,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'NaN logged reps hold the plan and never re-anchor',
      target: makeTarget({ targetWeight: 100 }),
      log: makeLog({ reps: Number.NaN, weight: 800 }),
      expected: {
        targetWeight: 100,
        targetReps: 10,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'infinite logged reps hold the plan',
      target: makeTarget(),
      log: makeLog({ reps: Number.POSITIVE_INFINITY }),
      expected: {
        targetWeight: 100,
        targetReps: 10,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'negative logged reps hold the plan',
      target: makeTarget(),
      log: makeLog({ reps: -1 }),
      expected: {
        targetWeight: 100,
        targetReps: 10,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'logged reps above 50 hold the plan',
      target: makeTarget(),
      log: makeLog({ reps: 51 }),
      expected: {
        targetWeight: 100,
        targetReps: 10,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'fractional logged reps hold the plan',
      target: makeTarget(),
      log: makeLog({ reps: 12.5 }),
      expected: {
        targetWeight: 100,
        targetReps: 10,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a held target above repHigh is clamped down',
      target: makeTarget({ targetReps: 20 }),
      log: makeLog({ reps: Number.NaN }),
      expected: {
        targetWeight: 100,
        targetReps: 12,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a held target below repLow is clamped up',
      target: makeTarget({ targetReps: 5 }),
      log: makeLog({ reps: Number.NaN }),
      expected: {
        targetWeight: 100,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a NaN held target sanitises to repLow',
      target: makeTarget({ targetReps: Number.NaN }),
      log: makeLog({ reps: Number.NaN }),
      expected: {
        targetWeight: 100,
        targetReps: 8,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a bodyweight exercise with no log holds weight zero',
      target: makeTarget({ type: 'bodyweight', targetWeight: 15, targetReps: 10 }),
      log: makeLog(),
      expected: {
        targetWeight: 0,
        targetReps: 10,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 0,
        anchorAdjusted: false,
      },
    },
  ])('$label', ({ target, log, expected }) => {
    expect(computeNextLoadAndReps(target, log)).toEqual(expected);
  });
});

describe('computeNextLoadAndReps — numeric sanitisation and rep-range normalisation', () => {
  it.each<AxisACase>([
    {
      label: 'a negative planned weight sanitises to zero before anchoring',
      target: makeTarget({ targetWeight: -5 }),
      log: makeLog({ reps: 10, rir: 2, weight: 40 }),
      expected: {
        targetWeight: 42.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 40,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a NaN planned weight sanitises to zero before anchoring',
      target: makeTarget({ targetWeight: Number.NaN }),
      log: makeLog({ reps: 10, rir: 2, weight: 40 }),
      expected: {
        targetWeight: 42.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 40,
        anchorAdjusted: false,
      },
    },
    {
      label: 'an infinite planned weight sanitises to zero before anchoring',
      target: makeTarget({ targetWeight: Number.POSITIVE_INFINITY }),
      log: makeLog({ reps: 10, rir: 2, weight: 40 }),
      expected: {
        targetWeight: 42.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 40,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a negative repLow normalises to zero',
      target: makeTarget({ repLow: -5, repHigh: 3, targetReps: -2 }),
      log: makeLog({ reps: Number.NaN }),
      expected: {
        targetWeight: 100,
        targetReps: 0,
        performance: 'regressed',
        reasonCode: 'target_held_no_log',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a NaN repHigh collapses onto repLow (top set at repLow is therefore improved)',
      target: makeTarget({ repLow: 8, repHigh: Number.NaN, targetReps: 10 }),
      log: makeLog({ reps: 8, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 102.5,
        targetReps: 8,
        performance: 'improved',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'a repHigh below repLow collapses onto repLow',
      target: makeTarget({ repLow: 8, repHigh: 6, targetReps: 7 }),
      log: makeLog({ reps: 8, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 102.5,
        targetReps: 8,
        performance: 'improved',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'the maximum valid logged rep count is accepted',
      target: makeTarget(),
      log: makeLog({ reps: 50, rir: 2, weight: 100 }),
      expected: {
        targetWeight: 102.5,
        targetReps: 12,
        performance: 'improved',
        reasonCode: 'load_step',
        anchorWeight: 100,
        anchorAdjusted: false,
      },
    },
    {
      label: 'only the first logged working set is treated as the top set',
      target: makeTarget({ targetWeight: 60 }),
      log: makeLog({ reps: 10, rir: 2, weight: 60 }, [
        { setIndex: 1, reps: 12, rir: 0, weight: 200 },
      ]),
      expected: {
        targetWeight: 62.5,
        targetReps: 10,
        performance: 'met',
        reasonCode: 'load_step',
        anchorWeight: 60,
        anchorAdjusted: false,
      },
    },
  ])('$label', ({ target, log, expected }) => {
    expect(computeNextLoadAndReps(target, log)).toEqual(expected);
  });

  it.each<{ label: string; rir: number }>([
    { label: 'NaN', rir: Number.NaN },
    { label: 'infinite', rir: Number.POSITIVE_INFINITY },
    { label: 'negative', rir: -1 },
    { label: 'above 10', rir: 11 },
    { label: 'fractional', rir: 1.5 },
  ])('a $label logged RIR cannot qualify the top set as improved', ({ rir }) => {
    const result = computeNextLoadAndReps(makeTarget(), makeLog({ reps: 12, rir, weight: 100 }));
    expect(result.performance).toBe('met');
    expect(result.reasonCode).toBe('load_step');
  });

  it.each<{ label: string; targetRir: number; loggedRir: number; performance: string }>([
    {
      label: 'a negative target RIR clamps to 0',
      targetRir: -1,
      loggedRir: 0,
      performance: 'improved',
    },
    {
      label: 'a target RIR above 5 clamps to 5',
      targetRir: 6,
      loggedRir: 5,
      performance: 'improved',
    },
    {
      label: 'a NaN target RIR sanitises to 0',
      targetRir: Number.NaN,
      loggedRir: 1,
      performance: 'met',
    },
    {
      label: 'an infinite target RIR sanitises to 0',
      targetRir: Number.POSITIVE_INFINITY,
      loggedRir: 1,
      performance: 'met',
    },
  ])('$label', ({ targetRir, loggedRir, performance }) => {
    const result = computeNextLoadAndReps(
      makeTarget({ targetRir }),
      makeLog({ reps: 12, rir: loggedRir, weight: 100 }),
    );
    expect(result.performance).toBe(performance);
  });
});

describe('computeNextLoadAndReps — totality invariants', () => {
  const REASON_CODES = [
    'load_step',
    'rep_step',
    'anchor_hold',
    'regression_backoff',
    'target_held_no_log',
  ];

  it('never emits a non-finite weight, an out-of-range rep target, or an unknown reason code', () => {
    const plannedWeights = [0, 12, 100, -50, Number.NaN, Number.POSITIVE_INFINITY];
    const loggedWeights = [0, 12, 80, 800, -10, Number.NaN];
    const increments = [0, 2, 2.5, -1, Number.NaN];
    const loggedReps = [0, 6, 8, 10, 12, 51, Number.NaN];
    const types = ['barbell', 'dumbbell', 'bodyweight'] as const;
    const seenReasonCodes = new Set<string>();

    for (const type of types) {
      for (const targetWeight of plannedWeights) {
        for (const weight of loggedWeights) {
          for (const loadIncrement of increments) {
            for (const reps of loggedReps) {
              const target = makeTarget({ type, targetWeight, loadIncrement });
              const result = computeNextLoadAndReps(target, makeLog({ reps, rir: 1, weight }));

              expect(Number.isFinite(result.targetWeight)).toBe(true);
              expect(result.targetWeight).toBeGreaterThanOrEqual(0);
              expect(Number.isFinite(result.targetReps)).toBe(true);
              expect(result.targetReps).toBeGreaterThanOrEqual(target.repLow);
              expect(result.targetReps).toBeLessThanOrEqual(target.repHigh);
              expect(Number.isFinite(result.anchorWeight)).toBe(true);
              expect(result.anchorWeight).toBeGreaterThanOrEqual(0);
              expect(typeof result.anchorAdjusted).toBe('boolean');
              expect(REASON_CODES).toContain(result.reasonCode);
              seenReasonCodes.add(result.reasonCode);
            }
          }
        }
      }
    }

    expect([...seenReasonCodes].sort()).toEqual([...REASON_CODES].sort());
  });

  it('never reports an adjustment when the planned target was blank', () => {
    for (const weight of [0, 20, 60, 500]) {
      const result = computeNextLoadAndReps(
        makeTarget({ targetWeight: 0 }),
        makeLog({ reps: 10, rir: 2, weight }),
      );
      expect(result.anchorAdjusted).toBe(false);
      expect(result.anchorWeight).toBe(weight);
    }
  });

  it('never anchors outside the typo-clamp band around a positive planned target', () => {
    for (const weight of [0, 1, 40, 60, 5000]) {
      const result = computeNextLoadAndReps(
        makeTarget({ targetWeight: 50 }),
        makeLog({ reps: 10, rir: 2, weight }),
      );
      expect(result.anchorWeight).toBeGreaterThanOrEqual(25);
      expect(result.anchorWeight).toBeLessThanOrEqual(100);
    }
  });
});
