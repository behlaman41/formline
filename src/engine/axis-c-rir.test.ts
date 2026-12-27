import { computeWeekRir } from './index';
import type { MesocycleSchedule, RirSchedule, TrainingExperience } from './types';

/** The canonical locked-default RIR ramp: 4 accumulation weeks (3/2/1/0) + 1 deload week (5). */
const DEFAULT_RIR_SCHEDULE: RirSchedule = { 1: 3, 2: 2, 3: 1, 4: 0, 5: 5 };

const baseSchedule: MesocycleSchedule = {
  durationWeeks: 5,
  accumulationWeeks: 4,
  rirSchedule: DEFAULT_RIR_SCHEDULE,
};

function makeSchedule(overrides: Partial<MesocycleSchedule> = {}): MesocycleSchedule {
  return { ...baseSchedule, ...overrides };
}

describe('computeWeekRir', () => {
  describe('canonical default ramp (no experience shift)', () => {
    it.each<{ experience: TrainingExperience }>([
      { experience: 'intermediate' },
      { experience: 'advanced' },
    ])(
      'intermediate/advanced read the configured ramp verbatim ($experience)',
      ({ experience }) => {
        const ramp = [1, 2, 3, 4, 5].map((week) => computeWeekRir(baseSchedule, week, experience));
        expect(ramp).toEqual([3, 2, 1, 0, 5]);
      },
    );
  });

  describe('beginner +1 conservative shift', () => {
    it.each([
      { label: 'week 1: 3 → 4', week: 1, expected: 4 },
      { label: 'week 2: 2 → 3', week: 2, expected: 3 },
      { label: 'week 3: 1 → 2', week: 3, expected: 2 },
      { label: 'week 4: 0 → 1', week: 4, expected: 1 },
      { label: 'week 5 (deload): 5 → 6 clamps back to 5', week: 5, expected: 5 },
    ])('$label', ({ week, expected }) => {
      expect(computeWeekRir(baseSchedule, week, 'beginner')).toBe(expected);
    });
  });

  describe('configurable ramp (per-mesocycle override)', () => {
    const custom = makeSchedule({ rirSchedule: { 1: 4, 2: 3, 3: 2, 4: 1, 5: 4 } });

    it.each([
      { week: 1, expected: 4 },
      { week: 2, expected: 3 },
      { week: 3, expected: 2 },
      { week: 4, expected: 1 },
      { week: 5, expected: 4 },
    ])('reads configured value for week $week', ({ week, expected }) => {
      expect(computeWeekRir(custom, week, 'intermediate')).toBe(expected);
    });

    it('honours a longer accumulation ramp (8-week meso)', () => {
      const longMeso = makeSchedule({
        durationWeeks: 8,
        accumulationWeeks: 7,
        rirSchedule: { 1: 5, 2: 4, 3: 3, 4: 3, 5: 2, 6: 1, 7: 0, 8: 5 },
      });
      const ramp = [1, 2, 3, 4, 5, 6, 7, 8].map((week) =>
        computeWeekRir(longMeso, week, 'intermediate'),
      );
      expect(ramp).toEqual([5, 4, 3, 3, 2, 1, 0, 5]);
    });
  });

  describe('clamps every output into [0, 5]', () => {
    it.each([
      {
        label: 'an above-range configured value clamps down to 5',
        schedule: makeSchedule({ rirSchedule: { 1: 9 } }),
        week: 1,
        experience: 'intermediate' as TrainingExperience,
        expected: 5,
      },
      {
        label: 'a below-range configured value clamps up to 0',
        schedule: makeSchedule({ rirSchedule: { 1: -3 } }),
        week: 1,
        experience: 'intermediate' as TrainingExperience,
        expected: 0,
      },
      {
        label: 'the beginner shift cannot push a deload past 5',
        schedule: makeSchedule({ rirSchedule: { 5: 5 } }),
        week: 5,
        experience: 'beginner' as TrainingExperience,
        expected: 5,
      },
      {
        label: 'the beginner shift on a configured 5 still clamps to 5',
        schedule: makeSchedule({ rirSchedule: { 2: 5 } }),
        week: 2,
        experience: 'beginner' as TrainingExperience,
        expected: 5,
      },
    ])('$label', ({ schedule, week, experience, expected }) => {
      expect(computeWeekRir(schedule, week, experience)).toBe(expected);
    });
  });

  describe('fallback reconstructs the canonical ramp from a missing/partial schedule', () => {
    it('an empty schedule yields the canonical 3/2/1/0/5 ramp (intermediate)', () => {
      const empty = makeSchedule({ rirSchedule: {} });
      const ramp = [1, 2, 3, 4, 5].map((week) => computeWeekRir(empty, week, 'intermediate'));
      expect(ramp).toEqual([3, 2, 1, 0, 5]);
    });

    it('an empty schedule yields the canonical 4/3/2/1/5 ramp (beginner)', () => {
      const empty = makeSchedule({ rirSchedule: {} });
      const ramp = [1, 2, 3, 4, 5].map((week) => computeWeekRir(empty, week, 'beginner'));
      expect(ramp).toEqual([4, 3, 2, 1, 5]);
    });

    it.each([
      { label: 'missing accumulation week falls onto the linear ramp', week: 3, expected: 1 },
      { label: 'missing deload week falls onto the deload default', week: 5, expected: 5 },
    ])('$label', ({ week, expected }) => {
      const partial = makeSchedule({ rirSchedule: { 1: 3 } });
      expect(computeWeekRir(partial, week, 'intermediate')).toBe(expected);
    });
  });

  describe('phase boundary and deload-week handling', () => {
    it.each([
      {
        label: 'last accumulation week (week 3 of acc=3) defaults to RIR 0',
        schedule: makeSchedule({ durationWeeks: 4, accumulationWeeks: 3, rirSchedule: {} }),
        week: 3,
        expected: 0,
      },
      {
        label: 'first deload week (week 4 of acc=3) defaults to the deload RIR',
        schedule: makeSchedule({ durationWeeks: 4, accumulationWeeks: 3, rirSchedule: {} }),
        week: 4,
        expected: 5,
      },
      {
        label: 'a zero-accumulation schedule treats every week as deload',
        schedule: makeSchedule({ durationWeeks: 5, accumulationWeeks: 0, rirSchedule: {} }),
        week: 1,
        expected: 5,
      },
      {
        label: 'accumulationWeeks above durationWeeks clamps to the duration',
        schedule: makeSchedule({ durationWeeks: 5, accumulationWeeks: 10, rirSchedule: {} }),
        week: 5,
        expected: 0,
      },
    ])('$label', ({ schedule, week, expected }) => {
      expect(computeWeekRir(schedule, week, 'intermediate')).toBe(expected);
    });
  });

  describe('numeric sanitisation — never NaN/Infinity, always a clamped integer', () => {
    it.each([
      { label: 'NaN week number resolves to week 1', week: Number.NaN, expected: 3 },
      { label: 'zero week number resolves to week 1', week: 0, expected: 3 },
      { label: 'negative week number resolves to week 1', week: -2, expected: 3 },
      {
        label: 'Infinity week number resolves to week 1',
        week: Number.POSITIVE_INFINITY,
        expected: 3,
      },
      {
        label: '-Infinity week number resolves to week 1',
        week: Number.NEGATIVE_INFINITY,
        expected: 3,
      },
      { label: 'fractional week 2.4 rounds down to week 2', week: 2.4, expected: 2 },
      { label: 'fractional week 2.6 rounds up to week 3', week: 2.6, expected: 1 },
    ])('$label', ({ week, expected }) => {
      expect(computeWeekRir(baseSchedule, week, 'intermediate')).toBe(expected);
    });

    it.each([
      {
        label: 'a NaN configured value falls back to the ramp default',
        schedule: makeSchedule({ rirSchedule: { 1: Number.NaN } }),
        week: 1,
        expected: 3,
      },
      {
        label: 'an Infinity configured value falls back to the ramp default',
        schedule: makeSchedule({ rirSchedule: { 2: Number.POSITIVE_INFINITY } }),
        week: 2,
        expected: 2,
      },
      {
        label: 'a -Infinity configured value falls back to the ramp default',
        schedule: makeSchedule({ rirSchedule: { 2: Number.NEGATIVE_INFINITY } }),
        week: 2,
        expected: 2,
      },
      {
        label: 'a fractional configured value rounds up to an integer',
        schedule: makeSchedule({ rirSchedule: { 4: 0.6 } }),
        week: 4,
        expected: 1,
      },
      {
        label: 'a fractional configured value rounds down to an integer',
        schedule: makeSchedule({ rirSchedule: { 4: 0.4 } }),
        week: 4,
        expected: 0,
      },
      {
        label: 'NaN duration + NaN accumulation collapses to a one-week deload meso',
        schedule: { durationWeeks: Number.NaN, accumulationWeeks: Number.NaN, rirSchedule: {} },
        week: 1,
        expected: 5,
      },
      {
        label: 'NaN accumulation with a valid duration defaults to one deload week',
        schedule: makeSchedule({ accumulationWeeks: Number.NaN, rirSchedule: {} }),
        week: 1,
        expected: 3,
      },
      {
        label: 'a finite-negative accumulation count clamps to 0 (every week is deload)',
        schedule: makeSchedule({ accumulationWeeks: -3, rirSchedule: {} }),
        week: 1,
        expected: 5,
      },
      {
        label: 'a fractional accumulation count rounds before the phase boundary (3.6 → 4)',
        schedule: makeSchedule({ durationWeeks: 5.2, accumulationWeeks: 3.6, rirSchedule: {} }),
        week: 4,
        expected: 0,
      },
      {
        label: 'a fractional duration rounds before bounding accumulation (4.6 → 5)',
        schedule: makeSchedule({ durationWeeks: 4.6, accumulationWeeks: 10, rirSchedule: {} }),
        week: 5,
        expected: 0,
      },
    ])('$label', ({ schedule, week, expected }) => {
      expect(computeWeekRir(schedule, week, 'intermediate')).toBe(expected);
    });
  });

  describe('beginner shift composes with the fallback and both clamp bounds', () => {
    it.each([
      {
        label: 'beginner +1 on a reconstructed accumulation default (missing week 3: 1 → 2)',
        schedule: makeSchedule({ rirSchedule: {} }),
        week: 3,
        expected: 2,
      },
      {
        label: 'beginner +1 on a reconstructed deload default clamps (missing week 5: 5 → 5)',
        schedule: makeSchedule({ rirSchedule: {} }),
        week: 5,
        expected: 5,
      },
      {
        label: 'beginner +1 applied before the low clamp on a below-range value (-3 → -2 → 0)',
        schedule: makeSchedule({ rirSchedule: { 1: -3 } }),
        week: 1,
        expected: 0,
      },
    ])('$label', ({ schedule, week, expected }) => {
      expect(computeWeekRir(schedule, week, 'beginner')).toBe(expected);
    });
  });

  describe('invariant: result is always a finite integer in [0, 5]', () => {
    const schedules: MesocycleSchedule[] = [
      baseSchedule,
      makeSchedule({ rirSchedule: {} }),
      makeSchedule({ rirSchedule: { 1: 99, 2: -99, 3: Number.NaN } }),
      makeSchedule({ durationWeeks: 8, accumulationWeeks: 7, rirSchedule: { 4: 2.5 } }),
      { durationWeeks: Number.NaN, accumulationWeeks: -3, rirSchedule: {} },
    ];
    const experiences: TrainingExperience[] = ['beginner', 'intermediate', 'advanced'];

    it('holds across schedules, weeks, and experiences', () => {
      for (const schedule of schedules) {
        for (let week = 1; week <= 8; week += 1) {
          for (const experience of experiences) {
            const rir = computeWeekRir(schedule, week, experience);
            expect(Number.isInteger(rir)).toBe(true);
            expect(rir).toBeGreaterThanOrEqual(0);
            expect(rir).toBeLessThanOrEqual(5);
          }
        }
      }
    });
  });
});
