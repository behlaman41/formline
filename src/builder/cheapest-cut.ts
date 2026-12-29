import type { Day, Slot } from "../model";
import { dayMinutes } from "../planning/dose";

/** The set whose removal gives the most time back. Later lifts give way first. */
export function cheapestCut(
  day: Day,
  protects: (slot: Slot) => boolean = () => false,
): { slot: Slot; saves: number } | null {
  const now = dayMinutes(day);
  return day.slots
    .filter((slot) => slot.sets > 1)
    .map((slot) => ({
      slot,
      saves:
        now -
        dayMinutes({
          ...day,
          slots: day.slots.map((s) =>
            s === slot ? { ...s, sets: s.sets - 1 } : s,
          ),
        }),
    }))
    .reduce<{ slot: Slot; saves: number } | null>((best, next) => {
      if (!best) return next;
      const [kept, keeps] = [protects(best.slot), protects(next.slot)];
      if (kept !== keeps) return kept ? next : best;
      return next.saves >= best.saves ? next : best;
    }, null);
}
