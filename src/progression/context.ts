import {
  exercise,
  exercises,
  muscles,
  type Entry,
  type LoggedSet,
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
  if (
    session.feedback[exercise(entry.slot.exerciseId).muscleGroup]
      ?.discomfort === true
  )
    return true;
  const { sets } = entry;
  for (let i = 0; i < sets.length; i++) {
    const set = sets[i];
    if (isLogged(set) && set.stop === "discomfort") return true;
  }
  return false;
}

// Precomputed muscle bitmask per exercise (muscles fit in one 31-bit int).
if (muscles.length > 31)
  throw new Error("workedMask assumes at most 31 muscles");
const muscleBit = new Map(muscles.map((m, i) => [m, 1 << i]));
const workedMask = new Map<string, number>();
for (const ex of exercises) {
  let mask = muscleBit.get(ex.muscleGroup) ?? 0;
  for (const m of overlaps(ex.id)) mask |= muscleBit.get(m) ?? 0;
  workedMask.set(ex.id, mask);
}

function related(first: string, second: string): boolean {
  return ((workedMask.get(first) ?? 0) & (workedMask.get(second) ?? 0)) !== 0;
}

function describeIds(ids: string[], sets: number): Context {
  if (!ids.length) return { lifts: "", sets: 0 };
  if (ids.length === 1) return { lifts: ids[0]!, sets };
  ids.sort();
  let lifts = ids[0]!;
  for (let i = 1; i < ids.length; i++) {
    if (ids[i] !== ids[i - 1]) lifts += "," + ids[i];
  }
  return { lifts, sets };
}

export function plannedContext(slots: Slot[], index: number): Context {
  const targetMask = workedMask.get(slots[index]!.exerciseId) ?? 0;
  const ids: string[] = [];
  let sets = 0;
  for (let i = 0; i < index; i++) {
    const s = slots[i]!;
    if (
      s.sets > 0 &&
      ((workedMask.get(s.exerciseId) ?? 0) & targetMask) !== 0
    ) {
      ids.push(s.exerciseId);
      sets += s.sets;
    }
  }
  return describeIds(ids, sets);
}

/** The same, counting only sets that were done. */
export function performedContext(session: Session, index: number): Context {
  const entries = session.entries;
  const targetMask = workedMask.get(entries[index]!.slot.exerciseId) ?? 0;
  const ids: string[] = [];
  let sets = 0;
  for (let i = 0; i < index; i++) {
    const e = entries[i]!;
    if (((workedMask.get(e.slot.exerciseId) ?? 0) & targetMask) === 0) continue;
    let logged = 0;
    for (let j = 0; j < e.sets.length; j++) if (isLogged(e.sets[j]!)) logged++;
    if (logged > 0) {
      ids.push(e.slot.exerciseId);
      sets += logged;
    }
  }
  return describeIds(ids, sets);
}

export const sameContext = (a: Context, b: Context): boolean =>
  a.lifts === b.lifts && Math.abs(a.sets - b.sets) <= SETS_APART;

/** Average reserve across the earlier related work, or null when not logged. */
export function earlierEffort(session: Session, index: number): number | null {
  const entries = session.entries;
  const targetMask = workedMask.get(entries[index]!.slot.exerciseId) ?? 0;
  let total = 0;
  let count = 0;
  for (let i = 0; i < index; i++) {
    const e = entries[i]!;
    if (((workedMask.get(e.slot.exerciseId) ?? 0) & targetMask) === 0) continue;
    for (let j = 0; j < e.sets.length; j++) {
      const set = e.sets[j]!;
      if (!isLogged(set)) continue;
      const rir = reserve(set);
      if (rir !== null) {
        total += rir;
        count++;
      }
    }
  }
  return count ? total / count : null;
}

export interface Place {
  session: Session;
  index: number;
}

function trainedAt({ session, index }: Place): boolean {
  const sets = session.entries[index]!.sets;
  for (let i = 0; i < sets.length; i++) if (isLogged(sets[i]!)) return true;
  return false;
}

function plannedAt({ session, index }: Place): Context {
  const entries = session.entries;
  const targetMask = workedMask.get(entries[index]!.slot.exerciseId) ?? 0;
  const ids: string[] = [];
  let sets = 0;
  for (let i = 0; i < index; i++) {
    const s = entries[i]!.slot;
    if (
      s.sets > 0 &&
      ((workedMask.get(s.exerciseId) ?? 0) & targetMask) !== 0
    ) {
      ids.push(s.exerciseId);
      sets += s.sets;
    }
  }
  return describeIds(ids, sets);
}

/** Whether earlier related work ended by choice, not from pain or a cut-off. */
export function settled({ session, index }: Place): boolean {
  const entries = session.entries;
  const targetId = entries[index]!.slot.exerciseId;
  for (let i = 0; i < index; i++) {
    const e = entries[i]!;
    if (!related(e.slot.exerciseId, targetId)) continue;
    if (hadDiscomfort(session, e)) return false;
    for (let j = 0; j < e.sets.length; j++) {
      const set = e.sets[j]!;
      if (isLogged(set) && (set.partial || set.stop === "interrupted"))
        return false;
    }
  }
  return true;
}

/**
 * What the lifter usually does before this exercise under the current plan.
 * The latest two sessions in a row that agree decide, so a one-off difference
 * changes nothing. Every planned earlier lift must still be trained: only the
 * number of sets can become a habit, never a skipped lift.
 */
export function usualContext(places: Place[], planned: Context): Context {
  let newer: { place: Place; done: Context; asPlanned: boolean } | null = null;
  for (let i = places.length - 1; i >= 0; i--) {
    const place = places[i]!;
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
  for (let i = places.length - 1; i >= 0; i--) {
    const place = places[i]!;
    const replanned =
      trainedAt(place) && !sameContext(plannedAt(place), planned);
    // A habit belongs to the plan it formed under.
    if (habit && replanned) break;
    if (
      sameContext(performedContext(place.session, place.index), context) &&
      (!habit || settled(place))
    )
      run.push(place);
    else if (replanned) break;
  }
  run.reverse();

  const efforts: number[] = [];
  const perPlace: (number | null)[] = new Array(run.length);
  for (let i = 0; i < run.length; i++) {
    const p = run[i]!;
    const e = earlierEffort(p.session, p.index);
    perPlace[i] = e;
    if (e !== null) efforts.push(e);
  }
  if (!efforts.length) return run;
  efforts.sort((a, b) => a - b);
  const usual = efforts[Math.floor(efforts.length / 2)]!;
  const out: Place[] = [];
  for (let i = 0; i < run.length; i++) {
    const effort = perPlace[i];
    if (effort === null || Math.abs(effort - usual) < EFFORT_APART)
      out.push(run[i]!);
  }
  return out;
}
