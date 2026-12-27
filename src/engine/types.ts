/**
 * Pure domain types for the `@mezo/progression` engine — the contract every progression module
 * (Axes A/B/C, deload, week-1 seeding, the warm-up ramp, `computeNextWeek`) consumes and produces.
 *
 * These shapes **mirror** the persisted models in `packages/db/prisma/schema.prisma` and the
 * enums in `@mezo/shared`, but the engine **imports nothing** (root `CLAUDE.md`: "the engine
 * depends on nothing"), so the enums are re-declared here as plain string-literal unions.
 * Because the literals are identical, values typed by `@mezo/shared` or read from Prisma are
 * structurally assignable to these types at the API boundary — no conversion needed.
 *
 * Reference: `docs/RP-ENGINE.md` and `docs/mezo-build-spec.md` §2.
 */

/** A trainable muscle group. Mirrors `MuscleGroup` in `@mezo/shared` / Prisma. */
export type MuscleGroup =
  | 'chest'
  | 'back'
  | 'side_delts'
  | 'rear_delts'
  | 'front_delts'
  | 'biceps'
  | 'triceps'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves'
  | 'abs'
  | 'traps'
  | 'forearms';

/**
 * Equipment type of an exercise. Drives Axis A's `loadIncrement` semantics — e.g. `bodyweight`
 * has no external load step, so it progresses on reps only. Mirrors `ExerciseType`.
 */
export type ExerciseType = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight';

/** Joint / connective-tissue soreness reported for an exercise block. An Axis-B recovery input. Mirrors `JointSoreness`. */
export type JointSoreness = 'none' | 'low' | 'high';

/** Subjective pump quality during the working sets. An Axis-B stimulus input. Mirrors `MusclePump`. */
export type MusclePump = 'poor' | 'good' | 'insane';

/** Recovery state of a muscle at its next exposure. An Axis-B recovery input. Mirrors `MuscleSoreness`. */
export type MuscleSoreness = 'recovered_early' | 'recovered_on_time' | 'still_sore';

/** Whether a week is an accumulation week or the mesocycle's deload week. Mirrors `WeekPhase`. */
export type WeekPhase = 'accumulation' | 'deload';

/** Lifter experience level. Nudges week-1 starting sets and shifts the RIR ramp. Mirrors `TrainingExperience`. */
export type TrainingExperience = 'beginner' | 'intermediate' | 'advanced';

/**
 * Deterministic performance signal for one exercise or muscle, derived from `SetLog` actuals
 * versus the week's target (never from the LLM):
 *
 * - `improved` — the top set met or exceeded `repHigh` at ≤ `targetRir`.
 * - `met` — the top set reached `repLow` but did not qualify for a load increase; the next rep
 *   target caps at `repHigh`, including when logged reps exceeded the range at a higher RIR.
 * - `regressed` — reps fell below `repLow` or the logged rep count was invalid.
 *
 * Consumed by Axis A (load/rep) and Axis B (volume). The derivation itself lands in MEZ-9/MEZ-10.
 */
export type PerformanceSignal = 'improved' | 'met' | 'regressed';

/**
 * Per-muscle weekly volume landmarks (working sets) — the static floor/ceiling table Axis B
 * ramps between. Invariant: `mv ≤ mev ≤ mav ≤ mrv`. Mirrors the `VolumeLandmark` table seeded
 * in Phase 1.
 */
export interface VolumeLandmark {
  /** The muscle these landmarks describe. */
  readonly muscleGroup: MuscleGroup;
  /** Maintenance Volume — sets that merely maintain the muscle; the deload volume target. */
  readonly mv: number;
  /** Minimum Effective Volume — week-1 starting sets and the accumulation floor. */
  readonly mev: number;
  /** Maximum Adaptive Volume — the upper bound used when seeding week-1 sets. */
  readonly mav: number;
  /** Maximum Recoverable Volume — the accumulation ceiling; never exceeded. */
  readonly mrv: number;
}

/** Actuals for one logged working set. Mirrors `SetLog`. */
export interface SetLog {
  /** Zero-based position of this set within its exercise block. */
  readonly setIndex: number;
  /** Reps actually completed. */
  readonly reps: number;
  /** Reps-in-reserve the lifter reported for this set. */
  readonly rir: number;
  /** Working weight used, in kilograms (`0` for bodyweight). */
  readonly weight: number;
}

/**
 * Actuals plus subjective recovery markers for one exercise block in a completed session. The
 * engine reads the markers and per-set actuals deterministically; LLM prose is never parsed into
 * these. Mirrors `ExerciseLog` together with its `SetLog[]`.
 */
export interface ExerciseLog {
  /** The `ExerciseLibrary` id this block logged. */
  readonly exerciseId: string;
  /** Joint soreness reported for the block. */
  readonly jointSoreness: JointSoreness;
  /** Pump quality reported for the block. */
  readonly musclePump: MusclePump;
  /** Recovery state reported at the next exposure. */
  readonly muscleSoreness: MuscleSoreness;
  /** Optional structured workload/fatigue rating, where `5` means excessive workload. */
  readonly workloadRating?: number;
  /** The logged working sets, in order. */
  readonly sets: readonly SetLog[];
}

/**
 * One planned exercise target for a session — a denormalised view of `SessionExercise` joined
 * with the `ExerciseLibrary` fields the axes need (`type`, `loadIncrement`). Carrying those means
 * Axis A can compute next week's weight as a pure function of a single `ExerciseTarget`.
 */
export interface ExerciseTarget {
  /** Stable generated blueprint-slot id carried through every materialised week. */
  readonly slotId: string;
  /** The `ExerciseLibrary` id. */
  readonly exerciseId: string;
  /** Muscle this exercise's volume counts toward (denormalised for per-muscle Axis B). */
  readonly muscleGroup: MuscleGroup;
  /** Equipment type, used by Axis A to interpret `loadIncrement`. */
  readonly type: ExerciseType;
  /**
   * Planned working sets for this exercise this week (per-exercise hard cap is 6). Warm-up sets are
   * guidance only ({@link computeWarmupRamp}) and are never counted here.
   */
  readonly targetSets: number;
  /** Lower bound of the rep range. */
  readonly repLow: number;
  /** Upper bound of the rep range. */
  readonly repHigh: number;
  /** Planned reps for this week, within `[repLow, repHigh]`. */
  readonly targetReps: number;
  /**
   * Planned working weight in kilograms (`≥ 0`). `0` means "blank — find your load": bodyweight
   * movements, or an effort-first week-1 exercise with no seed. Axis A re-anchors from the logged
   * top set either way, so a blank target is a valid, self-correcting plan.
   */
  readonly targetWeight: number;
  /** Planned reps-in-reserve for this week, within `[0, 5]`. */
  readonly targetRir: number;
  /** Axis-A load step in kilograms (`0` for bodyweight). */
  readonly loadIncrement: number;
  /** `true` if the exercise is unilateral (volume counts double per side). */
  readonly isUnilateral: boolean;
}

/**
 * Per-muscle feedback rolled up from a week's `ExerciseLog`s — the input to Axis B's
 * set-progression decision matrix. The soreness/pump signals come from the logs; `performance`
 * is derived deterministically from `SetLog` versus target (see {@link PerformanceSignal}).
 */
export interface MuscleFeedback {
  /** The muscle this feedback aggregates. */
  readonly muscleGroup: MuscleGroup;
  /** Working sets performed for this muscle in the week just completed. */
  readonly currentSets: number;
  /** Joint soreness signal for the muscle. */
  readonly jointSoreness: JointSoreness;
  /** Pump quality signal for the muscle. */
  readonly musclePump: MusclePump;
  /** Recovery state for the muscle at its next exposure. */
  readonly muscleSoreness: MuscleSoreness;
  /**
   * Optional structured workload/fatigue rating for the muscle, where `5` means excessive workload
   * ("too much"). Axis B never *adds* sets to a muscle that reported excessive workload.
   */
  readonly workloadRating?: number;
  /** Deterministic performance signal for the muscle (`improved` / `met` / `regressed`). */
  readonly performance: PerformanceSignal;
}

/**
 * Feedback captured after one chronological muscle-group workout.
 *
 * RP confirms that future volume is adjusted continuously from per-workout feedback, but does not
 * publish its proprietary fold formula. Mezo transparently folds these exposures in
 * {@link exposureIndex} order through the settled Axis-B matrix while keeping actual weekly-set
 * counting separate.
 */
export interface MuscleExposureFeedback {
  /** Stable zero-based chronological order of this muscle's workout within the completed week. */
  readonly exposureIndex: number;
  /** The muscle this workout trained. */
  readonly muscleGroup: MuscleGroup;
  /** Joint soreness signal collected after this workout. */
  readonly jointSoreness: JointSoreness;
  /** Pump-quality signal collected after this workout. */
  readonly musclePump: MusclePump;
  /** Recovery state collected for this muscle-group workout. */
  readonly muscleSoreness: MuscleSoreness;
  /** Optional structured workload/fatigue rating, where `5` means excessive workload. */
  readonly workloadRating?: number;
  /** Deterministic performance signal derived from this workout's set actuals versus target. */
  readonly performance: PerformanceSignal;
}

/**
 * Target RIR per week, keyed by 1-based week number. Mirrors `WorkoutMesocycle.rirSchedule`
 * (stored as JSON, e.g. `{ "1": 3, "2": 2, "3": 1, "4": 0, "5": 5 }`). The engine clamps the
 * values it reads to `[0, 5]`.
 */
export type RirSchedule = Readonly<Record<number, number>>;

/**
 * The mesocycle shape the engine needs to plan a week: how many weeks total, how many lead as
 * accumulation (the remaining tail is deload), and the RIR ramp. Mirrors the engine-relevant
 * fields of `WorkoutMesocycle`. The locked Mezo default is 4 accumulation + 1 deload = 5 weeks.
 */
export interface MesocycleSchedule {
  /** Total weeks in the mesocycle (default `5`). */
  readonly durationWeeks: number;
  /** Leading accumulation weeks; weeks beyond these are deload (default `4`). */
  readonly accumulationWeeks: number;
  /** Target RIR by 1-based week number. */
  readonly rirSchedule: RirSchedule;
}

/**
 * The materialised plan for one upcoming week — the output shape of the top-level
 * `computeNextWeek(...)` (which arrives in a later Phase 2 ticket). The API layer writes each
 * entry of `exercises` into a concrete `SessionExercise` row; targets are never computed live by
 * the LLM.
 */
export interface WeekPlan {
  /** 1-based week number this plan materialises. */
  readonly weekNumber: number;
  /** Whether this week is accumulation or deload. */
  readonly phase: WeekPhase;
  /** The global target RIR for the week (from the RIR ramp; deload resets it upward). */
  readonly targetRir: number;
  /** Planned exercise targets for every session in the week. */
  readonly exercises: readonly ExerciseTarget[];
}

/** Source type normalized into a durable Mezo Builder blueprint. */
export type MezoPlanSource = 'template' | 'custom';

/** Reviewed template keys supported by the transport-neutral Mezo Builder. */
export type MezoSplitTemplate =
  | 'full_body_3day'
  | 'upper_lower_4day'
  | 'upper_lower_ppl_5day'
  | 'ppl_6day';

/**
 * User-facing muscle priority selected during Mezo Builder onboarding. Mirrors RP's three
 * published muscle-emphasis levels without importing an API or persistence enum.
 */
export type MuscleEmphasis = 'maintain' | 'grow' | 'emphasize';

/** How the persistence/orchestration layer should progress one trained muscle after week 1. */
export type BuilderVolumeProgression = 'maintain' | 'axis_b';

/** Exactly one selected emphasis for a muscle trained by the generated blueprint. */
export interface MezoBuilderMuscleSelection {
  /** Muscle trained by the plan. */
  readonly muscleGroup: MuscleGroup;
  /** The user's selected muscle priority. */
  readonly emphasis: MuscleEmphasis;
}

/**
 * Exercise-library fields needed by the pure builder. The API layer denormalises selected library
 * rows into these transport-neutral values before calling the generator.
 */
export interface MezoBuilderExercise {
  /** Stable `ExerciseLibrary` id. */
  readonly exerciseId: string;
  /** Display name retained for plan summaries and mobile clients. */
  readonly name: string;
  /** Muscle whose slot this exercise can fill. */
  readonly muscleGroup: MuscleGroup;
  /** Equipment type used by the builder constraint filter and Axis A. */
  readonly type: ExerciseType;
  /** Whether onboarding captures a current-lift anchor for this movement. */
  readonly isCompound: boolean;
  /** Lower bound of the default rep range. */
  readonly repLow: number;
  /** Upper bound of the default rep range. */
  readonly repHigh: number;
  /** Loadable Axis-A step in kilograms (`0` for bodyweight). */
  readonly loadIncrement: number;
  /** Whether logged sets count once per side for Axis B volume. */
  readonly isUnilateral: boolean;
  /** Optional compound reference used to seed an accessory's week-1 starting weight. */
  readonly referenceExerciseId?: string;
  /** Optional multiplier applied to the reference exercise's captured current lift. */
  readonly referenceRatio?: number;
  /**
   * Optional SFR-lite intelligence metadata (RP Intelligence V1). Absent fields fall back to
   * {@link NEUTRAL_EXERCISE_PROFILE}. Read by the substitution ranker and the builder's
   * `high_joint_stress_stack` check; never snapshotted into blueprint slots (see
   * {@link MezoBuilderExerciseSlot}).
   */
  readonly intelligence?: Partial<ExerciseIntelligenceProfile>;
}

/** A captured onboarding lift for one selected compound exercise. */
export interface MezoBuilderCompoundLiftAnchor {
  /** Stable selected compound exercise id. */
  readonly exerciseId: string;
  /** Current working weight in kilograms (`0` for bodyweight). */
  readonly weightKg: number;
}

/** Transport-neutral, already-parsed selections consumed by the pure Mezo Builder generator. */
export interface MezoBuilderInput {
  /** Starter split whose stable ordered day identities should be materialised. */
  readonly splitTemplate: MezoSplitTemplate;
  /** Exactly one emphasis for every muscle the user chose to train. */
  readonly muscleSelections: readonly MezoBuilderMuscleSelection[];
  /** User-selected library exercises eligible for slot assignment before constraints are applied. */
  readonly selectedExercises: readonly MezoBuilderExercise[];
  /** Landmarks for the selected muscles; the builder reads `MV`, `MEV`, and `MRV`. */
  readonly volumeLandmarks: readonly VolumeLandmark[];
  /** Equipment types available to the lifter. Applied before slot assignment. */
  readonly availableEquipment: readonly ExerciseType[];
  /** Explicit equipment/injury limitation ids. Applied before slot assignment. */
  readonly excludedExerciseIds: readonly string[];
  /** Captured current lifts for selected compounds only; accessories seed by reference ratio. */
  readonly compoundLiftAnchors: readonly MezoBuilderCompoundLiftAnchor[];
}

/** One trained muscle's durable starting-volume and progression policy. */
export interface MezoBuilderMuscleBlueprint extends MezoBuilderMuscleSelection {
  /** Baseline week-1 seed: `MV` maintain, `MEV` grow, `MEV+1` (MAV-clamped) emphasize. */
  readonly startingSets: number;
  /** Meso ceiling: `MV` for maintain, otherwise `MRV`. */
  readonly maxSets: number;
  /** Maintain muscles hold at `MV`; grow/emphasize muscles reuse Axis B. */
  readonly volumeProgression: BuilderVolumeProgression;
}

/**
 * One stable exercise assignment inside an ordered training day. SFR-lite `intelligence` is
 * deliberately omitted: slots are durable plan structure snapshotted into persistence, whereas SFR
 * metadata is a live read-model recommendation surface served separately from the exercise library.
 */
export interface MezoBuilderExerciseSlot extends Omit<MezoBuilderExercise, 'intelligence'> {
  /** Stable slot id reusable by persistence and mobile clients, unique within the blueprint. */
  readonly slotId: string;
  /** Zero-based cursor order inside the day. */
  readonly orderIndex: number;
}

/** One stable ordered training day in the generated blueprint. */
export interface MezoBuilderTrainingDay {
  /** Stable template day id independent of calendar dates. */
  readonly dayId: string;
  /** Human-readable day label. */
  readonly label: string;
  /** Zero-based completion order inside the repeating split. */
  readonly orderInWeek: number;
  /** Deterministically ordered exercise assignments for this day. */
  readonly exerciseSlots: readonly MezoBuilderExerciseSlot[];
}

/** Equipment and movement constraints persisted into the generated blueprint. */
export interface MezoBuilderConstraints {
  /** Canonically ordered equipment types available during generation. */
  readonly availableEquipment: readonly ExerciseType[];
  /** Canonically ordered explicit movement exclusions. */
  readonly excludedExerciseIds: readonly string[];
}

/**
 * Durable deterministic Mezo Builder output. Persistence and API tickets may store/materialise this
 * blueprint, but they must not recompute it with transport-, clock-, randomness-, or LLM-dependent
 * behavior.
 */
export interface MezoBuilderBlueprint {
  /** Whether this blueprint was normalized from a reviewed template or a custom plan. */
  readonly planSource: MezoPlanSource;
  /** Reviewed template key when {@link planSource} is `template`; absent for custom plans. */
  readonly splitTemplate?: MezoSplitTemplate;
  /** Locked MVP schedule metadata consumed by later week materialisation. */
  readonly schedule: MesocycleSchedule;
  /** Canonically ordered per-muscle emphasis and volume policy. */
  readonly muscles: readonly MezoBuilderMuscleBlueprint[];
  /** Stable left-to-right split order with deterministic slot assignments. */
  readonly trainingDays: readonly MezoBuilderTrainingDay[];
  /** Constraints used before slot assignment. */
  readonly constraints: MezoBuilderConstraints;
  /** Captured compound lifts retained for week-1 seeding/materialisation. */
  readonly compoundLiftAnchors: readonly MezoBuilderCompoundLiftAnchor[];
}

/** Severity of a deterministic custom-plan validation finding. Mirrors RP Intelligence V1 scope. */
export type MezoBuilderIssueSeverity =
  /** Plan cannot be materialised until resolved. */
  | 'blocker'
  /** Plan can be materialised, but the user should review the risk. */
  | 'warning'
  /** Helpful coaching note; never blocks materialisation. */
  | 'info';

/**
 * Stable machine-readable validation codes emitted for a custom plan draft. The set is the RP
 * Intelligence V1 minimum from `docs/RP-INTELLIGENCE-V1-SCOPE.md`; `high_joint_stress_stack` is a
 * reserved hook that activates once SFR-lite joint-stress metadata lands.
 */
export type MezoBuilderIssueCode =
  | 'invalid_schedule'
  | 'empty_training_day'
  | 'empty_muscle_selection'
  | 'missing_muscle_landmark'
  | 'untrained_priority_muscle'
  | 'no_available_exercise'
  | 'duplicate_slot_identity'
  | 'unsupported_exercise_for_equipment'
  | 'weekly_sets_below_mv'
  | 'weekly_sets_below_mev'
  | 'weekly_sets_above_mrv'
  | 'excessive_same_muscle_frequency'
  | 'insufficient_same_muscle_frequency'
  | 'high_joint_stress_stack';

/**
 * One structured, machine-readable validation finding for a custom plan draft. Boundary layers map
 * these to UI states and future agent explanations; the engine never throws vague errors for the
 * documented validation domain.
 */
export interface MezoBuilderValidationIssue {
  /** Stable issue category. */
  readonly code: MezoBuilderIssueCode;
  /** Whether the issue blocks materialisation, warns, or merely informs. */
  readonly severity: MezoBuilderIssueSeverity;
  /** Human-readable detail for logs, UI, and agent context. */
  readonly message: string;
  /** Muscle the issue concerns, when muscle-scoped. */
  readonly muscleGroup?: MuscleGroup;
  /** Training day the issue concerns, when day-scoped. */
  readonly dayId?: string;
  /** Normalized slot id the issue concerns, when slot-scoped. */
  readonly slotId?: string;
}

/** One ordered exercise slot in a user-authored custom plan draft. */
export interface MezoBuilderCustomSlotInput {
  /** Stable client draft key that anchors slot identity across reorder and substitution. */
  readonly draftKey: string;
  /** Muscle this slot's volume counts toward. */
  readonly muscleGroup: MuscleGroup;
  /** Selected library exercise that fills this slot. */
  readonly exerciseId: string;
  /** Client-intended order inside the day; normalized to a contiguous `orderIndex`. */
  readonly order: number;
  /** Optional advisory slot label; the durable slot label is the exercise name in V1. */
  readonly label?: string;
}

/** One ordered training day in a user-authored custom plan draft. */
export interface MezoBuilderCustomDayInput {
  /** Stable client day id preserved into the blueprint for cursor, history, and agent reads. */
  readonly dayId: string;
  /** Human-readable day label. */
  readonly label: string;
  /** Client-intended order inside the week; normalized to a contiguous `orderInWeek`. */
  readonly order: number;
  /** Ordered exercise slots, including repeated same-muscle slots. */
  readonly slots: readonly MezoBuilderCustomSlotInput[];
}

/** Mesocycle duration for a custom plan; V1 supports `4-8` total weeks with one final deload. */
export interface MezoBuilderCustomScheduleInput {
  /** Total weeks in the mesocycle (`4-8`). */
  readonly durationWeeks: number;
  /** Leading accumulation weeks; V1 requires `durationWeeks - 1` (exactly one final deload). */
  readonly accumulationWeeks: number;
}

/**
 * Transport-neutral, already-parsed user-authored custom plan draft consumed by the pure custom
 * builder. Arbitrary ordered days and slots normalize into the same {@link MezoBuilderBlueprint}
 * shape as templates.
 */
export interface MezoBuilderCustomPlanInput {
  /** Requested mesocycle duration; normalized into a full {@link MesocycleSchedule}. */
  readonly schedule: MezoBuilderCustomScheduleInput;
  /** Ordered training days; rest days are implied by omission (no calendar pinning in V1). */
  readonly trainingDays: readonly MezoBuilderCustomDayInput[];
  /** Exactly one emphasis for every muscle the plan trains. */
  readonly muscleSelections: readonly MezoBuilderMuscleSelection[];
  /** User-selected library exercises referenced by slots. */
  readonly selectedExercises: readonly MezoBuilderExercise[];
  /** Landmarks for the selected muscles; the builder reads `MV`, `MEV`, and `MRV`. */
  readonly volumeLandmarks: readonly VolumeLandmark[];
  /** Equipment types available to the lifter. */
  readonly availableEquipment: readonly ExerciseType[];
  /** Explicit equipment/injury limitation ids. */
  readonly excludedExerciseIds: readonly string[];
  /** Captured current lifts for selected compounds only. */
  readonly compoundLiftAnchors: readonly MezoBuilderCompoundLiftAnchor[];
}

/**
 * Result of validating and normalizing a custom plan draft. A draft with any `blocker` issue is
 * `rejected` and never materialised; an otherwise-valid draft is `ready` and carries the durable
 * blueprint plus any remaining `warning`/`info` issues.
 */
export type CustomPlanBuildResult =
  | {
      readonly status: 'rejected';
      readonly issues: readonly MezoBuilderValidationIssue[];
    }
  | {
      readonly status: 'ready';
      readonly blueprint: MezoBuilderBlueprint;
      readonly issues: readonly MezoBuilderValidationIssue[];
    };

// ---------------------------------------------------------------------------
// RP Intelligence V1 — SFR-lite exercise intelligence & substitutions
// ---------------------------------------------------------------------------

/**
 * Ordinal SFR-lite scale (`docs/RP-INTELLIGENCE-V1-SCOPE.md`). Mirrors the `IntelligenceTier` Prisma
 * enum. A simple deterministic ranking input, never a proprietary RP score.
 */
export type IntelligenceTier = 'low' | 'medium' | 'high';

/**
 * SFR-lite intelligence metadata for one exercise. `stimulusBias`/`fatigueCost` are integers in
 * `[1, 5]` (higher stimulus is better; higher fatigue is worse). `substitutionGroup` keys movements
 * that can replace one another for the same goal. Any missing field falls back to the neutral
 * profile, so an exercise with no curated metadata still ranks deterministically.
 */
export interface ExerciseIntelligenceProfile {
  /** Stimulus-to-fatigue ranking tier. */
  readonly sfrTier: IntelligenceTier;
  /** Target-muscle stimulus quality, integer `[1, 5]` (higher is better). */
  readonly stimulusBias: number;
  /** Systemic/local fatigue cost, integer `[1, 5]` (higher is worse). */
  readonly fatigueCost: number;
  /** Joint / connective-tissue stress tier, used for substitutions and safety bias. */
  readonly jointStressTier: IntelligenceTier;
  /** Setup/learning complexity tier, used only as a tie-breaker. */
  readonly setupComplexity: IntelligenceTier;
  /** Stable identifier grouping interchangeable movements; absent means "no explicit group". */
  readonly substitutionGroup?: string;
}

/**
 * Why a substitution is being requested — the contextual cause that biases ranking. Mirrors the RP
 * Intelligence V1 substitution reason codes. Pain and high joint stress bias away from high
 * joint-stress alternatives; fatigue/underperformance bias toward lower-fatigue alternatives.
 */
export type SubstitutionTrigger =
  | 'pain'
  | 'equipment_unavailable'
  | 'high_joint_stress'
  | 'poor_fit'
  | 'underperformance'
  | 'fatigue_management'
  | 'exercise_unavailable';

/**
 * Why a candidate is recommended — the per-candidate explanation returned to the UI and a future AI
 * agent. Output reasons, distinct from the input {@link SubstitutionTrigger}.
 */
export type ExerciseRecommendationReason =
  | 'same_muscle_substitution'
  | 'substitution_group_match'
  | 'equipment_available'
  | 'joint_friendly'
  | 'better_sfr'
  | 'lower_fatigue';

/**
 * Deterministic substitution request. The ranker keeps candidates that train the same muscle as
 * `original`, honours `availableEquipment` and `excludedExerciseIds`, and orders the rest by SFR-lite
 * score with `reason` biasing the weights. Profiles are optional on every exercise (neutral
 * fallback).
 */
export interface ExerciseSubstitutionRequest {
  /** The exercise being replaced; defines the target muscle and the comparison baseline. */
  readonly original: MezoBuilderExercise;
  /** Replacement pool (typically the muscle's exercises, or the whole library). */
  readonly candidates: readonly MezoBuilderExercise[];
  /** Equipment available to the lifter; empty/omitted means "no equipment filter". */
  readonly availableEquipment?: readonly ExerciseType[];
  /** Explicit movement exclusions removed before ranking. */
  readonly excludedExerciseIds?: readonly string[];
  /** Optional cause biasing the ranking weights. */
  readonly reason?: SubstitutionTrigger;
}

/** One ranked replacement candidate with its resolved profile, explanation reasons, and score. */
export interface ExerciseSubstitutionCandidate {
  /** Candidate `ExerciseLibrary` id. */
  readonly exerciseId: string;
  /** Candidate display name. */
  readonly name: string;
  /** Muscle the candidate trains (always equal to the request's target muscle). */
  readonly muscleGroup: MuscleGroup;
  /** Candidate equipment type. */
  readonly type: ExerciseType;
  /** Resolved SFR-lite profile (neutral-filled). */
  readonly profile: ExerciseIntelligenceProfile;
  /** Deterministically ordered explanation reasons (never empty). */
  readonly reasons: readonly ExerciseRecommendationReason[];
  /** Deterministic ranking score; higher ranks earlier. Exposed for transparency only. */
  readonly score: number;
}

/** Deterministic substitution result: the target muscle plus ordered ranked candidates. */
export interface ExerciseSubstitutionResult {
  /** The exercise that was replaced. */
  readonly originalExerciseId: string;
  /** The target muscle every candidate trains. */
  readonly muscleGroup: MuscleGroup;
  /** The request cause, echoed back for UI/agent context. */
  readonly reason?: SubstitutionTrigger;
  /** Candidates ordered best-first; empty when nothing compatible remains. */
  readonly candidates: readonly ExerciseSubstitutionCandidate[];
}
