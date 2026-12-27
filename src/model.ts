import { library } from "./library";
// Upper bound on week controls allocated from a saved block.
export const MAX_BUILDING_PASSES = 52;
export type Exercise = (typeof library)[number];
export type Muscle = Exercise["muscleGroup"];
export type Equipment = Exercise["type"];
export const exercises: readonly Exercise[] = library;
export const muscles: Muscle[] = [
  ...new Set(library.map((x) => x.muscleGroup)),
];
export const equipment: Equipment[] = [...new Set(library.map((x) => x.type))];
const exercisesById = new Map<string, Exercise>(library.map((x) => [x.id, x]));
export function hasExercise(id: string): boolean {
  return exercisesById.has(id);
}
export function exercise(id: string): Exercise {
  const item = exercisesById.get(id);
  if (!item) throw new Error("Unknown exercise");
  return item;
}
export type Priority = "emphasize" | "grow" | "maintain" | "off";
export const accessories = [
  "bench",
  "incline_bench",
  "rack",
  "support",
  "pullup_bar",
  "dip_bars",
  "ab_wheel",
  "two_pulleys",
  "ankle_cuff",
  "pulldown_station",
  "row_station",
] as const;
export type Accessory = (typeof accessories)[number];
/** How much weekly work a plan starts from. See planning/levels.ts. */
export const volumeLevels = ["lean", "standard", "high"] as const;
export type VolumeLevel = (typeof volumeLevels)[number];
export interface TrainingDay {
  /** Monday = 0. Availability follows positions in the plan, not exercise ids. */
  weekday: number;
  minutes: number;
}
export interface Profile {
  splitStyle?: "focused" | "flexible";
  /** Absent on older plans. Explicit [] means no extra apparatus available. */
  accessories?: Accessory[];
  schedule?: TrainingDay[];
  keepOtherVolume?: boolean;
  /**
   * Absent on plans saved before volume levels, which keep their old numbers.
   * generatePlan always fills it in, so every new plan has one.
   */
  volume?: VolumeLevel;
  goal: "balanced" | "specialize" | "maintain";
  cutting: boolean;
  /** Off by default, even for older backups. Offers still need approval. */
  allowCutAdditions?: boolean;
  experience: "beginner" | "intermediate" | "advanced";
  days: number;
  minutes: number;
  equipment: Equipment[];
  excluded: string[];
  priorities: Record<Muscle, Priority>;
  recent: Partial<Record<Muscle, number>>;
  rir: number;
  buildingPasses: number;
}
export interface Slot {
  id: string;
  exerciseId: string;
  sets: number;
  increment?: number;
}
export interface Day {
  id: string;
  name: string;
  slots: Slot[];
}
export interface Plan {
  name: string;
  profile: Profile;
  days: Day[];
  reasons: string[];
  warnings: string[];
}
export function dayLimit(plan: Plan, day: Day): number {
  const index = plan.days.findIndex((d) => d.id === day.id);
  return plan.profile.schedule?.[index]?.minutes ?? plan.profile.minutes;
}
export interface Target {
  kg: number | null;
  reps: number;
  rir: number;
  sets: number;
  reason: string;
  tryExtra?: boolean;
}
export interface LoggedSet {
  kg: number;
  reps: number;
  rir: number | null;
  partial?: boolean;
  /** Paired work with unequal counts. reps is the smaller completed count. */
  sides?: { left: number; right: number };
  stop?: "effort" | "failure" | "interrupted" | "discomfort" | "unknown";
}
export type Recovery = "early" | "ready" | "sore";
export interface Feedback {
  workload?: "easy" | "right" | "hard";
  discomfort?: boolean;
  pump?: "low" | "good" | "high";
  recovery?: Recovery;
}
export interface Entry {
  slot: Slot;
  target: Target;
  sets: (LoggedSet | "skip" | null)[];
}
export interface Session {
  id: string;
  blockId: string;
  dayId: string;
  name: string;
  pass: number;
  deload: boolean;
  startedAt: number;
  finishedAt: number | null;
  index: number;
  restUntil: number | null;
  entries: Entry[];
  feedback: Partial<Record<Muscle, Feedback>>;
  recovery: Partial<Record<Muscle, Recovery>>;
}
export interface Offer {
  id: string;
  muscle: Muscle;
  slotId: string;
  delta: 1 | -1;
  reason: string;
}
export interface State {
  version: 1;
  plan: Plan;
  baseline: Plan;
  blockId: string;
  pass: number;
  buildingPasses: number;
  skipDeload: boolean;
  blockComplete: boolean;
  nextDayId: string;
  doneDayIds: string[];
  active: Session | null;
  /** Earlier sessions remain visible but cannot prescribe ordinary starting loads. */
  loadStart?: number;
  history: Session[];
  resolved: string[];
}
export interface SetupProps {
  initial?: Plan;
  /** Opens the equipment questions of the initial plan instead of its review. */
  equipment?: boolean;
  hasHistory?: boolean;
  onSave: (plan: Plan, reuseWeights?: boolean) => void;
  onCancel?: () => void;
  onRestore?: () => void;
}
export interface WorkoutProps {
  state: State;
  onChange: (session: Session) => void;
  onExit: () => void;
  onFinish: (session: Session) => void;
}
