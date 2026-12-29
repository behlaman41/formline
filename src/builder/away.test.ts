import { describe, expect, test } from "vitest";
import { createAway } from "./away";
import { addLift, createDraft, openDay, removeLift, type Draft } from "./model";
import { keepFinding, review, unkeepFinding } from "./review";
import { reviewWeek } from "./week-observations";

/** Two days, of which the first takes far too long. */
const long = [
  "barbell-bench-press",
  "machine-chest-press",
  "push-up",
  "lat-pulldown",
  "seated-cable-row",
  "cable-curl",
  "back-squat",
  "leg-press",
  "overhead-press",
  "deadlift",
];
const start = ((): Draft => {
  const empty = createDraft(2, null);
  const [a, b] = empty.plan.days;
  const one = long.reduce(addLift, openDay(empty, a.id));
  return ["back-squat", "pull-up"].reduce(addLift, openDay(one, b.id));
})();
const inReview = review(start).findings.find((x) => x.kind === "time")!;
const onWeek = reviewWeek(start).find((x) => x.id.startsWith("time:"))!.id;

/** One draft on the device, and a Week in each window that shows it. */
function device(first: Draft) {
  let stored = first;
  const windows: ReturnType<typeof createAway>[] = [];
  return {
    get draft() {
      return stored;
    },
    open() {
      const away = createAway();
      windows.push(away);
      away.read(stored);
      return {
        away,
        put(next: Draft) {
          // Through storage, so nobody gets the same object back.
          stored = JSON.parse(JSON.stringify(away.write(stored, next)));
          for (const one of windows) one.read(stored);
        },
      };
    },
  };
}

describe("Week in two windows", () => {
  test("what one lets be said again stays so after the other writes", () => {
    const shared = device(start);
    const [a, b] = [shared.open(), shared.open()];
    a.put(keepFinding(shared.draft, inReview.id));
    expect(shared.draft.dismissed).toEqual([onWeek]);
    expect(b.away.has(onWeek)).toBe(true);

    a.put(unkeepFinding(shared.draft, inReview.id));
    expect(b.away.has(onWeek)).toBe(false);
    // No more than a new place, as after a scroll.
    b.put({ ...shared.draft, weekScroll: 40 });
    expect(shared.draft.kept ?? []).toEqual([]);
    expect(shared.draft.dismissed ?? []).toEqual([]);
    expect(a.away.has(onWeek)).toBe(false);
  });

  test("what was put away and is not stored yet stays away", () => {
    const shared = device(start);
    const [a, b] = [shared.open(), shared.open()];
    b.away.add(onWeek);
    a.put({ ...shared.draft, weekScroll: 40 });
    expect(b.away.has(onWeek)).toBe(true);
    b.put(shared.draft);
    expect(shared.draft.kept).toEqual([inReview.id]);
    expect(a.away.has(onWeek)).toBe(true);
  });

  test("what no longer applies is remembered until an Undo", () => {
    const shared = device(start);
    const [a, b] = [shared.open(), shared.open()];
    b.away.add(onWeek);
    b.put(shared.draft);
    const before = shared.draft;
    const { slots } = before.plan.days[0];
    a.put(slots.slice(2).reduce((d, s) => removeLift(d, s.id), before));
    expect(shared.draft.dismissed ?? []).not.toContain(onWeek);
    b.put({ ...before, dismissed: undefined });
    expect(shared.draft.dismissed).toContain(onWeek);
  });
});
