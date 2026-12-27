import { exercise, MAX_BUILDING_PASSES } from "./model";
import type {
  Day,
  Feedback,
  Muscle,
  Offer,
  Plan,
  Session,
  Slot,
  State,
} from "./model";
import { planWarnings } from "./planner";
import { canApply, prescribe } from "./progression";

const isDeload = (state: State): boolean =>
  !state.skipDeload && state.pass > state.buildingPasses;

const slotsOf = (plan: Plan): Slot[] => plan.days.flatMap((day) => day.slots);

/** The editor shows saved warnings, so they must describe the sets beside them. */
const withWarnings = (plan: Plan): Plan => ({
  ...plan,
  warnings: planWarnings(plan),
});

/** Reject plans the queue cannot run. Soft trade-offs belong in planWarnings. */
function assertPlan(plan: Plan): void {
  const { buildingPasses } = plan.profile;
  if (
    !Number.isInteger(buildingPasses) ||
    buildingPasses < 1 ||
    buildingPasses > MAX_BUILDING_PASSES
  )
    throw new Error(
      `Choose between 1 and ${MAX_BUILDING_PASSES} building weeks`,
    );
  if (!plan.days.length) throw new Error("Add at least one training day");
  for (const day of plan.days)
    if (!day.slots.length)
      throw new Error(`Add an exercise to ${day.name}, or remove the day`);
  const slots = slotsOf(plan);
  for (const slot of slots) {
    const { name } = exercise(slot.exerciseId);
    if (!Number.isInteger(slot.sets) || slot.sets < 1)
      throw new Error(`${name} needs at least one set`);
  }
  if (
    new Set(plan.days.map((day) => day.id)).size !== plan.days.length ||
    new Set(slots.map((slot) => slot.id)).size !== slots.length
  )
    throw new Error("Day and exercise slot IDs must be unique");
}

function blockIdFor(now: number, history: Session[], current?: string): string {
  const used = new Set(history.map((session) => session.blockId));
  if (current) used.add(current);
  const base = `block-${now}`;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

function openBlock(
  plan: Plan,
  now: number,
  history: Session[],
  resolved: string[],
  currentBlockId?: string,
  loadStart?: number,
): State {
  return {
    version: 1,
    ...(loadStart && { loadStart }),
    plan: withWarnings(structuredClone(plan)),
    baseline: withWarnings(structuredClone(plan)),
    blockId: blockIdFor(now, history, currentBlockId),
    pass: 1,
    buildingPasses: plan.profile.buildingPasses,
    skipDeload: false,
    blockComplete: false,
    nextDayId: plan.days[0].id,
    doneDayIds: [],
    active: null,
    history,
    resolved,
  };
}

/** Days finished in this pass, including any since removed from the plan. */
const finishedDays = (state: State): Set<string> =>
  new Set([
    ...state.doneDayIds,
    ...state.history
      .filter((s) => s.blockId === state.blockId && s.pass === state.pass)
      .map((s) => s.dayId),
  ]);

/** First unfinished day after `fromId` in plan order, wrapping around. */
function unfinishedAfter(
  days: Day[],
  done: string[],
  fromId: string,
): Day | undefined {
  const from = days.findIndex((day) => day.id === fromId) + 1;
  return [...days.slice(from), ...days.slice(0, from)].find(
    (day) => !done.includes(day.id),
  );
}

/** The most recent workout in this block. History is in training order. */
const lastTrained = (state: State): string | undefined => {
  const last = state.history.at(-1);
  return last?.blockId === state.blockId ? last.dayId : undefined;
};

/**
 * A pass or a repeated block opens with the plan's first day. If that is the
 * workout just finished, the queue opens with the second day and the first day
 * waits for its turn at the end.
 */
const openingDay = (state: State, days: Day[]): string =>
  (days.find((day) => day.id !== lastTrained(state)) ?? days[0]).id;

/**
 * Edits before a pass has begun take the new order. Moving a day to the front
 * is a direct request, so it holds even if that day was just trained.
 */
function reopeningDay(state: State, days: Day[]): string {
  const first = days[0].id;
  const formerFirst = state.plan.days.find((old) =>
    days.some((day) => day.id === old.id),
  );
  return first !== formerFirst?.id || first === state.nextDayId
    ? first
    : openingDay(state, days);
}

/**
 * Replacing days part-way through a lighter pass must not extend it forever.
 * It ends after as many workouts as the plan has days, or as the pass before it
 * had, whichever is more. Workouts whose days have left the plan still count.
 */
function lighterProgress(state: State) {
  const count = (pass: number) =>
    state.history.filter((s) => s.blockId === state.blockId && s.pass === pass)
      .length;
  const done = count(state.pass);
  const cap = Math.max(state.plan.days.length, count(state.pass - 1));
  return { done, remaining: Math.max(0, cap - done) };
}

function lighterPassSpent(state: State): boolean {
  return isDeload(state) && lighterProgress(state).remaining === 0;
}

/** The Today list must exclude new workouts beyond the remaining deload. */
export function passProgress(state: State) {
  const days = state.plan.days;
  if (!isDeload(state))
    return { done: state.doneDayIds.length, total: days.length, days };
  const { done, remaining } = lighterProgress(state);
  const at = days.findIndex((d) => d.id === state.nextDayId);
  const pending = [...days.slice(at), ...days.slice(0, at)]
    .filter((d) => !state.doneDayIds.includes(d.id))
    .slice(0, state.blockComplete ? 0 : remaining);
  return {
    done,
    total: done + pending.length,
    days: days.filter(
      (d) => state.doneDayIds.includes(d.id) || pending.includes(d),
    ),
  };
}

/** The pass is over: open the next one, or end the block after its last one. */
function closePass(state: State): State {
  const last =
    isDeload(state) || (state.skipDeload && state.pass >= state.buildingPasses);
  const nextDayId = openingDay(state, state.plan.days);
  return last
    ? { ...state, nextDayId, blockComplete: true }
    : { ...state, nextDayId, pass: state.pass + 1, doneDayIds: [] };
}

const hasWork = (session: Session, muscle?: Muscle): boolean =>
  session.entries.some(
    (entry) =>
      (!muscle || exercise(entry.slot.exerciseId).muscleGroup === muscle) &&
      entry.sets.some((set) => set !== null && set !== "skip"),
  );

/** Attach each answer to the latest exposure of that muscle, never replacing one. */
function attachRecovery(
  history: Session[],
  recovery: Session["recovery"],
): Session[] {
  const next = [...history];
  for (const [key, answer] of Object.entries(recovery)) {
    if (!answer) continue;
    const muscle = key as Muscle;
    const at = next.findLastIndex((session) => hasWork(session, muscle));
    if (at < 0 || next[at].feedback[muscle]?.recovery) continue;
    const session = next[at];
    next[at] = {
      ...session,
      feedback: {
        ...session.feedback,
        [muscle]: { ...session.feedback[muscle], recovery: answer },
      },
    };
  }
  return next;
}

/** Recovery from a session is only knowable at the next exposure. */
function ownFeedback(feedback: Session["feedback"]): Session["feedback"] {
  const own: Session["feedback"] = {};
  for (const [muscle, value] of Object.entries(feedback)) {
    if (!value) continue;
    const { recovery: _, ...rest }: Feedback = value;
    if (Object.keys(rest).length) own[muscle as Muscle] = rest;
  }
  return own;
}

/** Start a plan. An active session's logged work is kept in history. */
export function fresh(
  plan: Plan,
  now: number,
  previous?: State,
  reuseWeights = false,
): State {
  assertPlan(plan);
  if (!previous) return openBlock(plan, now, [], []);
  const kept =
    previous.active && hasWork(previous.active)
      ? finish(previous, now)
      : previous;
  return openBlock(
    plan,
    now,
    kept.history,
    kept.resolved,
    previous.blockId,
    reuseWeights ? undefined : kept.history.length,
  );
}

/**
 * Accepted offers are temporary, the user's own edits are absolute. A slot keeps
 * its starting sets until the user changes its count or replaces its exercise.
 */
function reviseBaseline(state: State, plan: Plan): Plan {
  const byId = (source: Plan) =>
    new Map(slotsOf(source).map((slot) => [slot.id, slot]));
  const current = byId(state.plan);
  const starting = byId(state.baseline);
  const baseline = structuredClone(plan);
  for (const slot of slotsOf(baseline)) {
    const before = current.get(slot.id);
    const start = starting.get(slot.id);
    if (
      start &&
      before?.sets === slot.sets &&
      before.exerciseId === slot.exerciseId
    )
      slot.sets = start.sets;
  }
  return baseline;
}

/**
 * Edit the plan mid-block. Before a pass begins the queue follows the new order.
 * Once it has begun, the queued day stays next by ID, whatever its position.
 */
export function revise(state: State, plan: Plan): State {
  if (state.active)
    throw new Error("Finish the current workout before editing the plan");
  assertPlan(plan);

  const finished = finishedDays(state);
  const doneDayIds = plan.days
    .map((day) => day.id)
    .filter((id) => finished.has(id));

  const revised: State = {
    ...state,
    plan: structuredClone(plan),
    baseline: reviseBaseline(state, plan),
    doneDayIds,
  };
  if (state.blockComplete)
    return { ...revised, nextDayId: reopeningDay(state, plan.days) };

  // Only an actual edit to block length overrides earlier deload choices.
  const passes = plan.profile.buildingPasses;
  const lighter = isDeload(state);
  if (
    passes !== state.plan.profile.buildingPasses &&
    !(lighter && finished.size)
  )
    revised.buildingPasses = Math.max(
      passes,
      lighter ? state.pass - 1 : state.pass,
    );

  if (!finished.size)
    return { ...revised, nextDayId: reopeningDay(state, plan.days) };
  if (lighterPassSpent(revised)) return closePass(revised);

  const open = (id: string) =>
    plan.days.some((day) => day.id === id) && !doneDayIds.includes(id);
  if (open(state.nextDayId)) return revised;

  // The next day was removed: continue from where it sat in the old order.
  const old = state.plan.days.map((day) => day.id);
  const nextDayId =
    old.slice(old.indexOf(state.nextDayId) + 1).find(open) ??
    plan.days.find((day) => open(day.id))?.id;
  return nextDayId ? { ...revised, nextDayId } : closePass(revised);
}

/** Open the queued workout with a frozen copy of its targets. */
export function start(state: State, now: number): State {
  if (state.active || state.blockComplete) return state;
  const day = state.plan.days.find((item) => item.id === state.nextDayId);
  if (!day) throw new Error("The next workout is missing from the plan");
  return {
    ...state,
    active: {
      id: `${state.blockId}:${state.pass}:${day.id}`,
      blockId: state.blockId,
      dayId: day.id,
      name: day.name,
      pass: state.pass,
      deload: isDeload(state),
      startedAt: now,
      finishedAt: null,
      index: 0,
      restUntil: null,
      entries: day.slots.map((slot) => {
        const target = structuredClone(prescribe(slot, state));
        return {
          slot: structuredClone(slot),
          target,
          sets: Array.from({ length: target.sets }, () => null),
        };
      }),
      feedback: {},
      recovery: {},
    },
  };
}

/** Record the active workout and advance the queue exactly once. */
export function finish(state: State, now: number): State {
  const { active } = state;
  if (!active) return state;
  // A repeated tap can hand back a session that is already recorded.
  if (state.history.some((session) => session.id === active.id))
    return { ...state, active: null };

  const completed: Session = {
    ...active,
    finishedAt: Math.max(now, active.startedAt),
    restUntil: null,
    entries: active.entries.map((entry) => ({
      ...entry,
      sets: entry.sets.map((set) => set ?? "skip"),
    })),
    feedback: ownFeedback(active.feedback),
  };
  const doneDayIds = [...new Set([...state.doneDayIds, active.dayId])];
  const advanced: State = {
    ...state,
    active: null,
    history: [...attachRecovery(state.history, active.recovery), completed],
    doneDayIds,
  };
  if (lighterPassSpent(advanced)) return closePass(advanced);
  const next = unfinishedAfter(state.plan.days, doneDayIds, active.dayId);
  return next ? { ...advanced, nextDayId: next.id } : closePass(advanced);
}

/**
 * Resolve a set offer. An offer that no longer applies changes nothing, so it
 * can still be declined. The baseline and any active workout stay as they were.
 */
export function decide(state: State, offer: Offer, accept: boolean): State {
  if (state.resolved.includes(offer.id)) return state;
  const resolved = [...state.resolved, offer.id];
  if (!accept) return { ...state, resolved };

  const slot = slotsOf(state.plan).find((item) => item.id === offer.slotId);
  if (
    !slot ||
    state.blockComplete ||
    slot.sets + offer.delta < 1 ||
    !canApply(state, offer)
  )
    return state;
  return {
    ...state,
    resolved,
    plan: withWarnings({
      ...state.plan,
      days: state.plan.days.map((day) => ({
        ...day,
        slots: day.slots.map((item) =>
          item.id === slot.id
            ? { ...item, sets: item.sets + offer.delta }
            : item,
        ),
      })),
    }),
  };
}

export function canDelayDeload(state: State): boolean {
  return (
    !state.blockComplete &&
    state.buildingPasses < MAX_BUILDING_PASSES &&
    (!isDeload(state) || (!state.active && !finishedDays(state).size))
  );
}

/**
 * next: the pass after this one is lighter. later: one more building pass.
 * skip: end the block without a lighter pass.
 * A lighter pass that has begun can only be cut short, between workouts.
 */
export function scheduleDeload(
  state: State,
  when: "next" | "later" | "skip",
): State {
  if (state.blockComplete || (when === "later" && !canDelayDeload(state)))
    return state;
  if (isDeload(state)) {
    if (when === "next" || state.active) return state;
    if (when === "skip") return closePass({ ...state, skipDeload: true });
  }
  if (when === "skip") return { ...state, skipDeload: true };
  return {
    ...state,
    skipDeload: false,
    buildingPasses: when === "next" ? state.pass : state.buildingPasses + 1,
  };
}

/** Start again from the baseline, at the queued day, once the block has ended. */
export function nextBlock(state: State, now: number): State {
  if (!state.blockComplete || state.active) return state;
  const { baseline, history, resolved, blockId, nextDayId } = state;
  const next = openBlock(
    baseline,
    now,
    history,
    resolved,
    blockId,
    state.loadStart,
  );
  return baseline.days.some((day) => day.id === nextDayId)
    ? { ...next, nextDayId }
    : next;
}
