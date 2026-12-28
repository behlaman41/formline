import { dayMinutes } from "../planning/dose";
import { patchSlot, renameDay } from "../setup/edit";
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
import {
  changeOf,
  conflict,
  destinations,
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

  test("other days show what they would become, and refuse a second one", () => {
    const calf = slotOf(start, 0, "standing-calf-raise");
    const [second, third] = destinations(start.plan, calf);
    expect(second).toMatchObject({ number: 2, taken: true });
    expect(third).toMatchObject({ number: 3, taken: false, limit: 60 });
    const moved = moveLift(start, calf, third.day.id);
    expect(third.to).toBe(minutesOf(moved.plan, third.day.id));
    expect(third.to).toBeGreaterThan(third.from);
    expect(destinations(start.plan, "nothing")).toEqual([]);
  });

  test("a range says when it is for each side", () => {
    expect(range(exercise("romanian-deadlift"))).toBe("8–12");
    expect(range(exercise("dumbbell-row"))).toMatch(/ a side$/);
  });

  test("says why a lift does not fit the setup", () => {
    const { profile } = start.plan;
    const incline = exercise("incline-dumbbell-press");
    expect(conflict(profile, incline)).toBeNull();
    expect(conflict({ ...profile, accessories: [] }, incline)).toBe(
      "Not in your equipment: incline bench.",
    );
    expect(conflict({ ...profile, excluded: [incline.id] }, incline)).toBe(
      "On your avoid list.",
    );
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
