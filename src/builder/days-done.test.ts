import { describe, expect, it } from "vitest";
import { fresh } from "../session";
import { patchSlot } from "../setup/edit";
import {
  dayState,
  finishDay,
  nextOpenDay,
  readMarks,
  startDay,
} from "./days-done";
import {
  addDraftDay,
  addLift,
  addUnknown,
  copyDay,
  createDraft,
  finalPlan,
  moveDraftDay,
  moveLift,
  nameDay,
  openDay,
  removeDraftDay,
  removeLift,
  saveProblem,
  settle,
  swapLift,
  type Draft,
} from "./model";
import { changeOf, placeSlot, undoChange } from "./slot-edits";
import { copyPlan, templateDraft, templates } from "./starts";

const BENCH = "barbell-bench-press";
const SQUAT = "back-squat";
const CURL = "cable-curl";

const id = (d: Draft, i: number) => d.plan.days[i].id;
const fill = (d: Draft, i: number, ...lifts: string[]) =>
  lifts.reduce(addLift, openDay(d, id(d, i)));
const states = (d: Draft) => d.plan.days.map((day) => dayState(d, day));
const finish = (d: Draft, ...days: number[]) =>
  days.reduce((next, i) => finishDay(next, id(d, i)), d);
/** Every day has a bench press and a squat. */
const full = (count = 3) => {
  let d = createDraft(count, null);
  for (let i = 0; i < count; i++) d = fill(d, i, BENCH, SQUAT);
  return d;
};
/** Someone in the middle of looking for lifts. */
const searching = (d: Draft): Draft => ({
  ...d,
  view: "lifts",
  filter: "muscle",
  query: "row",
  muscle: "biceps",
  shortlist: "Pull",
  scroll: 400,
  muscleScroll: 300,
  searchScroll: 200,
  dayScroll: 100,
  weekScroll: 50,
});
const TOP = {
  filter: "browse",
  query: "",
  muscle: undefined,
  scroll: 0,
  muscleScroll: undefined,
  searchScroll: undefined,
  dayScroll: undefined,
};

describe("the state of a day", () => {
  it("is done only once someone says so", () => {
    const d = fill(createDraft(3, null), 0, BENCH);
    expect(states(d)).toEqual(["open", "empty", "empty"]);
    expect(states(finish(d, 0))).toEqual(["done", "empty", "empty"]);
  });

  it("starts anew in a template and in a copy of the plan", () => {
    const template = templateDraft(templates[0], null);
    expect(states(template)).toEqual(["empty", "empty"]);
    const copy = copyPlan(fresh(finalPlan(finish(full(2), 0, 1)), 1));
    expect(states(copy)).toEqual(["open", "open"]);
    expect(copy).not.toHaveProperty("done");
  });

  const first = (d: Draft) => d.plan.days[0].slots[0].id;
  const set = (d: Draft, patch: { sets?: number; increment?: number }) => ({
    ...d,
    plan: patchSlot(d.plan, id(d, 0), first(d), patch),
  });
  it.each<[string, (d: Draft) => Draft]>([
    ["a lift is added", (d) => fill(d, 0, CURL)],
    ["a lift is removed", (d) => removeLift(d, first(d))],
    ["a lift is swapped", (d) => swapLift(d, first(d), CURL)],
    ["its sets change", (d) => set(d, { sets: 5 })],
    ["its weight step changes", (d) => set(d, { increment: 1.25 })],
    [
      "the order changes",
      (d) => ({ ...d, plan: placeSlot(d.plan, first(d), 1) }),
    ],
    ["an unmatched lift is added", (d) => addUnknown(d, "Belt squat")],
  ])("is changed when %s, and done again after Undo", (_, edit) => {
    const d = finish(full(), 0);
    const done = openDay(d, id(d, 0));
    const after = settle(done, edit(done));
    expect(states(after)).toEqual(["changed", "open", "open"]);
    const at = { text: "", at: first(done), dayId: id(done, 0) };
    const back = undoChange(after, changeOf(done, after, at))!;
    expect(states(back)).toEqual(["done", "open", "open"]);
  });

  it("changes on both days when a lift moves between them", () => {
    let d = createDraft(2, null);
    d = fill(d, 0, BENCH, SQUAT);
    d = finish(fill(d, 1, CURL), 0, 1);
    expect(states(d)).toEqual(["done", "done"]);
    expect(states(moveLift(d, first(d), id(d, 1)))).toEqual([
      "changed",
      "changed",
    ]);
  });

  it("is empty without lifts, even if it was done", () => {
    let d = finish(fill(createDraft(2, null), 0, BENCH), 0);
    d = removeLift(d, first(d));
    expect(states(d)).toEqual(["empty", "empty"]);
    expect(d).not.toHaveProperty("done");
  });

  it.each([
    ["the same lift", BENCH],
    ["another lift", CURL],
  ])("starts anew with %s after its last one went", (_, lift) => {
    const d = finish(fill(createDraft(2, null), 0, BENCH), 0);
    const again = fill(removeLift(d, first(d)), 0, lift);
    expect(states(again)).toEqual(["open", "empty"]);
    expect(states(finish(again, 0))).toEqual(["done", "empty"]);
  });

  it("starts anew once the last of several lifts went, and not before", () => {
    let d = finish(full(2), 0, 1);
    d = removeLift(d, first(d));
    expect(states(d)).toEqual(["changed", "done"]);
    d = removeLift(d, first(d));
    expect(Object.keys(d.done!)).toEqual([id(d, 1)]);
    expect(states(fill(d, 0, BENCH, SQUAT))).toEqual(["open", "done"]);
  });

  it("starts anew after its last lift moved to another day", () => {
    let d = finish(fill(createDraft(2, null), 0, BENCH), 0);
    d = finish(fill(d, 1, SQUAT), 1);
    const slot = first(d);
    d = moveLift(d, slot, id(d, 1));
    expect(states(d)).toEqual(["empty", "changed"]);
    expect(Object.keys(d.done!)).toEqual([id(d, 1)]);
    // Also when that very lift comes back by hand.
    expect(states(moveLift(d, slot, id(d, 0)))).toEqual(["open", "done"]);
  });

  it("stays when a day is renamed or takes another place", () => {
    let d = finish(full(), 0);
    d = nameDay(d, id(d, 0), "Upper", true);
    d = moveDraftDay(d, id(d, 0), 2);
    expect(states(d)).toEqual(["open", "open", "done"]);
    expect(states(addDraftDay(d)!)).toEqual(["open", "open", "done", "empty"]);
  });

  it("does not come along with a copy, or stay for what is copied in", () => {
    let d = finish(fill(createDraft(2, null), 0, BENCH), 0);
    expect(states(copyDay(d, id(d, 0), id(d, 1)))).toEqual(["done", "open"]);
    // The very same lifts, but nobody finished this copy.
    d = finish(fill(d, 1, BENCH), 1);
    d = removeLift(d, d.plan.days[1].slots[0].id);
    expect(states(copyDay(d, id(d, 0), id(d, 1)))).toEqual(["done", "open"]);
  });

  it("goes with a removed day, and leaves the others", () => {
    const d = finish(full(4), 0, 1);
    const less = removeDraftDay(d, id(d, 0));
    expect(Object.keys(less.done!)).toEqual([id(d, 1)]);
    expect(removeDraftDay(less, id(d, 1))).not.toHaveProperty("done");
    expect(states(d)).toEqual(["done", "done", "open", "open"]);
  });

  it("neither stops a save nor reaches the plan", () => {
    const d = full(2);
    const done = finish(d, 0);
    expect(saveProblem(d)).toBeNull();
    expect(saveProblem(done)).toBeNull();
    expect(finalPlan(done)).toEqual(finalPlan(d));
  });
});

describe("the next open day", () => {
  it("comes after this one, goes round, and leaves out itself and the done", () => {
    const d = full(4);
    expect(nextOpenDay(d, id(d, 1))?.id).toBe(id(d, 2));
    expect(nextOpenDay(d, id(d, 3))?.id).toBe(id(d, 0));
    expect(nextOpenDay(finish(d, 2, 3), id(d, 1))?.id).toBe(id(d, 0));
    // The only open day is this one.
    expect(nextOpenDay(finish(d, 0, 2, 3), id(d, 1))).toBeNull();
  });

  it("can be a day that was done and has changed", () => {
    const d = finish(full(2), 0, 1);
    const after = fill(d, 0, CURL);
    expect(nextOpenDay(after, id(d, 1))?.id).toBe(id(d, 0));
  });
});

describe("finishing a day", () => {
  it("opens the next empty day on lifts that suit it, from the top", () => {
    let d = createDraft(3, null);
    d = nameDay(fill(d, 0, BENCH), id(d, 1), "Lower", true);
    const next = finishDay(searching(d), id(d, 0));
    expect(next).toMatchObject({
      ...TOP,
      dayId: id(d, 1),
      view: "lifts",
      shortlist: "Lower",
    });
    expect(states(next)).toEqual(["done", "empty", "empty"]);
  });

  it("offers no other day's lifts to a day without a shape", () => {
    const d = fill(createDraft(2, null), 0, BENCH);
    const next = finishDay(searching(d), id(d, 0));
    expect(next).toMatchObject({ ...TOP, view: "lifts" });
    expect(next.shortlist).toBeUndefined();
  });

  it("opens a day that was started as a day", () => {
    const d = full();
    expect(finishDay(searching(d), id(d, 0))).toMatchObject({
      ...TOP,
      dayId: id(d, 1),
      view: "day",
    });
  });

  it("opens Week at its top after the last one", () => {
    const d = finish(full(), 0, 2);
    const last = finishDay(searching(d), id(d, 1));
    expect(last).toMatchObject({ ...TOP, dayId: id(d, 1), view: "week" });
    expect(last.weekScroll).toBeUndefined();
    expect(last.shortlist).toBeUndefined();
    expect(states(last)).toEqual(["done", "done", "done"]);
  });

  it("goes on from a day that is done already", () => {
    const marked = finish(full(), 0);
    const d = openDay(marked, id(marked, 0));
    const again = finishDay(d, id(d, 0));
    expect(again.dayId).toBe(id(d, 1));
    expect(again.done).toEqual(d.done);
  });

  it("does nothing for a day that is gone, empty or has no match", () => {
    const d = createDraft(2, null);
    expect(finishDay(d, "gone")).toBe(d);
    expect(finishDay(d, id(d, 0))).toBe(d);
    const unmatched = addUnknown(fill(d, 0, BENCH), "Belt squat");
    expect(finishDay(unmatched, id(d, 0))).toBe(unmatched);
  });
});

describe("starting a day from Week", () => {
  it("opens an empty day on its own lifts and marks nothing", () => {
    let d = finish(fill(createDraft(3, null), 0, BENCH), 0);
    d = nameDay(d, id(d, 2), "Push", true);
    const next = startDay({ ...searching(d), view: "week" }, id(d, 2));
    expect(next).toMatchObject({
      ...TOP,
      dayId: id(d, 2),
      view: "lifts",
      shortlist: "Push",
    });
    expect(next.done).toBe(d.done);
  });

  it("does nothing for a day that is gone or has lifts", () => {
    const d = full(2);
    expect(startDay(d, "gone")).toBe(d);
    expect(startDay(d, id(d, 1))).toBe(d);
  });
});

describe("marks that were stored", () => {
  // Both have lifts, so only the mark itself can be a reason to drop it.
  const { days } = full(2).plan;
  const good = `[["${BENCH}",3,null],["${CURL}",2,1.25]]`;
  it("are kept for days that are there", () => {
    expect(readMarks({ [days[0].id]: good, gone: good }, days)).toEqual({
      [days[0].id]: good,
    });
  });

  it("are dropped for a day without lifts", () => {
    const [first, second] = days;
    const stored = { [first.id]: good, [second.id]: good };
    const now = [{ ...first, slots: [] }, second];
    expect(readMarks(stored, now)).toEqual({ [second.id]: good });
    expect(readMarks({ [first.id]: good }, now)).toBeUndefined();
  });

  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["null", null],
    ["a list", [good]],
    ["text", good],
    ...[
      true,
      "",
      "{",
      "[]",
      "{}",
      "[null]",
      '[["dip",3]]',
      '[["",3,null]]',
      '[["dip","3",null]]',
      '[["dip",3,"1"]]',
      '[ ["dip",3,null] ]',
    ].map((mark): [string, unknown] => [
      `the mark ${mark}`,
      { [days[0].id]: mark },
    ]),
  ])("are dropped when they are %s", (_, value) => {
    expect(readMarks(value, days)).toBeUndefined();
  });
});
