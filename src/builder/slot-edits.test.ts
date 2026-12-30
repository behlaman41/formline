import { dayMinutes } from "../planning/dose";
import { patchSlot, renameDay } from "../setup/edit";
import { dayState, finishDay } from "./days-done";
import {
  addLift,
  addUnknown,
  createDraft,
  moveLift,
  nameDay,
  openDay,
  removeLift,
  swapLift,
  type Draft,
} from "./model";
import { applyFinding, review } from "./review";
import {
  changeOf,
  findSlot,
  liftOf,
  minutesOf,
  nameOf,
  placeSlot,
  range,
  readStep,
  suggestedSlots,
  undoChange,
  weekSets,
  withSlots,
} from "./slot-edits";
import { exercise } from "../model";

const LOWER = [
  "back-squat",
  "romanian-deadlift",
  "leg-extension",
  "lying-leg-curl",
  "standing-calf-raise",
];
const fill = (draft: Draft, day: number, ids: string[]) =>
  ids.reduce(addLift, openDay(draft, draft.plan.days[day].id));
const ids = (draft: Draft, day: number) =>
  draft.plan.days[day].slots.map((s) => s.exerciseId);
const slotOf = (draft: Draft, day: number, id: string) =>
  draft.plan.days[day].slots.find((s) => s.exerciseId === id)!.id;

/** Two leg days, and one day with a lift that has no match yet. */
function week(): Draft {
  const two = fill(fill(createDraft(3, null), 0, LOWER), 1, LOWER);
  return addUnknown(
    openDay(fill(two, 2, ["leg-press"]), two.plan.days[2].id),
    "Belt squat",
  );
}
const start = week();
const frozen = JSON.stringify(start);
afterEach(() => expect(JSON.stringify(start)).toBe(frozen));

describe("numbers", () => {
  test("another set answers in the week and in the day", () => {
    const day = start.plan.days[1].id;
    const rdl = slotOf(start, 1, "romanian-deadlift");
    const next = patchSlot(start.plan, day, rdl, { sets: 4 });
    expect(weekSets(start.plan, "hamstrings")).toBe(12);
    expect(weekSets(next, "hamstrings")).toBe(13);
    expect([minutesOf(start.plan, day), minutesOf(next, day)]).toEqual([
      46, 49,
    ]);
  });

  test("a lift without a match adds no sets and no time", () => {
    const [, , third] = start.plan.days;
    const [press, belt] = third.slots;
    expect(liftOf(belt)).toBeNull();
    expect(nameOf(start, belt)).toBe("Belt squat");
    expect(minutesOf(start.plan, third.id)).toBe(
      dayMinutes({ ...third, slots: [press] }),
    );
    expect(weekSets(start.plan, "quads")).toBe(15);
  });

  test("a range says when it is for each side", () => {
    expect(range(exercise("romanian-deadlift"))).toBe("8–12");
    expect(range(exercise("dumbbell-row"))).toMatch(/ a side$/);
  });
});

describe("weight step", () => {
  test("takes a usable number, and the library's own for nothing", () => {
    expect(readStep("1,25", 2.5)).toEqual({ increment: 1.25 });
    expect(readStep(" ", 2.5)).toEqual({ increment: undefined });
    expect(readStep("2.50", 2.5)).toEqual({ increment: undefined });
    expect(readStep("0", 0)).toEqual({ increment: undefined });
  });
  test("refuses the rest", () => {
    for (const text of ["0", "-1", "51", "2.", "x"])
      expect(readStep(text, 2.5)).toBeNull();
  });
});

describe("order", () => {
  test("a lift gets the number that was chosen for it", () => {
    const rdl = slotOf(start, 1, "romanian-deadlift");
    const first = placeSlot(start.plan, rdl, 0);
    expect(first.days[1].slots.map((s) => s.exerciseId)).toEqual([
      "romanian-deadlift",
      "back-squat",
      ...LOWER.slice(2),
    ]);
    expect(first.days[0]).toBe(start.plan.days[0]);
    expect(placeSlot(first, rdl, 4).days[1].slots[4].id).toBe(rdl);
    expect(placeSlot(start.plan, rdl, 1)).toBe(start.plan);
  });

  test("a suggestion leaves unmatched lifts where they are", () => {
    let draft = openDay(createDraft(2, null), "none");
    draft = addLift(draft, "cable-curl");
    draft = addUnknown(draft, "Belt squat");
    draft = addLift(draft, "seated-cable-row");
    const [day] = draft.plan.days;
    const next = suggestedSlots(draft.plan, day.id)!;
    expect(next.map((s) => nameOf(draft, s))).toEqual([
      "Seated Cable Row",
      "Belt squat",
      "Cable Curl",
    ]);
    expect(
      suggestedSlots(withSlots(draft.plan, day.id, next), day.id),
    ).toBeNull();
  });
});

describe("undo", () => {
  const record = (next: Draft, at: string, day = 0) =>
    changeOf(start, next, { text: "", at, dayId: start.plan.days[day].id });

  test("a removed lift returns to its place, whatever else changed", () => {
    const squat = slotOf(start, 0, "back-squat");
    const removed = removeLift(start, squat);
    const change = record(removed, squat);
    expect(change.gone).toBe(0);
    const [first, second, third] = removed.plan.days;
    let later = nameDay(removed, first.id, "Legs", false);
    later = openDay(later, third.id);
    later = { ...later, query: "row" };
    const back = undoChange(later, change)!;
    expect(ids(back, 0)).toEqual(LOWER);
    expect(back.plan.days[0].slots).toEqual(start.plan.days[0].slots);
    expect(back.plan.days[0].name).toBe("Legs");
    expect(back.plan.days[1]).toEqual(second);
    expect([back.dayId, back.query]).toEqual([third.id, "row"]);
  });

  test("a move is taken back on both days", () => {
    const calf = slotOf(start, 0, "standing-calf-raise");
    const moved = moveLift(start, calf, start.plan.days[2].id);
    const change = record(moved, calf);
    expect(change).toMatchObject({ gone: 4 });
    expect(change.days).toHaveLength(2);
    expect(undoChange(moved, change)!.plan.days).toEqual(start.plan.days);
  });

  test("an unmatched name comes back with its lift", () => {
    const belt = start.plan.days[2].slots[1].id;
    for (const next of [
      removeLift(start, belt),
      swapLift(start, belt, "hack-squat"),
    ]) {
      expect(next.unknown).toEqual({});
      expect(undoChange(next, record(next, belt, 2))).toEqual(start);
    }
  });

  test("a swap keeps its row", () => {
    const curl = slotOf(start, 0, "lying-leg-curl");
    const swapped = swapLift(start, curl, "seated-leg-curl");
    const change = record(swapped, curl);
    expect(change.gone).toBeUndefined();
    expect(findSlot(swapped.plan, curl)!.index).toBe(3);
    expect(undoChange(swapped, change)!.plan.days).toEqual(start.plan.days);
  });

  test("gives way to a later change on the same day", () => {
    const squat = slotOf(start, 0, "back-squat");
    const removed = removeLift(start, squat);
    const change = record(removed, squat);
    const { id, slots } = removed.plan.days[0];
    const later = {
      ...removed,
      plan: patchSlot(removed.plan, id, slots[0].id, { sets: 5 }),
    };
    expect(undoChange(later, change)).toBeNull();
    const renamed = { ...removed, plan: renameDay(removed.plan, id, "A") };
    expect(undoChange(renamed, change)).not.toBeNull();
    const gone = {
      ...removed,
      plan: { ...removed.plan, days: removed.plan.days.slice(1) },
    };
    expect(undoChange(gone, change)).toBeNull();
  });
});

describe("undo on a day that was done", () => {
  const states = (d: Draft) => d.plan.days.map((day) => dayState(d, day));
  const finish = (d: Draft, day: number) => finishDay(d, d.plan.days[day].id);
  const first = (d: Draft, day = 0) => d.plan.days[day].slots[0].id;
  const record = (before: Draft, after: Draft, at: string) =>
    changeOf(before, after, { text: "", at, dayId: before.plan.days[0].id });
  /** One lift on the first day, which is done, and none on the second. */
  const one = finish(fill(createDraft(2, null), 0, ["back-squat"]), 0);

  test("its last lift comes back with the mark", () => {
    const removed = removeLift(one, first(one));
    const change = record(one, removed, first(one));
    expect(states(removed)).toEqual(["empty", "empty"]);
    expect(undoChange(removed, change)).toEqual(one);
  });

  test("only its own mark comes back, and later ones stay", () => {
    const removed = removeLift(one, first(one));
    const change = record(one, removed, first(one));
    const later = finish(fill(removed, 1, ["leg-press"]), 1);
    const back = undoChange(later, change)!;
    expect(states(back)).toEqual(["done", "done"]);
    expect(back.done).toEqual({ ...later.done, ...one.done });
  });

  test("a day that had changed is changed again, not done", () => {
    const changed = fill(one, 0, ["leg-press"]);
    const less = removeLift(changed, first(changed));
    expect(states(less)).toEqual(["changed", "empty"]);
    const removed = removeLift(less, first(less));
    const back = undoChange(removed, record(less, removed, first(less)))!;
    expect(states(back)).toEqual(["changed", "empty"]);
  });

  test("a day that was only started gets no mark", () => {
    const { done: _, ...open } = one;
    const removed = removeLift(open, first(open));
    const change = record(open, removed, first(open));
    expect(change.marks).toBeUndefined();
    const back = undoChange(removed, change)!;
    expect(states(back)).toEqual(["open", "empty"]);
    expect(back).not.toHaveProperty("done");
  });

  test("a lift added since keeps both the change and the mark away", () => {
    const removed = removeLift(one, first(one));
    const change = record(one, removed, first(one));
    const later = fill(removed, 0, ["back-squat"]);
    expect(undoChange(later, change)).toBeNull();
    expect(states(later)).toEqual(["open", "empty"]);
  });

  test("a move of the last lift is taken back with both marks", () => {
    const two = finish(fill(one, 1, ["leg-press"]), 1);
    const moved = moveLift(two, first(two), two.plan.days[1].id);
    expect(states(moved)).toEqual(["empty", "changed"]);
    const back = undoChange(moved, record(two, moved, first(two)))!;
    expect(back.plan).toEqual(two.plan);
    expect(back.done).toEqual(two.done);
    expect(states(back)).toEqual(["done", "done"]);
  });

  test("a day that it empties loses the mark it got since", () => {
    const moved = moveLift(one, first(one), one.plan.days[1].id);
    const change = record(one, moved, first(one));
    const later = finish(moved, 1);
    expect(states(later)).toEqual(["empty", "done"]);
    const back = undoChange(later, change)!;
    expect(back.done).toEqual(one.done);
    expect(states(fill(back, 1, ["back-squat"]))).toEqual(["done", "open"]);
  });

  test("a review that swaps the only lift of a finished day keeps its mark", () => {
    const { plan, ...rest } = fill(
      fill(fill(createDraft(3, null), 0, ["reverse-pec-deck"]), 1, [
        "incline-barbell-press",
        "cable-fly",
        "machine-lateral-raise",
      ]),
      2,
      ["pull-up", "seated-cable-row", "barbell-curl"],
    );
    const schedule = [0, 2, 4].map((weekday) => ({ weekday, minutes: 15 }));
    const week = finish(
      {
        ...rest,
        plan: { ...plan, profile: { ...plan.profile, schedule } },
      },
      0,
    );
    // Out first, then in, so the day is empty for a moment.
    const finding = review(week).findings.find(
      ({ change }) =>
        change?.edits[0].kind === "remove" &&
        change.edits[0].slotId === first(week) &&
        change.edits[1]?.kind === "add",
    )!;
    const swapped = applyFinding(week, finding);
    expect(ids(swapped, 0)).toEqual(["leg-press"]);
    expect(states(swapped)[0]).toBe("changed");
    const back = undoChange(swapped, record(week, swapped, finding.id))!;
    expect(back.plan).toEqual(week.plan);
    expect(back.done).toEqual(week.done);
    expect(states(back)[0]).toBe("done");
  });
});
