import { dayLimit, exercise, muscles, type Plan, type Profile } from "../model";
import { defaultProfile } from "../planner";
import * as e from "./edit";
import * as q from "./equipment";
import { orderNote, resetOrder, suggestedOrder } from "./order";
import * as s from "./schedule";

const slot = (id: string, exerciseId: string, sets = 3) => ({
  id,
  exerciseId,
  sets,
});
const base: Profile = {
  ...defaultProfile(),
  days: 3,
  schedule: [
    { weekday: 0, minutes: 60 },
    { weekday: 2, minutes: 35 },
    { weekday: 6, minutes: 45 },
  ],
};
const plan: Plan = {
  name: "Test",
  profile: base,
  days: [
    {
      id: "a",
      name: "A",
      slots: [slot("a0", "cable-curl"), slot("a1", "lat-pulldown")],
    },
    { id: "b", name: "B", slots: [slot("b0", "back-squat")] },
    { id: "c", name: "C", slots: [slot("c0", "barbell-bench-press")] },
  ],
  reasons: [],
  warnings: [],
};
const frozen = JSON.stringify(plan);
afterEach(() => expect(JSON.stringify(plan)).toBe(frozen));

const week = (p: Plan) =>
  p.days.map((d, i) => [d.id, p.profile.schedule?.[i].weekday, dayLimit(p, d)]);
const valid = (p: Plan) => {
  const list = p.profile.schedule!.map((d) => d.weekday);
  expect(list).toHaveLength(p.profile.days);
  expect(list).toEqual([...new Set(list)].sort((a, b) => a - b));
};

describe("weekdays", () => {
  test("toggling a weekday keeps the day count in step within 2 to 6", () => {
    const more = s.toggleWeekday(base, 4)!;
    expect(more.days).toBe(4);
    expect(more.schedule!.map((d) => d.weekday)).toEqual([0, 2, 4, 6]);
    const two = s.toggleWeekday(base, 2)!;
    expect(two.days).toBe(2);
    expect(s.toggleWeekday(two, 0)).toBeNull();
    const six = [1, 3, 4].reduce((p, d) => s.toggleWeekday(p, d)!, base);
    expect(s.toggleWeekday(six, 5)).toBeNull();
  });

  test("a free weekday takes the workout and its limit along", () => {
    const next = s.moveToWeekday(plan, "a", 4);
    expect(week(next)).toEqual([
      ["b", 2, 35],
      ["a", 4, 60],
      ["c", 6, 45],
    ]);
    valid(next);
  });

  test("a taken weekday swaps workouts and keeps each weekday's limit", () => {
    expect(week(s.moveToWeekday(plan, "a", 6))).toEqual([
      ["c", 0, 60],
      ["b", 2, 35],
      ["a", 6, 45],
    ]);
  });

  test("adding and removing days leaves the other workouts where they are", () => {
    const added = e.addDay(plan)!;
    expect(week(added.plan)).toEqual([
      ["a", 0, 60],
      ["b", 2, 35],
      [added.dayId, 5, 60],
      ["c", 6, 45],
    ]);
    valid(added.plan);
    const removed = e.removeDay(plan, "b");
    expect(week(removed)).toEqual([
      ["a", 0, 60],
      ["c", 6, 45],
    ]);
    valid(removed);
    expect(e.removeDay(removed, "a").profile).not.toHaveProperty("schedule");
  });

  test("a plan with fewer workouts than chosen days drops the spare day", () => {
    const short = { ...plan, days: plan.days.slice(0, 2) };
    const next = s.setDayMinutes(short, "b", 50);
    expect(week(next)).toEqual([
      ["a", 0, 60],
      ["b", 2, 50],
    ]);
    valid(next);
  });
});

describe("equipment", () => {
  test("dumbbells and bodyweight never imply a bench or bar", () => {
    const home = q.applySetup(
      { ...base, equipment: ["dumbbell", "bodyweight"] },
      {},
    );
    expect(home.accessories).toEqual([]);
    expect(q.restores(home, "back")).toMatch(/sturdy support/);
  });

  test("cables alone never imply a second pulley or a station", () => {
    expect(q.assumedAccessories(["cable"])).toEqual([]);
  });

  test("a full gym is labelled as an assumption until it is confirmed", () => {
    const gym = q.applySetup(base, {});
    expect(gym.accessories).toContain("bench");
    expect(gym.accessories).not.toContain("ankle_cuff");
    expect(q.setupSummary(gym, {})).toMatch(/^Assumed for a full gym: /);
    const answers = q.confirmedFrom(gym);
    expect(q.setupSummary(gym, answers)).toMatch(/^Included: /);
  });

  test("a confirmed answer outlives an equipment change", () => {
    const yes = q.applySetup(
      { ...base, equipment: ["dumbbell"] },
      { bench: true },
    );
    expect(yes.accessories).toEqual(["bench"]);
    const no = q.applySetup(base, { bench: false });
    expect(no.accessories).not.toContain("bench");
  });

  test("a plan that was never asked is not ruled on", () => {
    expect(q.confirmedFrom(base)).toEqual({});
    expect(q.setupSummary(base, {})).toMatch(/nothing is ruled out/);
  });
});

describe("editing", () => {
  test("swaps put the same movement first and name a change of movement", () => {
    const all = q.rankSwaps(
      "back-squat",
      ["leg-extension", "leg-press", "back-squat", "front-squat"].map(exercise),
    );
    expect(all.map((o) => [o.exercise.id, o.close])).toEqual([
      ["front-squat", true],
      ["leg-press", true],
      ["leg-extension", false],
    ]);
  });

  test("order changes only on request, for one day, with sets and ids kept", () => {
    expect(orderNote(plan.days[0])).toMatch(/^Cable Curl comes before Lat/);
    const next = resetOrder(plan, "a");
    expect(next.days[0].slots).toEqual([
      plan.days[0].slots[1],
      plan.days[0].slots[0],
    ]);
    expect(next.days.slice(1)).toEqual(plan.days.slice(1));
    expect(suggestedOrder(next.days[0], base)).toBeNull();
    expect(orderNote(next.days[0])).toBeNull();
  });

  test("a focus muscle without sets is reported", () => {
    const focus = {
      ...plan,
      profile: {
        ...base,
        priorities: Object.fromEntries(
          muscles.map((m) => [
            m,
            m === "chest" || m === "calves" ? "emphasize" : "grow",
          ]),
        ) as Profile["priorities"],
      },
    };
    expect(q.missingFocus(focus)).toEqual(["calves"]);
  });

  test("full volume for other muscles ends with the focus goal", () => {
    const p: Profile = { ...base, goal: "specialize", keepOtherVolume: true };
    expect(e.clearOtherVolume(p)).toBe(p);
    expect(e.setGoal(p, "balanced")).not.toHaveProperty("keepOtherVolume");
    expect(e.reconcileGoal(p)).not.toHaveProperty("keepOtherVolume");
  });

  test("comparison ignores the order options were switched on", () => {
    expect(
      e.same({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 }),
    ).toBe(true);
    expect(e.same([1, 2], [2, 1])).toBe(false);
  });
});

it("leaves a close-grip bench in front of a lighter chest press", () => {
  const profile = defaultProfile();
  const day = (...lifts: string[]) => ({
    id: "d",
    name: "Bench",
    slots: lifts.map((exerciseId) => ({ id: exerciseId, exerciseId, sets: 3 })),
  });
  const order = (...lifts: string[]) =>
    suggestedOrder(day(...lifts), profile)?.slots.map((s) => s.exerciseId);
  const [grip, light] = ["close-grip-bench", "dumbbell-bench-press"];
  expect(orderNote(day(grip, light))).toBeNull();
  expect(order(grip, light)).toBeUndefined();
  // Something else is out of place, so only that moves.
  const next = order("triceps-pushdown", grip, light)!;
  expect(next).toEqual([grip, light, "triceps-pushdown"]);
  // A barbell bench is no lighter, and the other way round is fine as it is.
  expect(orderNote(day(grip, "barbell-bench-press"))).toMatch(/^Close-Grip/);
  expect(orderNote(day(light, grip))).toBeNull();
});
