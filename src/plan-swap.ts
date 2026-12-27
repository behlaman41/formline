import {
  exercise,
  exercises,
  type Day,
  type Entry,
  type Exercise,
  type Plan,
  type State,
} from "./model";
import { available, mustPrecede } from "./movements";
import { prescribe } from "./progression";
import { refresh } from "./setup/refresh";
import { rankSwaps, type Swap } from "./setup/equipment";
import { isLogged } from "./workout/logic";

// A swap from now on. It changes the saved plan and nothing else: the block, its
// week, the queue, other exercises and everything logged stay as they are.

export const daysWith = (plan: Plan, id: string): Day[] =>
  plan.days.filter((day) => day.slots.some((s) => s.exerciseId === id));

/** The planned slot, wherever it sits. */
export const slotIn = (plan: Plan, slotId: string) =>
  plan.days.flatMap((day) => day.slots).find((slot) => slot.id === slotId);

/** Open entries whose planned exercise is `from`, with nothing logged yet. */
const follows = (state: State, from: string, entry: Entry, opened?: string) =>
  slotIn(state.plan, entry.slot.id)?.exerciseId === from &&
  !entry.sets.some(isLogged) &&
  // Another choice for today stands, unless it is the one being changed.
  (entry.slot.exerciseId === from || entry.slot.id === opened);

export interface PlanChoices {
  swaps: Swap[];
  /** Would fit, but the person said never to use them. Choosing one allows it. */
  avoided: Exercise[];
  /** Close matches another workout with this exercise already has. */
  elsewhere: { exercise: Exercise; day: Day }[];
}

/**
 * What can take the place of an exercise in every workout that has it. None may
 * end up twice in one workout, today's included. `opened` is the slot in view.
 */
export function planChoices(
  state: State,
  from: string,
  opened?: string,
): PlanChoices {
  const { plan, active } = state;
  const days = daysWith(plan, from);
  const today = new Set(
    active?.entries.some((e) => follows(state, from, e, opened))
      ? active.entries
          .filter((e) => !follows(state, from, e, opened))
          .map((e) => e.slot.exerciseId)
      : [],
  );
  const holds = (day: Day, id: string) =>
    day.slots.some((s) => s.exerciseId === id);
  const { muscleGroup } = exercise(from);
  const anyway = { ...plan.profile, excluded: [] };
  const usable = exercises.filter(
    (x) =>
      x.id !== from &&
      x.muscleGroup === muscleGroup &&
      available(anyway, x.id) &&
      !today.has(x.id),
  );
  const free = rankSwaps(
    from,
    usable.filter((x) => !days.some((day) => holds(day, x.id))),
  );
  const avoids = (x: Exercise) => plan.profile.excluded.includes(x.id);
  const here = days.find((day) => day.slots.some((s) => s.id === opened));
  return {
    swaps: free.filter((s) => !avoids(s.exercise)),
    avoided: free.map((s) => s.exercise).filter(avoids),
    elsewhere: rankSwaps(
      from,
      usable.filter((x) => !avoids(x) && !(here && holds(here, x.id))),
    ).flatMap(({ exercise: x, close }) => {
      const day = close && days.find((d) => holds(d, x.id));
      return day ? [{ exercise: x, day }] : [];
    }),
  };
}

/**
 * The replacement keeps the slot's place, unless that would newly put it on the
 * wrong side of a lift it has to lead or follow. Then it moves just far enough.
 * An order the person already chose against the rules is left alone.
 */
function settle(day: Day, slotId: string, from: string): Day {
  const at = day.slots.findIndex((s) => s.id === slotId);
  const slot = day.slots[at];
  const to = slot.exerciseId;
  const rest = day.slots.filter((s) => s !== slot);
  const clashes = rest.some(({ exerciseId: other }, i) =>
    i < at
      ? mustPrecede(to, other) && !mustPrecede(from, other)
      : mustPrecede(other, to) && !mustPrecede(other, from),
  );
  if (!clashes) return day;
  const low = rest.findLastIndex((s) => mustPrecede(s.exerciseId, to)) + 1;
  const first = rest.findIndex((s) => mustPrecede(to, s.exerciseId));
  const high = first < 0 ? rest.length : first;
  if (low > high) return day;
  const place = Math.min(high, Math.max(low, at));
  return {
    ...day,
    slots: [...rest.slice(0, place), slot, ...rest.slice(place)],
  };
}

function replaceIn(plan: Plan, from: string, to: string, avoid: boolean): Plan {
  const days = plan.days.map((day) => {
    const slots = day.slots.filter((s) => s.exerciseId === from);
    if (!slots.length) return day;
    const swapped: Day = {
      ...day,
      // The weight step belongs to the old exercise.
      slots: day.slots.map(({ increment, ...s }) =>
        s.exerciseId === from
          ? { ...s, exerciseId: to }
          : increment === undefined
            ? s
            : { ...s, increment },
      ),
    };
    return slots.reduce((d, slot) => settle(d, slot.id, from), swapped);
  });
  const excluded = plan.profile.excluded.filter((id) => id !== to);
  if (avoid && !excluded.includes(from)) excluded.push(from);
  return refresh(plan, {
    ...plan,
    days,
    profile: { ...plan.profile, excluded },
  });
}

/** Changes nothing when the choice no longer applies. */
export function swapFromNowOn(
  state: State,
  from: string,
  to: string,
  options: { avoid?: boolean; opened?: string } = {},
): State {
  const { avoid = false, opened } = options;
  const { swaps, avoided } = planChoices(state, from, opened);
  if (
    !daysWith(state.plan, from).length ||
    ![...swaps.map((s) => s.exercise), ...avoided].some((x) => x.id === to)
  )
    return state;
  const next: State = {
    ...state,
    plan: replaceIn(state.plan, from, to, avoid),
    // The next block starts from the baseline, so it changes too.
    baseline: replaceIn(state.baseline, from, to, avoid),
  };
  if (!state.active) return next;
  return {
    ...next,
    active: {
      ...state.active,
      entries: state.active.entries.map((entry) =>
        follows(state, from, entry, opened) ? replan(next, entry) : entry,
      ),
    },
  };
}

/** The entry as the plan now has it. Its sets, extra ones included, stay open. */
function replan(state: State, entry: Entry): Entry {
  const slot = structuredClone(slotIn(state.plan, entry.slot.id)!);
  return {
    ...entry,
    slot,
    target: { ...prescribe(slot, state), sets: entry.target.sets },
  };
}

/**
 * Takes a swap back, even after a set was logged or a workout began or ended.
 * Null when the plan has changed again since. Logged sets are never rewritten.
 */
export function undoPlanSwap(
  now: State,
  before: State,
  after: State,
): State | null {
  if (now.plan !== after.plan || now.baseline !== after.baseline) return null;
  const back: State = { ...now, plan: before.plan, baseline: before.baseline };
  if (!now.active) return back;
  const { id } = now.active;
  const earlier = before.active?.id === id ? before.active.entries : [];
  return {
    ...back,
    active: {
      ...now.active,
      entries: now.active.entries.map((entry) => {
        const old = slotIn(before.plan, entry.slot.id);
        const swapped = slotIn(after.plan, entry.slot.id);
        if (
          !old ||
          old.exerciseId === swapped?.exerciseId ||
          entry.slot.exerciseId !== swapped?.exerciseId ||
          entry.sets.some(isLogged)
        )
          return entry;
        const was = earlier.find((e) => e.slot.id === entry.slot.id);
        return was
          ? { ...entry, slot: was.slot, target: was.target }
          : replan(back, entry);
      }),
    },
  };
}

/** Lets plans and swap lists suggest an avoided exercise again. */
export function allowAgain(state: State, id: string): State {
  if (!state.plan.profile.excluded.includes(id)) return state;
  const allow = (plan: Plan): Plan =>
    refresh(plan, {
      ...plan,
      profile: {
        ...plan.profile,
        excluded: plan.profile.excluded.filter((x) => x !== id),
      },
    });
  return {
    ...state,
    plan: allow(state.plan),
    baseline: allow(state.baseline),
  };
}
