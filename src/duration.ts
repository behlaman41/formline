import type { Day, LoggedSet, Session } from "./model";

/**
 * When a workout was. One that is finished the next day still belongs to the
 * day it was started. Only one workout is ever open, so the log, which is in
 * the order they were finished, is in this order too.
 */
export const at = (session: Session) => session.startedAt;

export const isLogged = (set: LoggedSet | "skip" | null): set is LoggedSet =>
  set !== null && set !== "skip";

export function sessionStats(session: Session) {
  let logged = 0;
  let planned = 0;
  const entries = session.entries;
  for (let i = 0; i < entries.length; i++) {
    const sets = entries[i]!.sets;
    planned += sets.length;
    for (let j = 0; j < sets.length; j++) if (isLogged(sets[j]!)) logged++;
  }
  const minutes = Math.round(
    ((session.finishedAt ?? session.startedAt) - session.startedAt) / 60_000,
  );
  return {
    logged,
    planned,
    // A workout left open overnight says nothing about training time.
    minutes: minutes >= 1 && minutes <= 240 ? minutes : null,
  };
}

/** Recent elapsed minutes only for the very same work. Never infer pace
 * from an open, incomplete, interrupted, unusually variable or lighter day.
 * `blockId` keeps only sessions of that block. */
export function usualMinutes(day: Day, history: Session[], blockId?: string) {
  const times: number[] = [];
  for (let i = history.length - 1; i >= 0 && times.length < 5; i--) {
    const s = history[i]!;
    if (s.dayId !== day.id || s.deload || s.finishedAt == null) continue;
    if (blockId !== undefined && s.blockId !== blockId) continue;
    if (
      s.entries.length !== day.slots.length ||
      s.entries.some((entry, index) => {
        const slot = day.slots[index]!;
        return (
          slot.exerciseId !== entry.slot.exerciseId ||
          slot.id !== entry.slot.id ||
          slot.sets !== entry.target.sets ||
          slot.sets !== entry.sets.length ||
          entry.sets.some(
            (set) =>
              !isLogged(set) ||
              set.partial ||
              !set.reps ||
              set.stop === "interrupted" ||
              set.stop === "discomfort",
          )
        );
      })
    )
      continue;
    const { minutes } = sessionStats(s);
    if (minutes !== null) times.push(minutes);
  }
  if (times.length < 3) return null;
  times.sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const median = Math.round((times[mid]! + times[times.length - 1 - mid]!) / 2);
  if (times.at(-1)! - times[0]! > median / 3) return null;
  return { minutes: median, samples: times.length };
}
