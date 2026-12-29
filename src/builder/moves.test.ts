import { describe, expect, it } from "vitest";
import { patchSlot } from "../setup/edit";
import {
  addLift,
  addUnknown,
  createDraft,
  moveLift,
  type Draft,
} from "./model";
import { orderNote } from "../setup/order";
import { compareMoves } from "./moves";
import { changeOf, minutesOf, undoChange, weekSets } from "./slot-edits";

const ARMS = ["db-lateral-raise", "cable-curl", "triceps-pushdown"];
const PULLS = ["seated-cable-row", "lat-pulldown"];
const LEGS = ["back-squat", "romanian-deadlift", "leg-extension"];
/** Upper A, Lower A, Upper B and Lower B of design/builder/proposal.md. */
const WEEK = [
  ["barbell-bench-press", ...PULLS, ...ARMS],
  [...LEGS, "seated-leg-curl", "standing-calf-raise"],
  ["incline-dumbbell-press", ...PULLS, ...ARMS],
  [
    "romanian-deadlift",
    "back-squat",
    "leg-extension",
    "lying-leg-curl",
    "standing-calf-raise",
  ],
];
const build = (...days: string[][]): Draft =>
  days.reduce<Draft>(
    (draft, lifts, i) =>
      lifts.reduce(addLift, { ...draft, dayId: draft.plan.days[i].id }),
    createDraft(days.length, null),
  );
const slotOf = (draft: Draft, day: number, id: string) =>
  draft.plan.days[day].slots.find((s) => s.exerciseId === id)!.id;
const withProfile = (
  draft: Draft,
  profile: Partial<Draft["plan"]["profile"]>,
): Draft => ({
  ...draft,
  plan: { ...draft.plan, profile: { ...draft.plan.profile, ...profile } },
});
const compare = (draft: Draft, day: number, id: string, next = draft) =>
  compareMoves(draft, next, slotOf(draft, day, id))!;

describe("Cable Curl from Upper A in the week of the proposal", () => {
  const four = build(...WEEK);
  // The fourth day has one more hinge set there.
  const draft = {
    ...four,
    plan: patchSlot(
      four.plan,
      four.plan.days[3].id,
      slotOf(four, 3, "romanian-deadlift"),
      { sets: 4 },
    ),
  };
  const kept = JSON.stringify(draft);
  const { from, to } = compare(draft, 0, "cable-curl");
  const [lowerA, upperB, lowerB] = to;

  it("has the minutes and sets that the proposal gives", () => {
    expect(from).toMatchObject({
      minutes: { was: 56, now: 49 },
      sets: { was: 3, now: 0 },
      limit: 60,
    });
    expect(lowerA).toMatchObject({
      number: 2,
      minutes: { was: 46, now: 53 },
      sets: { was: 0, now: 3 },
      limit: 60,
      taken: false,
    });
    expect(lowerB).toMatchObject({ number: 4, minutes: { was: 49, now: 56 } });
  });

  it("refuses the day that has it, and says what the others would become", () => {
    expect(upperB).toMatchObject({ number: 3, taken: true, effects: [] });
    expect([lowerA.kind, lowerB.kind]).toEqual(["legs", "legs"]);
    // Neither is a day for arms, so the one with the most time is only that.
    expect(to.map((x) => x.pick)).toEqual(["room", undefined, undefined]);
  });

  it("is what the move then does, and one Undo takes all of it back", () => {
    const id = slotOf(draft, 0, "cable-curl");
    const moved = moveLift(draft, id, lowerA.day.id);
    expect(minutesOf(moved.plan, draft.plan.days[0].id)).toBe(49);
    expect(minutesOf(moved.plan, lowerA.day.id)).toBe(53);
    expect(weekSets(draft.plan, "biceps")).toBe(6);
    expect(weekSets(moved.plan, "biceps")).toBe(6);
    expect(moved.plan.days[1].slots.at(-1)).toEqual(
      draft.plan.days[0].slots[4],
    );
    const at = { text: "", at: id, dayId: draft.plan.days[0].id };
    expect(undoChange(moved, changeOf(draft, moved, at))!.plan).toEqual(
      draft.plan,
    );
    expect(JSON.stringify(draft)).toBe(kept);
  });

  it("counts sets that are not kept yet against the week that is", () => {
    const id = slotOf(draft, 0, "cable-curl");
    const more = {
      ...draft,
      plan: patchSlot(draft.plan, draft.plan.days[0].id, id, {
        sets: 5,
        increment: 1.25,
      }),
    };
    const next = compareMoves(draft, more, id)!;
    expect(next.from).toMatchObject({
      minutes: { was: 56, now: 49 },
      sets: { was: 3, now: 0 },
    });
    expect(next.to[0]).toMatchObject({
      minutes: { was: 46, now: 57 },
      sets: { was: 0, now: 5 },
    });
    const moved = moveLift(more, id, next.to[0].day.id);
    expect(weekSets(moved.plan, "biceps")).toBe(8);
    expect(moved.plan.days[1].slots.at(-1)).toEqual({
      id,
      exerciseId: "cable-curl",
      sets: 5,
      increment: 1.25,
    });
    const at = { text: "", at: id, dayId: draft.plan.days[0].id };
    expect(undoChange(moved, changeOf(draft, moved, at))!.plan).toEqual(
      draft.plan,
    );
  });
});

describe("which day comes first", () => {
  const picks = (draft: Draft, id: string, day = 0) =>
    compare(draft, day, id).to.map((x) => x.pick);

  it("prefers a day for that half of the body over one with more time", () => {
    const draft = build(
      ["barbell-bench-press", "cable-curl"],
      ["leg-extension"],
      ["seated-cable-row", "lat-pulldown", "overhead-press"],
    );
    const { to } = compare(draft, 0, "cable-curl");
    expect(to[0].minutes.now).toBeLessThan(to[1].minutes.now);
    expect(to.map((x) => x.kind)).toEqual(["legs", "same"]);
    expect(to.map((x) => x.pick)).toEqual([undefined, "match"]);
  });

  it("goes by the work and not by the name", () => {
    const draft = build(["cable-curl"], ["back-squat"], ["seated-cable-row"]);
    draft.plan.days[1].name = "Upper";
    draft.plan.days[2].name = "Lower";
    const { to } = compare(draft, 0, "cable-curl");
    expect(to.map((x) => x.kind)).toEqual(["legs", "same"]);
    expect(picks(draft, "cable-curl")).toEqual([undefined, "match"]);
    expect(compare(draft, 1, "back-squat").to[1].kind).toBe("upper");
  });

  it("knows an empty day, and a muscle that is there already", () => {
    const draft = build(
      ["barbell-curl"],
      [],
      [...LEGS, "standing-calf-raise", "cable-curl"],
    );
    const { to } = compare(draft, 0, "barbell-curl");
    expect(to.map((x) => x.kind)).toEqual(["empty", "same"]);
    expect(to[1].sets).toEqual({ was: 3, now: 6 });
  });

  it("does not call a day a match for a name that nothing is known of", () => {
    const draft = build(["cable-curl"], [], []);
    const open = addUnknown(
      { ...draft, dayId: draft.plan.days[1].id },
      "Belt squat",
    );
    const { to } = compare(open, 0, "cable-curl");
    expect(to.map((x) => x.kind)).toEqual(["empty", "empty"]);
    expect(to.map((x) => x.pick)).toEqual(["room", undefined]);
  });

  it("has nothing to put first when no day has room", () => {
    const full = withProfile(build(...WEEK), { minutes: 45 });
    const { to } = compare(full, 0, "cable-curl");
    expect(to[0]).toMatchObject({ limit: 45, minutes: { was: 46, now: 53 } });
    expect(to.some((x) => x.pick)).toBe(false);
  });

  it("takes the limit of each place in the week", () => {
    const schedule = [60, 50, 60, 90].map((minutes, i) => ({
      weekday: i * 2 - (i > 2 ? 1 : 0),
      minutes,
    }));
    const { from, to } = compare(
      withProfile(build(...WEEK), { schedule }),
      0,
      "cable-curl",
    );
    expect([from, ...to].map((x) => x.limit)).toEqual([60, 50, 60, 90]);
    expect(to.map((x) => x.pick)).toEqual([undefined, undefined, "room"]);
  });
});

describe("what else a move brings", () => {
  const effects = (draft: Draft, id: string) =>
    compare(draft, 0, id).to.map((x) => x.effects);

  it("says so when an earlier lift would tire it", () => {
    const draft = build(
      ["seated-cable-row"],
      ["barbell-bench-press", "cable-curl"],
      ["barbell-bench-press"],
    );
    const { to } = compare(draft, 0, "seated-cable-row");
    expect(to[0].effects).toEqual([
      "Comes after Cable Curl, so you may manage fewer reps.",
    ]);
    // With as good a day that has no such lift, that one comes first.
    expect(to.map((x) => x.pick)).toEqual([undefined, "match"]);
  });

  it("lets a lighter press follow a close-grip bench, as the order does", () => {
    const draft = build(["dumbbell-bench-press"], ["close-grip-bench"]);
    const id = slotOf(draft, 0, "dumbbell-bench-press");
    const [to] = compareMoves(draft, draft, id)!.to;
    const { plan } = moveLift(draft, id, draft.plan.days[1].id);
    expect(orderNote(plan.days[1])).toBeNull();
    expect(to.effects).toEqual([]);
    // A barbell press still goes first.
    const heavy = build(["barbell-bench-press"], ["close-grip-bench"]);
    expect(effects(heavy, "barbell-bench-press")).toEqual([
      ["Comes after Close-Grip Bench Press, so you may manage fewer reps."],
    ]);
  });

  it("says when days in a row would train the muscle, and only with dates", () => {
    const draft = build(["cable-curl"], ["back-squat"], ["barbell-curl"]);
    const on = (...weekdays: number[]) =>
      withProfile(draft, {
        schedule: weekdays.map((weekday) => ({ weekday, minutes: 60 })),
      });
    expect(effects(draft, "cable-curl")).toEqual([[], []]);
    expect(effects(on(0, 2, 3), "cable-curl")).toEqual([
      ["Biceps on Wednesday and Thursday."],
      [],
    ]);
    // They are in a row already, so a move away is no news for the other day.
    expect(effects(on(1, 5, 2), "cable-curl")).toEqual([[], []]);
  });

  it("says when a day gets a third lift that does the same, or too much", () => {
    const draft = build(
      ["machine-chest-press"],
      ["barbell-bench-press", "incline-dumbbell-press"],
      ["barbell-bench-press"],
    );
    expect(effects(draft, "machine-chest-press")).toEqual([
      ["Three chest presses, 9 sets."],
      [],
    ]);
    const { id, slots } = draft.plan.days[1];
    const heavy = slots.reduce<Draft>(
      (d, s) => ({ ...d, plan: patchSlot(d.plan, id, s.id, { sets: 6 }) }),
      draft,
    );
    expect(effects(heavy, "machine-chest-press")[0]).toContain(
      "15 chest sets in one workout.",
    );
  });

  it("leaves out a name without a match, on either day", () => {
    let draft = build(["cable-curl"], ["seated-cable-row"]);
    draft = { ...draft, dayId: draft.plan.days[1].id };
    const open = addUnknown(draft, "Belt squat");
    expect(compare(open, 0, "cable-curl").to[0]).toMatchObject(
      (({ day: _, ...rest }) => rest)(compare(draft, 0, "cable-curl").to[0]),
    );
    expect(compareMoves(draft, draft, "nothing")).toBeNull();
  });
});
