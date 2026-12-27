import type { ExerciseLog, ExerciseTarget, PerformanceSignal } from './types';
import { clamp, isFiniteNumber, roundToIncrement, safeDivide, toFinite } from './safety';

/**
 * Desired weekly load climb for a fine-increment movement (~2.5%) — RP's "add a small amount of
 * weight each week" rule expressed as a ratio of the **logged** top-set weight, not of a stale
 * planned target.
 */
export const WEEKLY_LOAD_STEP_RATIO = 0.025;

/**
 * The largest single-week load jump the engine will take on a "met/improved" week (10% of the
 * anchor). A movement whose smallest loadable step exceeds this is *too coarse* for a weekly load
 * climb, so it falls back to classic double progression (add a rep instead).
 */
export const MAX_LOAD_JUMP_RATIO = 0.1;

/**
 * How far the logged top-set weight may drift from a positive planned target before the difference
 * counts as a genuine **re-anchor** (5%). Drives {@link LoadRepProgression.anchorAdjusted}, which is
 * what surfaces the "target adjusted" explanation to the lifter.
 */
export const ANCHOR_TOLERANCE_RATIO = 0.05;

/**
 * Typo guard: with a positive planned target, the logged top-set weight is clamped into
 * `[target / 2, target × 2]` before it becomes the anchor. A fat-fingered `800` against a planned
 * `50` therefore anchors at `100`, never at `800`.
 *
 * With `targetWeight === 0` (effort-first week 1) there is nothing to clamp against, so the logged
 * weight is trusted verbatim — discovering the load *is* the point of week 1.
 */
export const ANCHOR_CLAMP_RATIO = 2;

/** Regression back-off: retreat to 80% of the anchor before rebuilding. */
const REGRESSION_BACKOFF_RATIO = 0.8;

/** Inclusive validity bounds for a logged set (`docs/mezo-build-spec.md` §2). */
const MIN_LOGGED_REPS = 0;
const MAX_LOGGED_REPS = 50;
const MIN_LOGGED_RIR = 0;
const MAX_LOGGED_RIR = 10;

/** The week's target RIR is always inside RP's `[0, 5]` prescription band. */
const MIN_TARGET_RIR = 0;
const MAX_TARGET_RIR = 5;

/**
 * Why Axis A produced the target it produced — the deterministic reason code the API persists and
 * Cadence turns into prose. Never inferred from a diff of two targets.
 *
 * - `load_step` — the anchor climbed onto the next loadable increment (weekly climb, or the
 *   double-progression escape hatch when the lifter is already at `repHigh`).
 * - `rep_step` — the anchor held and one rep was added (bodyweight, no loadable increment, or a
 *   too-coarse increment falling back to classic double progression).
 * - `anchor_hold` — nothing progressed: the anchor held and the rep add was absorbed by `repHigh`
 *   because no load step was available (bodyweight/no-increment lifter sitting at the top of the
 *   rep range).
 * - `regression_backoff` — the top set fell below `repLow`, so the target retreats to 80% of the
 *   anchor at `repLow`.
 * - `target_held_no_log` — no usable log, so the planned target carries forward untouched.
 */
export type AxisAReasonCode =
  | 'load_step'
  | 'rep_step'
  | 'anchor_hold'
  | 'regression_backoff'
  | 'target_held_no_log';

/**
 * The Axis-A slice of next week's target for one exercise.
 *
 * Axis A deliberately owns only load, reps, the deterministic performance signal consumed by
 * Axis B, and the anchor provenance the explanation layer needs. Sets and RIR remain separate axes.
 */
export interface LoadRepProgression {
  /** Next week's working weight in kilograms (`0` for bodyweight). */
  readonly targetWeight: number;
  /** Next week's rep target, clamped into the exercise's rep range. */
  readonly targetReps: number;
  /** Deterministic signal derived from the logged top set for Axis B. */
  readonly performance: PerformanceSignal;
  /** Deterministic explanation of which Axis-A branch produced this target. */
  readonly reasonCode: AxisAReasonCode;
  /** The resolved (typo-clamped) weight this progression was computed from, in kilograms. */
  readonly anchorWeight: number;
  /**
   * `true` when the logged top set moved the anchor more than {@link ANCHOR_TOLERANCE_RATIO} away
   * from a **positive** planned target — the signal that surfaces a "target adjusted" card. Always
   * `false` when the planned target was `0` (week-1 discovery) or when no usable log existed.
   */
  readonly anchorAdjusted: boolean;
}

/**
 * Resolve the weight actually used on an exercise's top (first) working set.
 *
 * The top set is the single source of truth for "what the lifter really lifted": Axis A anchors
 * next week's progression on it and the deload override reduces from it. A missing log, an empty
 * log, or a non-finite/negative logged weight falls back to `fallbackWeight`.
 *
 * @param log - the exercise's completed log, or `undefined` when it was skipped
 * @param fallbackWeight - the weight to use when no usable top-set weight exists (typically the planned target)
 * @returns a finite, non-negative top-set weight in kilograms
 */
export function resolveLoggedTopSetWeight(
  log: ExerciseLog | undefined,
  fallbackWeight: number,
): number {
  const fallback = Math.max(0, toFinite(fallbackWeight));
  const topSet = log?.sets[0];
  if (topSet === undefined || !isFiniteNumber(topSet.weight) || topSet.weight < 0) {
    return fallback;
  }
  return topSet.weight;
}

/** The sanitised planned context Axis A reasons over. */
interface SanitisedTarget {
  readonly repLow: number;
  readonly repHigh: number;
  readonly heldReps: number;
  readonly plannedWeight: number;
  readonly targetRir: number;
  readonly increment: number;
  readonly isBodyweight: boolean;
}

/** The resolved progression anchor plus whether resolving it moved the planned target. */
interface ResolvedAnchor {
  readonly anchorWeight: number;
  readonly anchorAdjusted: boolean;
}

function sanitiseTarget(current: ExerciseTarget): SanitisedTarget {
  const repLow = Math.max(0, toFinite(current.repLow));
  const repHigh = Math.max(repLow, toFinite(current.repHigh, repLow));
  const isBodyweight = current.type === 'bodyweight';
  return {
    repLow,
    repHigh,
    heldReps: clamp(toFinite(current.targetReps, repLow), repLow, repHigh),
    plannedWeight: isBodyweight ? 0 : Math.max(0, toFinite(current.targetWeight)),
    targetRir: clamp(toFinite(current.targetRir), MIN_TARGET_RIR, MAX_TARGET_RIR),
    increment: Math.max(0, toFinite(current.loadIncrement)),
    isBodyweight,
  };
}

/**
 * Resolve the weight next week's target is computed from.
 *
 * Bodyweight movements carry no external load, so they anchor at `0`. Otherwise the **logged**
 * top-set weight wins over the planned target — that is the whole point of the re-anchor — clamped
 * into `[planned / 2, planned × 2]` whenever the planned target is positive so a mistyped log
 * cannot run away with the programme. A planned target of `0` (effort-first week 1) has nothing to
 * clamp against, so the logged weight is trusted verbatim and never counts as an adjustment.
 */
function resolveAnchor(
  target: SanitisedTarget,
  log: ExerciseLog,
  logIsUsable: boolean,
): ResolvedAnchor {
  if (target.isBodyweight) return { anchorWeight: 0, anchorAdjusted: false };
  if (!logIsUsable) return { anchorWeight: target.plannedWeight, anchorAdjusted: false };

  const loggedWeight = resolveLoggedTopSetWeight(log, target.plannedWeight);
  if (target.plannedWeight <= 0) {
    // Week-1 discovery: no planned target to clamp against, and finding the load is expected.
    return { anchorWeight: Math.max(0, loggedWeight), anchorAdjusted: false };
  }

  const anchorWeight = clamp(
    loggedWeight,
    target.plannedWeight / ANCHOR_CLAMP_RATIO,
    toFinite(target.plannedWeight * ANCHOR_CLAMP_RATIO, target.plannedWeight),
  );
  const drift = Math.abs(anchorWeight - target.plannedWeight);
  return {
    anchorWeight: Math.max(0, anchorWeight),
    anchorAdjusted: drift > target.plannedWeight * ANCHOR_TOLERANCE_RATIO,
  };
}

/**
 * Hold the anchor and add a rep — RP's progression path whenever load cannot move this week
 * (bodyweight, no loadable increment, or an increment too coarse to step).
 *
 * When the lifter is already at `repHigh` the `+1` is absorbed by the clamp, so nothing actually
 * progresses and the reason code degrades to `anchor_hold` rather than claiming a rep step.
 */
function holdAnchorWithRepStep(
  target: SanitisedTarget,
  anchor: ResolvedAnchor,
  topSetReps: number,
  performance: PerformanceSignal,
): LoadRepProgression {
  const steppedReps = clamp(topSetReps + 1, target.repLow, target.repHigh);
  const heldReps = clamp(topSetReps, target.repLow, target.repHigh);
  return {
    targetWeight: anchor.anchorWeight,
    targetReps: steppedReps,
    performance,
    reasonCode: steppedReps > heldReps ? 'rep_step' : 'anchor_hold',
    anchorWeight: anchor.anchorWeight,
    anchorAdjusted: anchor.anchorAdjusted,
  };
}

/**
 * Compute next week's Axis-A load and rep target from one exercise's logged top set.
 *
 * **The anchor, not the plan, drives progression.** The first logged working set is the top set;
 * its actual weight (typo-clamped into `[planned / 2, planned × 2]` when a positive target existed,
 * trusted verbatim in effort-first week 1) becomes the anchor. Progressing from a stale planned
 * target is what produced the "lifter benches 80, engine prescribes 52.5" class of bug.
 *
 * From the anchor:
 *
 * - **No usable log** → the planned target carries forward untouched (`target_held_no_log`,
 *   `regressed`).
 * - **Top set below `repLow`** → retreat to `80%` of the anchor rounded onto `loadIncrement`, reps
 *   reset to `repLow` (`regression_backoff`).
 * - **Top set at or above `repLow`** → RP's weekly climb: the target weight is
 *   `round(anchor × 1.025, loadIncrement)` (at least one increment) when that jump is within
 *   {@link MAX_LOAD_JUMP_RATIO} of the anchor, and reps hold at the logged top-set reps — the
 *   falling weekly RIR target is the effort driver (`load_step`). When the smallest loadable step
 *   is *too coarse* (a 2 kg dumbbell jump on a 12 kg anchor), classic double progression takes
 *   over: hold the anchor and add a rep (`rep_step`) until the lifter reaches `repHigh`, then take
 *   the coarse jump anyway and reset to `repLow` (`load_step`, the escape hatch). Bodyweight
 *   movements and movements with no loadable increment always rep-step, and degrade to
 *   `anchor_hold` once they are parked at `repHigh`.
 *
 * The performance signal keeps its established semantics: `improved` when the top set reached
 * `repHigh` at or below `targetRir`, `met` at or above `repLow`, `regressed` below `repLow` or on
 * an invalid log.
 *
 * Pure and total. Numeric inputs are sanitised before use: emitted weights are finite and
 * non-negative, emitted reps stay inside `[repLow, repHigh]`, unusable increments hold the anchor
 * instead of producing an invalid target, logged reps outside `[0, 50]` degrade to a regression,
 * and a logged RIR outside `[0, 10]` cannot qualify for `improved`.
 *
 * @param current - this week's planned exercise target
 * @param log - this week's completed exercise log, with the top set first
 * @returns next week's Axis-A target slice, its reason code and anchor provenance, plus the Axis-B performance signal
 */
export function computeNextLoadAndReps(
  current: ExerciseTarget,
  log: ExerciseLog,
): LoadRepProgression {
  const target = sanitiseTarget(current);
  const topSet = log.sets[0];

  const hasValidTopSetReps =
    topSet !== undefined &&
    isFiniteNumber(topSet.reps) &&
    Number.isInteger(topSet.reps) &&
    topSet.reps >= MIN_LOGGED_REPS &&
    topSet.reps <= MAX_LOGGED_REPS;
  const topSetReps = hasValidTopSetReps ? topSet.reps : 0;

  const hasValidTopSetRir =
    topSet !== undefined &&
    isFiniteNumber(topSet.rir) &&
    Number.isInteger(topSet.rir) &&
    topSet.rir >= MIN_LOGGED_RIR &&
    topSet.rir <= MAX_LOGGED_RIR;
  // An invalid RIR can never satisfy `≤ targetRir`, so it can never qualify as `improved`.
  const topSetRir = hasValidTopSetRir ? topSet.rir : Number.POSITIVE_INFINITY;

  const anchor = resolveAnchor(target, log, hasValidTopSetReps);

  // ── Branch 1: no usable log — hold the planned target exactly as it stands. ──────────────
  if (!hasValidTopSetReps) {
    return {
      targetWeight: target.plannedWeight,
      targetReps: target.heldReps,
      performance: 'regressed',
      reasonCode: 'target_held_no_log',
      anchorWeight: anchor.anchorWeight,
      anchorAdjusted: anchor.anchorAdjusted,
    };
  }

  // ── Branch 2: genuine regression — back off from the anchor, rebuild from repLow. ────────
  if (topSetReps < target.repLow) {
    const reduced = roundToIncrement(
      toFinite(anchor.anchorWeight * REGRESSION_BACKOFF_RATIO),
      target.increment,
    );
    return {
      targetWeight: Math.max(0, toFinite(reduced)),
      targetReps: target.repLow,
      performance: 'regressed',
      reasonCode: 'regression_backoff',
      anchorWeight: anchor.anchorWeight,
      anchorAdjusted: anchor.anchorAdjusted,
    };
  }

  const performance: PerformanceSignal =
    topSetReps >= target.repHigh && topSetRir <= target.targetRir ? 'improved' : 'met';

  // ── Branch 3: met/improved with no loadable step — classic rep progression. ──────────────
  if (target.isBodyweight || target.increment <= 0 || anchor.anchorWeight <= 0) {
    return holdAnchorWithRepStep(target, anchor, topSetReps, performance);
  }

  // ── Branch 4: met/improved, loaded — RP's weekly climb from the anchor. ──────────────────
  const desired = toFinite(anchor.anchorWeight * (1 + WEEKLY_LOAD_STEP_RATIO));
  const rounded = roundToIncrement(desired, target.increment);
  const stepped =
    rounded > anchor.anchorWeight ? rounded : toFinite(anchor.anchorWeight + target.increment);
  if (!isFiniteNumber(stepped) || stepped <= anchor.anchorWeight) {
    // The increment cannot produce a usable heavier weight (e.g. it overflows): hold and rep-step.
    return holdAnchorWithRepStep(target, anchor, topSetReps, performance);
  }

  const jumpRatio = safeDivide(
    stepped - anchor.anchorWeight,
    anchor.anchorWeight,
    Number.POSITIVE_INFINITY,
  );

  if (jumpRatio <= MAX_LOAD_JUMP_RATIO) {
    // Fine increment: take the weekly climb and hold reps — the RIR ramp supplies the extra effort.
    return {
      targetWeight: stepped,
      targetReps: clamp(topSetReps, target.repLow, target.repHigh),
      performance,
      reasonCode: 'load_step',
      anchorWeight: anchor.anchorWeight,
      anchorAdjusted: anchor.anchorAdjusted,
    };
  }

  if (topSetReps < target.repHigh) {
    // Too coarse to step this week: classic double progression adds a rep instead.
    return holdAnchorWithRepStep(target, anchor, topSetReps, performance);
  }

  // Double-progression escape hatch: already at repHigh, so take the coarse jump and reset reps.
  return {
    targetWeight: stepped,
    targetReps: target.repLow,
    performance,
    reasonCode: 'load_step',
    anchorWeight: anchor.anchorWeight,
    anchorAdjusted: anchor.anchorAdjusted,
  };
}
