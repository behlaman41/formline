import type { Profile, TrainingDay } from "../model";
import { sum } from "./dose";

const NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const dayName = (weekday: number) => NAMES[weekday] ?? "";

/** Days from one weekday to the next time the other comes round, 1 to 7. */
export const daysBetween = (from: number, to: number) =>
  (to - from + 7) % 7 || 7;

/**
 * Pairs of positions trained on consecutive dates, including Sunday to Monday.
 * Empty without a calendar, because the spacing is then unknown.
 */
export function neighbours(
  schedule: TrainingDay[] | undefined,
  used: number[],
): [number, number][] {
  if (!schedule || used.length < 2) return [];
  return used.flatMap((from, i): [number, number][] => {
    const to = used[(i + 1) % used.length];
    const [a, b] = [schedule[from], schedule[to]];
    return a && b && daysBetween(a.weekday, b.weekday) === 1
      ? [[from, to]]
      : [];
  });
}

/** A usable calendar, or undefined when it cannot match the training days. */
export function readSchedule(
  profile: Profile,
  days: number,
): TrainingDay[] | undefined {
  const { schedule } = profile;
  if (!schedule || schedule.length !== days) return undefined;
  if (
    schedule.some(
      (d) =>
        !Number.isInteger(d.weekday) ||
        d.weekday < 0 ||
        d.weekday > 6 ||
        !Number.isFinite(d.minutes),
    ) ||
    new Set(schedule.map((d) => d.weekday)).size !== schedule.length
  )
    return undefined;
  return schedule
    .map((d) => ({
      weekday: d.weekday,
      minutes: Math.min(120, Math.max(20, Math.floor(d.minutes))),
    }))
    .sort((a, b) => a.weekday - b.weekday);
}

/** Which of the chosen days to use when fewer are needed, best spread first. */
export function daySets(schedule: TrainingDay[], count: number): number[][] {
  const found: number[][] = [];
  const choose = (from: number, chosen: number[]) => {
    if (chosen.length === count) found.push(chosen);
    else
      for (let i = from; i < schedule.length; i++)
        choose(i + 1, [...chosen, i]);
  };
  choose(0, []);
  const rate = (days: number[]) => {
    const gaps = days.map((d, i) =>
      daysBetween(
        schedule[d].weekday,
        schedule[days[(i + 1) % days.length]].weekday,
      ),
    );
    return [Math.min(...gaps), sum(days.map((d) => schedule[d].minutes))];
  };
  return found
    .map((days) => ({ days, rate: rate(days) }))
    .sort((a, b) => b.rate[0] - a.rate[0] || b.rate[1] - a.rate[1])
    .map((x) => x.days);
}
