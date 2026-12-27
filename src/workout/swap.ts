import { exercise, exercises, type Session, type State } from "../model";
import { available, pattern } from "../movements";
import { prescribe } from "../progression";
import { isLogged, replaceAt } from "./logic";

export function plannedSlot(state: State, index: number) {
  const session = state.active;
  const entry = session?.entries[index];
  return state.plan.days
    .find((d) => d.id === session?.dayId)
    ?.slots.find((slot) => slot.id === entry?.slot.id);
}

/** Reserve other planned lifts too, so every swap can be reversed independently. */
export function swapChoices(state: State, index: number) {
  const planned = plannedSlot(state, index);
  const session = state.active;
  const entry = session?.entries[index];
  if (!planned || !session || !entry || entry.sets.some(isLogged)) return [];
  const original = exercise(planned.exerciseId);
  const taken = new Set(session.entries.map((e) => e.slot.exerciseId));
  const reserved = new Set(
    state.plan.days
      .find((d) => d.id === session.dayId)
      ?.slots.map((s) => s.exerciseId),
  );
  const order = (id: string) =>
    id === original.id ? 0 : pattern(id) === pattern(original.id) ? 1 : 2;
  return exercises
    .filter(
      (item) =>
        item.id !== entry.slot.exerciseId &&
        (item.id === original.id ||
          (item.muscleGroup === original.muscleGroup &&
            !taken.has(item.id) &&
            !reserved.has(item.id) &&
            available(state.plan.profile, item.id))),
    )
    .sort((a, b) => order(a.id) - order(b.id) || a.name.localeCompare(b.name));
}

export function swapToday(
  state: State,
  index: number,
  exerciseId: string,
): Session | null {
  const planned = plannedSlot(state, index);
  const session = state.active;
  if (
    !planned ||
    !session ||
    !swapChoices(state, index).some((item) => item.id === exerciseId)
  )
    return null;
  const entry = session.entries[index];
  const restoring = planned.exerciseId === exerciseId;
  const slot = restoring
    ? { ...planned }
    : { id: planned.id, sets: planned.sets, exerciseId };
  // A temporary replacement starts without a borrowed weight. The existing
  // reset boundary still lets the prescription engine enforce discomfort limits.
  const target = prescribe(
    slot,
    restoring ? state : { ...state, loadStart: state.history.length },
  );
  return {
    ...session,
    index,
    entries: replaceAt(session.entries, index, {
      slot,
      target: { ...target, sets: entry.target.sets },
      sets: entry.sets,
    }),
  };
}
