import { exercise, muscles } from "../model";
import type { Entry, Muscle, Session, State } from "../model";
import { isLogged } from "../progression/context";

/** Weeks needed before a log says something about usual training. */
export const RECENT_MIN_WEEKS = 2;
/** Older weeks than this say less about what someone does now. */
const RECENT_WEEKS = 4;
/** Share of planned sets a week needs before it says what someone usually does. */
const RECENT_DONE = 0.8;

export interface RecentTraining {
  /** Completed training weeks the averages come from, 2 to 4. */
  weeks: number;
  /**
   * Average weekly direct sets, whole numbers, ready for Profile.recent.
   * Muscles without logged work are left out, because 0 there means "new to
   * this muscle" and would halve its starting sets.
   */
  sets: Partial<Record<Muscle, number>>;
}

const worked = (session: Session) =>
  session.entries.some((e) => e.sets.some(isLogged));
const doneSets = (entry: Entry) =>
  entry.sets.filter((s) => isLogged(s) && !s.partial).length;
/** A week cut short says how it went, not how much someone usually trains. */
function mostlyDone(week: Session[]): boolean {
  const entries = week.flatMap((s) => s.entries);
  const count = (of: (e: Entry) => number) =>
    entries.reduce((n, e) => n + of(e), 0);
  return count(doneSets) >= RECENT_DONE * count((e) => e.target.sets);
}

/**
 * What the lifter has really been doing, from their latest completed weeks, or
 * null with fewer than two. A week is one trip through the plan's days. It
 * counts once a later week or the end of the block shows it is over, and only
 * when it is not a lighter week, every workout in it has logged work and most of
 * its planned sets were done.
 * Skipped sets never count. One finished side is not a completed set.
 */
export function recentFromHistory(state: State): RecentTraining | null {
  const weeks = new Map<string, Session[]>();
  const maxPassByBlock = new Map<string, number>();
  for (let i = 0; i < state.history.length; i++) {
    const session = state.history[i]!;
    const prevMax = maxPassByBlock.get(session.blockId);
    if (prevMax === undefined || session.pass > prevMax)
      maxPassByBlock.set(session.blockId, session.pass);
    if (session.finishedAt === null) continue;
    const key = `${session.blockId}:${session.pass}`;
    let list = weeks.get(key);
    if (!list) weeks.set(key, (list = []));
    list.push(session);
  }
  const over = ({ blockId, pass }: Session) =>
    blockId === state.blockId
      ? pass < state.pass || state.blockComplete
      : (maxPassByBlock.get(blockId) ?? 0) > pass;
  const allWeeks = [...weeks.values()];
  const complete: Session[][] = [];
  for (
    let i = allWeeks.length - 1;
    i >= 0 && complete.length < RECENT_WEEKS;
    i--
  ) {
    const week = allWeeks[i]!;
    if (
      over(week[0]!) &&
      week.every((s) => !s.deload && worked(s)) &&
      mostlyDone(week)
    )
      complete.push(week);
  }
  if (complete.length < RECENT_MIN_WEEKS) return null;

  const total: Partial<Record<Muscle, number>> = {};
  for (let i = 0; i < complete.length; i++) {
    const week = complete[i]!;
    for (let j = 0; j < week.length; j++) {
      const entries = week[j]!.entries;
      for (let k = 0; k < entries.length; k++) {
        const entry = entries[k]!;
        const muscle = exercise(entry.slot.exerciseId).muscleGroup;
        total[muscle] = (total[muscle] ?? 0) + doneSets(entry);
      }
    }
  }
  const sets: RecentTraining["sets"] = {};
  for (const m of muscles) {
    const average = Math.round((total[m] ?? 0) / complete.length);
    if (average) sets[m] = average;
  }
  return { weeks: complete.length, sets };
}
