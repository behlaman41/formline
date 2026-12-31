import type { Day, LoggedSet, Session, State } from "./model";

// Changes to a workout that is in History already. Targets, trends and offers
// are worked out from the log each time, so they follow by themselves. A workout
// that is open keeps the targets it was started with.

/** Changes one set. The same state when that set is not there. */
export function correctSet(
  state: State,
  sessionId: string,
  slotId: string,
  index: number,
  set: LoggedSet | "skip",
): State {
  let found = false;
  const history = state.history.map((session): Session => {
    if (session.id !== sessionId) return session;
    return {
      ...session,
      entries: session.entries.map((entry) => {
        if (entry.slot.id !== slotId || index >= entry.sets.length)
          return entry;
        found = true;
        return {
          ...entry,
          sets: entry.sets.map((old, i) => (i === index ? set : old)),
        };
      }),
    };
  });
  return found ? { ...state, history } : state;
}

/** Whether its day comes up again this week once the workout is deleted. */
export const comesBack = (state: State, session: Session): boolean =>
  !state.blockComplete &&
  session.blockId === state.blockId &&
  session.pass === state.pass &&
  state.plan.days.some((day) => day.id === session.dayId);

/**
 * The day that has its turn right before this one, once the workout is deleted.
 * What is next stays next, and the rest of the week follows in plan order.
 */
export function returnsAfter(state: State, session: Session): Day | null {
  if (!comesBack(state, session)) return null;
  const { days } = state.plan;
  const done = state.doneDayIds.filter((id) => id !== session.dayId);
  const next = days.findIndex((day) => day.id === state.nextDayId);
  const queue = [...days.slice(next), ...days.slice(0, next)].filter(
    (day) => !done.includes(day.id),
  );
  return queue[queue.findIndex((day) => day.id === session.dayId) - 1] ?? null;
}

/**
 * Takes a workout out of the log. One of this week is to do again: a day only
 * counts as done with its workout. The week never goes back to an earlier one.
 */
export function removeSession(state: State, sessionId: string): State {
  const at = state.history.findIndex((session) => session.id === sessionId);
  if (at < 0) return state;
  const { blockId, pass, dayId } = state.history[at];
  const current = blockId === state.blockId && pass === state.pass;
  return {
    ...state,
    history: state.history.filter((_, i) => i !== at),
    doneDayIds: current
      ? state.doneDayIds.filter((id) => id !== dayId)
      : state.doneDayIds,
    // It counts the workouts before the plan, and there is one fewer.
    ...(state.loadStart !== undefined &&
      at < state.loadStart && { loadStart: state.loadStart - 1 }),
  };
}
