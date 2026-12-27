import {
  exercise,
  type Entry,
  type LoggedSet,
  type Muscle,
  type Session,
  type Slot,
} from "../model";
import { overlaps } from "../movements";

// What came before a lift in the same workout. Sessions record the planned
// order only, so it stands in for the order actually performed.

const SETS_APART = 1; // earlier work may differ by this many sets in total
const EFFORT_APART = 2; // average reps in reserve, a clear difference

export interface Context {
  /** Earlier lifts that share a muscle, whatever their order. */
  lifts: string;
  sets: number;
}

export const isLogged = (set: LoggedSet | "skip" | null): set is LoggedSet =>
  set !== null && set !== "skip";

/** Effort as reps in reserve. Reaching failure means none, whatever was typed. */
export function reserve(set: LoggedSet): number | null {
  return set.stop === "failure" ? 0 : set.rir;
}

export function hadDiscomfort(session: Session, entry: Entry): boolean {
  return (
    session.feedback[exercise(entry.slot.exerciseId).muscleGroup]
      ?.discomfort === true ||
    entry.sets.some((set) => isLogged(set) && set.stop === "discomfort")
  );
}

const worked = (id: string): Muscle[] => [
  exercise(id).muscleGroup,
  ...overlaps(id),
];

function related(first: string, second: string): boolean {
  const muscles = worked(second);
  return worked(first).some((muscle) => muscles.includes(muscle));
}

function describe(lifts: { id: string; sets: number }[]): Context {
  const done = lifts.filter((x) => x.sets > 0);
  return {
    lifts: [...new Set(done.map((x) => x.id))].sort().join(),
    sets: done.reduce((total, x) => total + x.sets, 0),
  };
}

export const plannedContext = (slots: Slot[], index: number): Context =>
  describe(
    slots
      .slice(0, index)
      .filter((s) => related(s.exerciseId, slots[index]!.exerciseId))
      .map((s) => ({ id: s.exerciseId, sets: s.sets })),
  );

const earlier = (session: Session, index: number): Entry[] =>
  session.entries
    .slice(0, index)
    .filter((e) =>
      related(e.slot.exerciseId, session.entries[index]!.slot.exerciseId),
    );

/** The same, counting only sets that were done. */
export const performedContext = (session: Session, index: number): Context =>
  describe(
    earlier(session, index).map((e) => ({
      id: e.slot.exerciseId,
      sets: e.sets.filter(isLogged).length,
    })),
  );

export const sameContext = (a: Context, b: Context): boolean =>
  a.lifts === b.lifts && Math.abs(a.sets - b.sets) <= SETS_APART;

/** Average reserve across the earlier related work, or null when not logged. */
function earlierEffort(session: Session, index: number): number | null {
  const known = earlier(session, index)
    .flatMap((e) => e.sets.filter(isLogged).map(reserve))
    .filter((rir) => rir !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
}

export interface Place {
  session: Session;
  index: number;
}

const trainedAt = ({ session, index }: Place): boolean =>
  session.entries[index]!.sets.some(isLogged);

const plannedAt = ({ session, index }: Place): Context =>
  plannedContext(
    session.entries.map((e) => e.slot),
    index,
  );

/** Whether earlier related work ended by choice, not from pain or a cut-off. */
export const settled = ({ session, index }: Place): boolean =>
  earlier(session, index).every(
    (e) =>
      !hadDiscomfort(session, e) &&
      e.sets
        .filter(isLogged)
        .every((set) => !set.partial && set.stop !== "interrupted"),
  );

/**
 * What the lifter usually does before this exercise under the current plan.
 * The latest two sessions in a row that agree decide, so a one-off difference
 * changes nothing. Every planned earlier lift must still be trained: only the
 * number of sets can become a habit, never a skipped lift.
 */
export function usualContext(places: Place[], planned: Context): Context {
  let newer: { place: Place; done: Context; asPlanned: boolean } | null = null;
  for (const place of [...places].reverse()) {
    if (!trainedAt(place)) continue;
    if (!sameContext(plannedAt(place), planned)) break;
    const done = performedContext(place.session, place.index);
    const asPlanned = sameContext(done, planned);
    if (newer && asPlanned && newer.asPlanned) return planned;
    if (
      newer &&
      !asPlanned &&
      !newer.asPlanned &&
      done.lifts === planned.lifts &&
      sameContext(done, newer.done) &&
      settled(place) &&
      settled(newer.place)
    )
      return newer.done;
    newer = { place, done, asPlanned };
  }
  return planned;
}

/**
 * The sessions of one slot that can be compared in this context, oldest first.
 * A one-off difference, such as a skipped lift, leaves that session out. A
 * different plan ends the run, so returning to an old order also starts again.
 * Pass `planned` when the context is a habit that differs from the plan.
 */
export function comparablePlaces(
  places: Place[],
  context: Context,
  planned: Context = context,
): Place[] {
  const habit = !sameContext(context, planned);
  const run: Place[] = [];
  for (const place of [...places].reverse()) {
    const replanned =
      trainedAt(place) && !sameContext(plannedAt(place), planned);
    // A habit belongs to the plan it formed under.
    if (habit && replanned) break;
    if (
      sameContext(performedContext(place.session, place.index), context) &&
      (!habit || settled(place))
    )
      run.unshift(place);
    else if (replanned) break;
  }

  const efforts = run
    .map((p) => earlierEffort(p.session, p.index))
    .filter((rir) => rir !== null)
    .sort((a, b) => a - b);
  const usual = efforts[Math.floor(efforts.length / 2)];
  return usual === undefined
    ? run
    : run.filter((p) => {
        const effort = earlierEffort(p.session, p.index);
        return effort === null || Math.abs(effort - usual) < EFFORT_APART;
      });
}
