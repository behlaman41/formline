/**
 * Numeric safety primitives for the `@mezo/progression` engine.
 *
 * The engine's "clamp everything" discipline (`docs/RP-ENGINE.md` → Safety clamps;
 * `docs/mezo-build-spec.md` §2): a target must never escape as `NaN`/`Infinity`, every division
 * is guarded, and every weight is rounded onto a real, loadable increment. These helpers are
 * pure and total — same inputs, same outputs, no I/O — and the higher-level axes build their
 * domain clamps (`[MEV, MRV]`, `[0, 5]`, `[repLow, repHigh]`) on top of them.
 */

/**
 * Clamp `value` into the inclusive range `[min, max]`.
 *
 * Guards against `NaN` (returns `min`) so the engine can never emit `NaN`/`Infinity` into a
 * persisted target — the core safety clamp. `±Infinity` collapses onto the nearer bound. If
 * `min > max` the upper bound is applied last and therefore wins, keeping the result finite
 * rather than throwing.
 *
 * @param value - the number to constrain
 * @param min - inclusive lower bound
 * @param max - inclusive upper bound
 * @returns `value` constrained to `[min, max]`, or `min` if `value` is `NaN`
 */
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Type guard: `true` only when `value` is a finite number — not `NaN`, `Infinity`, or
 * `-Infinity`. The gate every candidate engine output passes before it becomes a target.
 *
 * @param value - the value to test
 * @returns `true` if `value` is a finite `number`
 */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Coerce a possibly non-finite number to a safe finite value: returns `value` when finite,
 * otherwise `fallback`. Use it to neutralise `NaN`/`Infinity` at a boundary that has a sensible
 * default, before clamping into a domain range.
 *
 * @param value - the number to sanitise
 * @param fallback - the value to use when `value` is not finite (defaults to `0`)
 * @returns `value` if finite, else `fallback`
 */
export function toFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Divide `numerator` by `denominator`, guarding against divide-by-zero and non-finite inputs.
 *
 * Returns `fallback` when `denominator` is `0`, when either operand is not finite, or when the
 * result would not be finite — so the engine never produces `NaN`/`Infinity` from a division
 * (spec §2: "guard all divisions"). Used wherever the engine averages or distributes, e.g.
 * round-robin set distribution across a muscle's exercises.
 *
 * @param numerator - the dividend
 * @param denominator - the divisor
 * @param fallback - the value returned when the division is undefined (defaults to `0`)
 * @returns `numerator / denominator` when well-defined and finite, else `fallback`
 */
export function safeDivide(numerator: number, denominator: number, fallback = 0): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return fallback;
  }
  const result = numerator / denominator;
  return Number.isFinite(result) ? result : fallback;
}

/**
 * Round `value` to the nearest multiple of `increment` (a real, loadable weight step).
 *
 * Implements the spec's `round(weight, loadIncrement)` used by week-1 accessory seeding and
 * Axis A load steps, so a suggested weight always lands on a plate/pin the lifter can actually
 * load. A non-positive or non-finite `increment` is unusable, so the (sanitised) `value` is
 * returned unrounded — the function never divides by zero and never emits `NaN`/`Infinity`.
 *
 * @param value - the weight to round, in kilograms
 * @param increment - the load step to round onto (must be `> 0` to take effect)
 * @returns `value` rounded to the nearest `increment`, or `toFinite(value)` if `increment` is unusable
 */
export function roundToIncrement(value: number, increment: number): number {
  const safeValue = toFinite(value);
  if (!Number.isFinite(increment) || increment <= 0) {
    return safeValue;
  }
  return Math.round(safeValue / increment) * increment;
}
