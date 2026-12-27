import { computeWarmupRamp, WARMUP_FIND_LOAD_RAMP, WARMUP_PERCENT_RAMP } from './index';
import type { ExerciseType, WarmupRampInput, WarmupStep } from './index';

function makeInput(overrides: Partial<WarmupRampInput> = {}): WarmupRampInput {
  return {
    type: 'barbell',
    workingWeightKg: 100,
    loadIncrement: 2.5,
    targetReps: 10,
    ...overrides,
  };
}

const FIND_LOAD_STEPS: readonly WarmupStep[] = [
  { kind: 'find_load', feel: 'rm30', reps: 12 },
  { kind: 'find_load', feel: 'rm20', reps: 8 },
  { kind: 'find_load', feel: 'rm10', reps: 4 },
];

describe('warm-up ramp tables', () => {
  it('locks the RP percent ramp (50% x 8, 70% x 4, 90% x 1)', () => {
    expect(WARMUP_PERCENT_RAMP).toEqual([
      { pct: 0.5, reps: 8 },
      { pct: 0.7, reps: 4 },
      { pct: 0.9, reps: 1 },
    ]);
  });

  it('locks the find-the-load ramp (~30RM x 12, ~20RM x 8, ~10RM x 4)', () => {
    expect(WARMUP_FIND_LOAD_RAMP).toEqual([
      { feel: 'rm30', reps: 12 },
      { feel: 'rm20', reps: 8 },
      { feel: 'rm10', reps: 4 },
    ]);
  });
});

describe('computeWarmupRamp — percent ramp from a prescribed working weight', () => {
  it.each<{ label: string; input: Partial<WarmupRampInput>; expected: readonly WarmupStep[] }>([
    {
      label: 'a 100 kg barbell working set ramps 50 / 70 / 90',
      input: { workingWeightKg: 100, loadIncrement: 2.5 },
      expected: [
        { kind: 'weighted', weightKg: 50, reps: 8 },
        { kind: 'weighted', weightKg: 70, reps: 4 },
        { kind: 'weighted', weightKg: 90, reps: 1 },
      ],
    },
    {
      label: 'each step rounds onto the loadable increment (85 kg @ 2.5 kg)',
      input: { workingWeightKg: 85, loadIncrement: 2.5 },
      expected: [
        { kind: 'weighted', weightKg: 42.5, reps: 8 },
        { kind: 'weighted', weightKg: 60, reps: 4 },
        { kind: 'weighted', weightKg: 77.5, reps: 1 },
      ],
    },
    {
      label: 'a 5 kg increment rounds the ramp onto real plates (62.5 kg working)',
      input: { workingWeightKg: 62.5, loadIncrement: 5 },
      expected: [
        { kind: 'weighted', weightKg: 30, reps: 8 },
        { kind: 'weighted', weightKg: 45, reps: 4 },
        { kind: 'weighted', weightKg: 55, reps: 1 },
      ],
    },
    {
      label: 'an unusable increment leaves the raw percentages unrounded',
      input: { workingWeightKg: 100, loadIncrement: 0 },
      expected: [
        { kind: 'weighted', weightKg: 50, reps: 8 },
        { kind: 'weighted', weightKg: 70, reps: 4 },
        { kind: 'weighted', weightKg: 90, reps: 1 },
      ],
    },
    {
      label: 'a coarse dumbbell increment collapses duplicate steps (12 kg @ 2 kg)',
      input: { type: 'dumbbell', workingWeightKg: 12, loadIncrement: 2 },
      expected: [
        { kind: 'weighted', weightKg: 6, reps: 8 },
        { kind: 'weighted', weightKg: 8, reps: 4 },
        { kind: 'weighted', weightKg: 10, reps: 1 },
      ],
    },
    {
      label: 'a coarse increment on a light load drops the step that rounds to the working weight',
      input: { type: 'dumbbell', workingWeightKg: 10, loadIncrement: 5 },
      expected: [{ kind: 'weighted', weightKg: 5, reps: 8 }],
    },
    {
      label: 'a very light load with a coarse increment needs no ramp at all',
      input: { type: 'dumbbell', workingWeightKg: 2.5, loadIncrement: 2.5 },
      expected: [],
    },
    {
      label: 'a NaN increment falls back to unrounded percentages',
      input: { workingWeightKg: 100, loadIncrement: Number.NaN },
      expected: [
        { kind: 'weighted', weightKg: 50, reps: 8 },
        { kind: 'weighted', weightKg: 70, reps: 4 },
        { kind: 'weighted', weightKg: 90, reps: 1 },
      ],
    },
  ])('$label', ({ input, expected }) => {
    expect(computeWarmupRamp(makeInput(input))).toEqual(expected);
  });
});

describe('computeWarmupRamp — find-the-load ramp when no weight is prescribed', () => {
  it.each<{ label: string; input: Partial<WarmupRampInput> }>([
    { label: 'a blank week-1 target', input: { workingWeightKg: 0 } },
    { label: 'a negative working weight sanitises to blank', input: { workingWeightKg: -50 } },
    { label: 'a NaN working weight sanitises to blank', input: { workingWeightKg: Number.NaN } },
    {
      label: 'an infinite working weight sanitises to blank',
      input: { workingWeightKg: Number.POSITIVE_INFINITY },
    },
  ])('$label emits the ~30RM / ~20RM / ~10RM ramp', ({ input }) => {
    expect(computeWarmupRamp(makeInput(input))).toEqual(FIND_LOAD_STEPS);
  });

  it.each<ExerciseType>(['barbell', 'dumbbell', 'machine', 'cable'])(
    'applies to every loaded equipment type (%s)',
    (type) => {
      expect(computeWarmupRamp(makeInput({ type, workingWeightKg: 0 }))).toEqual(FIND_LOAD_STEPS);
    },
  );
});

describe('computeWarmupRamp — bodyweight movements', () => {
  it.each<{ label: string; targetReps: number; expected: number }>([
    { label: 'halves the target reps', targetReps: 10, expected: 5 },
    { label: 'rounds a half rep up', targetReps: 15, expected: 8 },
    { label: 'never emits fewer than one rep', targetReps: 1, expected: 1 },
    { label: 'zero target reps still emit one rep', targetReps: 0, expected: 1 },
    { label: 'negative target reps sanitise to one rep', targetReps: -20, expected: 1 },
    { label: 'NaN target reps sanitise to one rep', targetReps: Number.NaN, expected: 1 },
    {
      label: 'infinite target reps sanitise to one rep',
      targetReps: Number.POSITIVE_INFINITY,
      expected: 1,
    },
  ])('$label', ({ targetReps, expected }) => {
    expect(computeWarmupRamp(makeInput({ type: 'bodyweight', targetReps }))).toEqual([
      { kind: 'bodyweight', reps: expected },
    ]);
  });

  it('ignores any weight carried on a bodyweight movement', () => {
    expect(
      computeWarmupRamp(
        makeInput({ type: 'bodyweight', workingWeightKg: 40, loadIncrement: 2.5, targetReps: 8 }),
      ),
    ).toEqual([{ kind: 'bodyweight', reps: 4 }]);
  });
});

describe('computeWarmupRamp — totality invariants', () => {
  it('never emits a non-finite, non-positive, or non-ascending step', () => {
    const types: readonly ExerciseType[] = [
      'barbell',
      'dumbbell',
      'machine',
      'cable',
      'bodyweight',
    ];
    const workingWeights = [0, 2.5, 10, 62.5, 100, -20, Number.NaN, Number.POSITIVE_INFINITY];
    const increments = [0, 1, 2, 2.5, 5, -2, Number.NaN];
    const repTargets = [0, 1, 8, 30, -5, Number.NaN];

    for (const type of types) {
      for (const workingWeightKg of workingWeights) {
        for (const loadIncrement of increments) {
          for (const targetReps of repTargets) {
            const steps = computeWarmupRamp({
              type,
              workingWeightKg,
              loadIncrement,
              targetReps,
            });
            let previousWeight = 0;
            for (const step of steps) {
              expect(Number.isFinite(step.reps)).toBe(true);
              expect(step.reps).toBeGreaterThanOrEqual(1);
              if (step.kind === 'weighted') {
                expect(Number.isFinite(step.weightKg)).toBe(true);
                expect(step.weightKg).toBeGreaterThan(0);
                expect(step.weightKg).toBeLessThan(Math.max(0, workingWeightKg) || Infinity);
                expect(step.weightKg).toBeGreaterThan(previousWeight);
                previousWeight = step.weightKg;
              }
            }
          }
        }
      }
    }
  });
});
