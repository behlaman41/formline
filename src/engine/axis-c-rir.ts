import type { MesocycleSchedule, TrainingExperience } from './types';
import { clamp, isFiniteNumber, toFinite } from './safety';

/**
 * Inclusive RIR bounds the engine never exceeds (spec §2 "Safety clamps": `targetRir ∈ [0, 5]`).
 * Applied last — after the experience shift — so no week's target ever escapes the band.
 */
const MIN_RIR = 0;
const MAX_RIR = 5;

/**
 * Target RIR for the deload week when the mesocycle's `rirSchedule` omits or corrupts its entry.
 *
 * Spec §2 Axis C places the deload at RIR 4–5; the engine defaults to the top of that range,
 * matching the canonical default's deload entry (week 5 → `5`) — stopping well short of failure so
 * the deload dissipates fatigue rather than adding stimulus.
 */
const DEFAULT_DELOAD_RIR = 5;

/**
 * Extra RIR added to every week for a `beginner` (spec §2 Axis C: "for `beginner` shift the whole
 * schedule +1 RIR", e.g. 4/3/2/1 instead of 3/2/1/0) — a more conservative ramp that keeps a newer
 * lifter one notch further from failure. Intermediate and advanced lifters get no shift.
 */
const BEGINNER_RIR_SHIFT = 1;

/**
 * Resolve the count of leading accumulation weeks, defending against a malformed schedule.
 *
 * A finite value is rounded and clamped into `[0, durationWeeks]`; an unusable value falls back to
 * "one deload week" (`durationWeeks - 1`, floored at `0`) — the locked Mezo meso shape. Used only to
 * decide whether a given week is accumulation or deload when selecting a fallback RIR.
 *
 * @param rawAccumulationWeeks - the schedule's (possibly malformed) accumulation-week count
 * @param durationWeeks - the sanitised total mesocycle length, the upper bound for accumulation
 * @returns a finite accumulation-week count in `[0, durationWeeks]`
 */
function resolveAccumulationWeeks(rawAccumulationWeeks: number, durationWeeks: number): number {
  if (!isFiniteNumber(rawAccumulationWeeks)) {
    return Math.max(0, durationWeeks - 1);
  }
  return clamp(Math.round(rawAccumulationWeeks), 0, durationWeeks);
}

/**
 * The default accumulation-week RIR when the schedule omits a week: a linear ramp that ends at `0`
 * on the final accumulation week.
 *
 * `accumulationWeeks - weekNumber` reproduces the canonical `3 / 2 / 1 / 0` ramp for the default four
 * accumulation weeks, so a partial or empty `rirSchedule` degrades gracefully to the standard RP
 * ramp. The caller clamps the result into `[0, 5]`.
 *
 * @param weekNumber - the 1-based accumulation week (guaranteed `≤ accumulationWeeks` by the caller)
 * @param accumulationWeeks - the count of leading accumulation weeks
 * @returns the unclamped default RIR for the week (`≥ 0` within the accumulation block)
 */
function defaultAccumulationRir(weekNumber: number, accumulationWeeks: number): number {
  return accumulationWeeks - weekNumber;
}

/**
 * Compute the global target RIR for one mesocycle week — Axis C (spec §2 "Axis C — RIR progression").
 *
 * RIR ramps **down** across accumulation weeks (default `3 / 2 / 1 / 0`) and resets **up** for the
 * deload week (`4–5`). The ramp is configurable per mesocycle via `schedule.rirSchedule`; this
 * function reads the configured value for `weekNumber`, applies the `beginner` +1 shift, and clamps
 * the result into `[0, 5]`. When the schedule omits or corrupts a week's entry a deterministic
 * fallback fills it: the deload week defaults to {@link DEFAULT_DELOAD_RIR}, and an accumulation week
 * falls onto a linear ramp ending at `0` ({@link defaultAccumulationRir}). Because those fallbacks
 * reconstruct the canonical ramp, even an empty `rirSchedule` yields sensible per-week RIR.
 *
 * Pure and total: every numeric input is sanitised (the week and schedule fields are coerced to
 * finite integers and the looked-up RIR is rounded), so the result is always a finite **integer** in
 * `[0, 5]` — never `NaN`/`Infinity`, and always a valid `SessionExercise.targetRir`. RIR is a single
 * global per-week value; the per-exercise (Axis A load/rep) and per-muscle (Axis B set/volume) axes
 * are computed separately. The deload's effect on load and sets is a separate override (MEZ-13).
 *
 * @param schedule - the mesocycle's RIR ramp plus its accumulation/deload week structure
 * @param weekNumber - the 1-based week to target (coerced to a positive integer)
 * @param experience - the lifter's training experience; `beginner` shifts the whole ramp +1 RIR
 * @returns the clamped integer target RIR for the week, in `[0, 5]`
 */
export function computeWeekRir(
  schedule: MesocycleSchedule,
  weekNumber: number,
  experience: TrainingExperience,
): number {
  const week = Math.max(1, Math.round(toFinite(weekNumber, 1)));
  const durationWeeks = Math.max(1, Math.round(toFinite(schedule.durationWeeks, 1)));
  const accumulationWeeks = resolveAccumulationWeeks(schedule.accumulationWeeks, durationWeeks);
  const isDeloadWeek = week > accumulationWeeks;

  // `RirSchedule` is a `Record<number, number>`, so indexing types as `number`, but a missing week
  // key yields `undefined` at runtime — type the local to surface that, then let the finite-number
  // guard route both `undefined` and `NaN`/`Infinity` to the deterministic fallback.
  const scheduledRir: number | undefined = schedule.rirSchedule[week];
  const baseRir = isFiniteNumber(scheduledRir)
    ? scheduledRir
    : isDeloadWeek
      ? DEFAULT_DELOAD_RIR
      : defaultAccumulationRir(week, accumulationWeeks);

  const shift = experience === 'beginner' ? BEGINNER_RIR_SHIFT : 0;
  return clamp(Math.round(baseRir) + shift, MIN_RIR, MAX_RIR);
}
