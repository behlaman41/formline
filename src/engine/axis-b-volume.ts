import type { MuscleFeedback, VolumeLandmark } from './types';
import { clamp, isFiniteNumber, toFinite } from './safety';

/**
 * The workload/fatigue rating that means "too much" on the app's chip scale
 * (`easy = 2`, `pretty_good = 3`, `pushed_limits = 4`, `too_much = 5` — extending the pre-revamp
 * `easy/right/too_much` values so persisted ratings stay comparable). At or above it, Axis B
 * refuses to add sets and the rollover decision layer raises an excessive-workload signal — the two
 * must stay on the same threshold.
 */
export const EXCESSIVE_WORKLOAD_RATING = 5;

/**
 * Per-exercise weekly working-set soft cap — the hypertrophy "sweet spot" default that avoids the
 * junk volume of piling sets onto one movement. The architectural hard cap is {@link PER_EXERCISE_HARD_CAP}.
 */
const DEFAULT_PER_EXERCISE_SOFT_CAP = 4;

/**
 * Per-exercise weekly working-set hard cap (spec §2: "per-exercise hard cap of 6 sets",
 * "sets per exercise ∈ [1, 6]"). The engine never emits a distribution slot above this, whatever
 * cap a caller passes.
 */
const PER_EXERCISE_HARD_CAP = 6;

/**
 * The Axis-B slice of next week's plan for one muscle group.
 *
 * Axis B deliberately owns only the per-muscle set count. Load/reps (Axis A) and RIR (Axis C)
 * remain separate axes; distribution of {@link nextSets} across the muscle's exercises is a
 * separate step ({@link distributeSetsRoundRobin}).
 */
export interface VolumeProgression {
  /** The set delta the decision matrix chose this week, one of `{-2, -1, 0, 1, 2}`. */
  readonly setsToAdd: number;
  /** Next week's working sets for the muscle, clamped into its `[MEV, MRV]` band. */
  readonly nextSets: number;
}

/**
 * Compute Axis-B's weekly set delta for one muscle from its rolled-up recovery feedback — the RP
 * set-progression decision matrix (spec §2 "Axis B").
 *
 * Evaluated **recovery-first**: joint safety and muscle recovery strictly outrank performance, so
 * the first matching rule wins:
 * 1. still sore with high joint soreness → `-2` (under-recovered / extreme soreness);
 * 2. still sore or high joint soreness alone → `-1` (persistent / slow recovery);
 * 3. performance regressed (reached only when recovered with healthy joints) → `-1` (back off);
 * 4. recovered early with a poor/good pump → `+2`;
 * 5. recovered early with an insane pump, or recovered on time with a good/insane pump → `+1`
 *    (an `improved` muscle counts as `met` here);
 * 6. anything else → `0` (hold) — e.g. recovered-on-time + poor pump.
 *
 * A reported workload of {@link EXCESSIVE_WORKLOAD_RATING} ("too much") then caps the result at
 * `min(delta, 0)`: excessive workload never *adds* sets, while recovery-driven reductions still
 * win. "Pushed my limits" (`4`) is a legitimate, non-punitive answer and never caps anything.
 *
 * The categorical inputs are typed string-literal unions validated at the trust boundary;
 * `workloadRating` is sanitised here because it is a raw number. The function is total over the
 * whole feedback space and only ever returns a member of `{-2, -1, 0, 1, 2}`.
 *
 * @param feedback - the muscle's rolled-up soreness/pump/performance/workload signals for the completed week
 * @returns the set delta to apply before clamping, one of `{-2, -1, 0, 1, 2}`
 */
export function computeSetsToAdd(feedback: MuscleFeedback): number {
  const delta = computeMatrixSetsToAdd(feedback);
  const workloadRating = feedback.workloadRating;
  if (isFiniteNumber(workloadRating) && workloadRating >= EXCESSIVE_WORKLOAD_RATING) {
    return Math.min(delta, 0);
  }
  return delta;
}

/** The raw recovery-first decision matrix, before the excessive-workload cap is applied. */
function computeMatrixSetsToAdd(feedback: MuscleFeedback): number {
  // Recovery-first precedence: fatigue/recovery is assessed before performance.
  if (feedback.jointSoreness === 'high' && feedback.muscleSoreness === 'still_sore') return -2;
  if (feedback.jointSoreness === 'high' || feedback.muscleSoreness === 'still_sore') return -1;

  // Past the recovery gates: the muscle is recovered (early/on-time) with healthy joints.
  if (feedback.performance === 'regressed') return -1;

  if (
    feedback.muscleSoreness === 'recovered_early' &&
    (feedback.musclePump === 'poor' || feedback.musclePump === 'good')
  ) {
    return 2;
  }

  if (
    (feedback.muscleSoreness === 'recovered_early' && feedback.musclePump === 'insane') ||
    (feedback.muscleSoreness === 'recovered_on_time' &&
      (feedback.musclePump === 'good' || feedback.musclePump === 'insane'))
  ) {
    return 1;
  }

  return 0;
}

/**
 * Compute next week's working-set target for one muscle: apply the Axis-B decision matrix, then
 * clamp into the muscle's `[MEV, MRV]` accumulation band (spec §2 "Axis B").
 *
 * `nextSets = clamp(currentSets + setsToAdd, MEV, MRV)`. The clamp enforces both RP edges with no
 * special-casing: a muscle already at `MRV` holds at `MRV` when the signal says add (its ceiling
 * for the meso), and a muscle at `MEV` never drops below it on a negative delta during accumulation.
 *
 * Numeric inputs are sanitised before use: `currentSets` is rounded to the nearest finite,
 * non-negative integer (logged set counts are whole, so rounding only guards malformed input);
 * `MEV`/`MRV` are coerced to finite integers with the invariant `MEV ≤ MRV` re-imposed
 * (a malformed landmark collapses its band onto `MEV`). The returned `nextSets` is always a finite
 * integer within `[MEV, MRV]`.
 *
 * @param feedback - the muscle's rolled-up feedback, including `currentSets` performed this week and any `workloadRating`
 * @param landmark - the muscle's static volume landmarks; only `mev`/`mrv` gate accumulation
 * @returns the `setsToAdd` delta and the clamped `nextSets` for the upcoming week
 */
export function computeNextMuscleSets(
  feedback: MuscleFeedback,
  landmark: VolumeLandmark,
): VolumeProgression {
  const current = Math.max(0, Math.round(toFinite(feedback.currentSets)));
  const mev = Math.max(0, Math.round(toFinite(landmark.mev)));
  const mrv = Math.max(mev, Math.round(toFinite(landmark.mrv, mev)));
  const setsToAdd = computeSetsToAdd(feedback);
  const nextSets = clamp(current + setsToAdd, mev, mrv);
  return { setsToAdd, nextSets };
}

/**
 * Distribute a muscle's weekly `totalSets` across its exercises round-robin, respecting a
 * per-exercise cap (spec §2: "round-robin, respecting a per-exercise hard cap of 6 sets").
 *
 * Exercises are filled one set at a time in caller order, first through the soft target and then,
 * only when required to preserve the weekly total, through the hard ceiling. Any exercise that has
 * reached the active ceiling is skipped;
 * because callers order exercises by priority (compounds first), the earlier index receives the
 * spare set on an uneven split (`7` across `3` → `[3, 2, 2]`). Four sets is the preferred soft
 * target, but it is not a ceiling: when the chosen blueprint has too few slots, the default
 * distribution continues up to the architectural hard cap of `6` (spec §2 `[1, 6]`) rather than
 * silently discarding the muscle's server-owned weekly target. Volume beyond
 * `exerciseCount × 6` is intentionally dropped; that overflow is the signal to add an exercise
 * slot (an orchestration concern, MEZ-14).
 *
 * // TODO: bias spare sets by stimulus-to-fatigue ratio rather than position once the exercise
 * // library carries that metadata.
 *
 * All inputs are sanitised to finite, non-negative integers; `exerciseCount ≤ 0` returns `[]`
 * (the division guard), and a `0` entry means the exercise receives no sets this week (trimming
 * empty slots is the orchestrator's concern). The result is an `exerciseCount`-length integer array.
 *
 * @param totalSets - the muscle's clamped weekly set target (from {@link computeNextMuscleSets})
 * @param exerciseCount - how many exercises share this muscle's volume this week
 * @param perExerciseCap - optional per-exercise ceiling; omitted/invalid values use the hard cap `6`
 * @returns per-exercise set counts, index-aligned to the caller's exercise order
 */
export function distributeSetsRoundRobin(
  totalSets: number,
  exerciseCount: number,
  perExerciseCap: number = PER_EXERCISE_HARD_CAP,
): number[] {
  const slots = Math.max(0, Math.floor(toFinite(exerciseCount)));
  if (slots === 0) return [];

  const cap = clamp(
    Math.floor(toFinite(perExerciseCap, PER_EXERCISE_HARD_CAP)),
    0,
    PER_EXERCISE_HARD_CAP,
  );
  const requested = Math.max(0, Math.floor(toFinite(totalSets)));
  // Capacity bound makes the loop total: never try to place more sets than the slots can hold.
  let remaining = Math.min(requested, slots * cap);

  const distribution = new Array<number>(slots).fill(0);
  let index = 0;
  const distributeThrough = (ceiling: number): void => {
    while (remaining > 0 && distribution.some((sets) => sets < ceiling)) {
      if (distribution[index] < ceiling) {
        distribution[index] += 1;
        remaining -= 1;
      }
      index = (index + 1) % slots;
    }
  };

  distributeThrough(Math.min(DEFAULT_PER_EXERCISE_SOFT_CAP, cap));
  distributeThrough(cap);

  return distribution;
}
