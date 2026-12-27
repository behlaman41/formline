// Synthetic lifters driven only through the public production API.
// Nothing here describes a real person. States are deep-frozen before every
// transition, so any in-place mutation by production code throws.
import {
  exercise,
  equipment,
  muscles,
  type Day,
  type Entry,
  type Feedback,
  type LoggedSet,
  type Muscle,
  type Offer,
  type Plan,
  type Priority,
  type Profile,
  type Recovery,
  type Session,
  type State,
} from "../model";
import { decide, finish, fresh, start } from "../session";
import { canApply, volumeOffers } from "../progression";

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const T0 = Date.UTC(2030, 0, 7, 9);

export function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

export const copy = <T>(value: T): T => structuredClone(value);

export function profile(
  overrides: Partial<Profile> = {},
  priorities: Partial<Record<Muscle, Priority>> = {},
): Profile {
  return {
    goal: "balanced",
    cutting: false,
    experience: "intermediate",
    days: 2,
    minutes: 90,
    equipment: [...equipment],
    excluded: [],
    recent: {},
    rir: 2,
    buildingPasses: 4,
    ...overrides,
    priorities: {
      ...(Object.fromEntries(muscles.map((m) => [m, "off"])) as Record<
        Muscle,
        Priority
      >),
      ...priorities,
    },
  };
}

/** `days` maps a day id to [exercise id, sets] pairs. Slot id = day/exercise. */
export function handPlan(
  days: Record<string, [string, number][]>,
  overrides: Partial<Profile> = {},
  priority: Priority = "grow",
): Plan {
  const built: Day[] = Object.entries(days).map(([id, slots]) => ({
    id,
    name: `Day ${id}`,
    slots: slots.map(([exerciseId, sets]) => ({
      id: `${id}/${exerciseId}`,
      exerciseId,
      sets,
    })),
  }));
  const priorities: Partial<Record<Muscle, Priority>> = {};
  for (const day of built)
    for (const slot of day.slots)
      priorities[exercise(slot.exerciseId).muscleGroup] = priority;
  return {
    name: "Synthetic",
    profile: profile({ days: built.length, ...overrides }, priorities),
    days: built,
    reasons: [],
    warnings: [],
  };
}

/** Two days, four muscles, each trained once a pass. */
export const twoDay = (overrides: Partial<Profile> = {}) =>
  handPlan(
    {
      A: [
        ["barbell-bench-press", 3],
        ["barbell-row", 3],
      ],
      B: [
        ["back-squat", 3],
        ["lying-leg-curl", 3],
      ],
    },
    overrides,
  );

export const BENCH = "A/barbell-bench-press";
export const SQUAT = "B/back-squat";

export const begin = (plan: Plan, now = T0): State =>
  freeze(fresh(freeze(plan), now));

export type Logged = LoggedSet | "skip" | null;
export type Log = (entry: Entry, session: Session) => Logged[];

export const straight =
  (kg: number, reps: number, rir: number | null = 2): Log =>
  (entry) =>
    Array.from({ length: entry.target.sets }, () => ({ kg, reps, rir }));

/** Does what the app asks, choosing `opening` kg when no load is suggested. */
export const compliant =
  (opening = 60): Log =>
  (entry) =>
    Array.from({ length: entry.target.sets }, () => ({
      kg: entry.target.kg ?? opening,
      reps: entry.target.reps,
      rir: entry.target.rir,
    }));

export const skipAll: Log = (entry) =>
  Array.from({ length: entry.target.sets }, () => "skip" as const);

export interface Script {
  log?: Log;
  /** Overrides `log` for particular slot ids. */
  slots?: Record<string, Log>;
  feedback?: Feedback | ((m: Muscle, s: Session) => Feedback | undefined);
  recovery?: Recovery | ((m: Muscle, s: Session) => Recovery | undefined);
}

export function open(state: State, now: number): State {
  const next = freeze(start(freeze(state), now));
  if (!next.active) throw new Error("start did not open a session");
  return next;
}

export function perform(state: State, script: Script = {}): State {
  const session = copy(state.active!);
  const trainedBefore = new Set(
    state.history.flatMap((s) =>
      s.entries
        .filter((e) => e.sets.some((x) => x && x !== "skip"))
        .map((e) => exercise(e.slot.exerciseId).muscleGroup),
    ),
  );
  for (const entry of session.entries) {
    const log = script.slots?.[entry.slot.id] ?? script.log ?? compliant();
    entry.sets = log(entry, session);
    const muscle = exercise(entry.slot.exerciseId).muscleGroup;
    const feedback =
      typeof script.feedback === "function"
        ? script.feedback(muscle, session)
        : script.feedback;
    if (feedback) session.feedback[muscle] = { ...feedback };
    const recovery =
      typeof script.recovery === "function"
        ? script.recovery(muscle, session)
        : script.recovery;
    if (recovery && trainedBefore.has(muscle))
      session.recovery[muscle] = recovery;
  }
  return freeze({ ...state, active: session });
}

export const close = (state: State): State =>
  freeze(finish(freeze(state), state.active!.startedAt + HOUR));

/** Start, log and finish the next queued workout. */
export const train = (state: State, now: number, script?: Script): State =>
  close(perform(open(state, now), script));

export class Clock {
  constructor(public now = T0) {}
  next(days = 2) {
    return (this.now += days * DAY);
  }
}

export function trainPass(
  state: State,
  clock: Clock,
  script?: Script | ((s: State) => Script),
): State {
  const { pass, blockId } = state;
  let guard = 0;
  while (
    state.pass === pass &&
    state.blockId === blockId &&
    !state.blockComplete
  ) {
    if (++guard > 20) throw new Error("pass never ended");
    state = train(
      state,
      clock.next(),
      typeof script === "function" ? script(state) : script,
    );
  }
  return state;
}

export function trainBlock(
  state: State,
  clock: Clock,
  script?: Script | ((s: State) => Script),
  between: (s: State) => State = (s) => s,
): State {
  let guard = 0;
  while (!state.blockComplete) {
    if (++guard > 200) throw new Error("block never ended");
    state = between(
      train(
        state,
        clock.next(),
        typeof script === "function" ? script(state) : script,
      ),
    );
  }
  return state;
}

/** Opens the next session that contains the slot and returns its entry. */
export function nextEntry(state: State, slotId: string): Entry {
  const active = open(state, T0 + 900 * DAY).active!;
  const entry = active.entries.find((e) => e.slot.id === slotId);
  if (!entry) throw new Error(`${slotId} is not in the next workout`);
  return entry;
}

export const takeOffers = (state: State): State => {
  for (const offer of volumeOffers(state))
    if (canApply(state, offer)) state = freeze(decide(state, offer, true));
  return state;
};

export const additions = (state: State): Offer[] =>
  volumeOffers(state).filter((o) => o.delta === 1);

export const setMap = (plan: Plan): Record<string, number> =>
  Object.fromEntries(
    plan.days.flatMap((d) => d.slots.map((s) => [s.id, s.sets])),
  );

export const muscleSets = (plan: Plan, muscle: Muscle): number =>
  plan.days
    .flatMap((d) => d.slots)
    .filter((s) => exercise(s.exerciseId).muscleGroup === muscle)
    .reduce((n, s) => n + s.sets, 0);

/** History with late recovery answers removed: the part that must never move. */
export const verbatim = (history: Session[]): Session[] =>
  copy(history).map((s) => {
    for (const f of Object.values(s.feedback)) delete f.recovery;
    for (const m of Object.keys(s.feedback) as Muscle[])
      if (!Object.keys(s.feedback[m]!).length) delete s.feedback[m];
    return s;
  });

export const thriving: Pick<Script, "feedback" | "recovery"> = {
  feedback: { workload: "easy", discomfort: false },
  recovery: "early",
};
