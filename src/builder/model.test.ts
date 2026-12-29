import { describe, expect, it } from "vitest";
import type { Muscle, Plan, State } from "../model";
import { defaultProfile, directSets } from "../planning/dose";
import { keepWorkouts, planWarnings } from "../planner";
import { refresh } from "../setup/refresh";
import { planShortfall } from "../setup/volume-meta";
import { fresh } from "../session";
import { exportData } from "../storage";
import {
  acceptFocus,
  addDraftDay,
  addLift,
  addUnknown,
  CHOSEN_REASON,
  copyDay,
  counted,
  createDraft,
  currentDay,
  finalPlan,
  isUnnamed,
  missingFocus,
  moveDraftDay,
  moveLift,
  nameDay,
  openDay,
  PLAN_NAME,
  removeDraftDay,
  removeLift,
  saveProblem,
  settle,
  swapLift,
  type Draft,
} from "./model";

const BENCH = "barbell-bench-press";
const SQUAT = "back-squat";
const CURL = "cable-curl";

const names = (d: Draft) => d.plan.days.map((day) => day.name);
const ids = (d: Draft) => d.plan.days.map((day) => day.id);
const lifts = (d: Draft, i: number) =>
  d.plan.days[i].slots.map((slot) => slot.exerciseId);
const on = (d: Draft, i: number) => openDay(d, d.plan.days[i].id);
/** Every day has a lift. */
const full = (count = 2) => {
  let d = createDraft(count, null);
  for (let i = 0; i < count; i++) d = addLift(on(d, i), BENCH);
  return d;
};
const profile = (d: Draft, patch: Partial<Plan["profile"]>): Draft => ({
  ...d,
  plan: { ...d.plan, profile: { ...d.plan.profile, ...patch } },
});
const focusOn = (d: Draft, ...muscles: Muscle[]) => {
  const priorities = { ...d.plan.profile.priorities };
  for (const m of muscles) priorities[m] = "emphasize";
  return profile(d, { goal: "specialize", priorities });
};
const training = (): State => {
  const d = profile(full(3), {
    minutes: 45,
    excluded: ["dip"],
    schedule: [0, 2, 4].map((weekday) => ({ weekday, minutes: 45 })),
  });
  return fresh(finalPlan(d), 1000);
};

describe("a new draft", () => {
  it.each([2, 3, 4, 5, 6])("has %i empty days and opens the first", (count) => {
    const d = createDraft(count, null);
    expect(names(d)).toEqual(
      Array.from({ length: count }, (_, i) => `Day ${i + 1}`),
    );
    expect(d).toMatchObject({ dayId: ids(d)[0], view: "lifts", scroll: 0 });
    expect(new Set(ids(d)).size).toBe(count);
    expect(d.plan.profile).toMatchObject({
      days: count,
      goal: "balanced",
      experience: "intermediate",
      volume: "standard",
      minutes: 60,
      buildingPasses: 4,
      rir: 2,
    });
    expect(d.plan.profile.accessories).toContain("rack");
    expect(d.plan.profile.schedule).toBeUndefined();
  });

  it("keeps how someone trains, without their workouts or dates", () => {
    const state = training();
    const before = structuredClone(state);
    const d = createDraft(5, state);
    expect(d.plan.profile).toMatchObject({
      days: 5,
      minutes: 45,
      excluded: ["dip"],
    });
    expect(d.plan.profile.schedule).toBeUndefined();
    expect(d.plan.days.every((day) => !day.slots.length)).toBe(true);
    d.plan.profile.excluded.push("back-squat");
    expect(state).toEqual(before);
  });
});

describe("names", () => {
  it("letters a supplied name only when it repeats", () => {
    let d = createDraft(4, null);
    d = nameDay(d, ids(d)[0], "Upper", true);
    expect(names(d)).toEqual(["Upper", "Day 2", "Day 3", "Day 4"]);
    d = nameDay(d, ids(d)[2], "Upper", true);
    expect(names(d)).toEqual(["Upper A", "Day 2", "Upper B", "Day 4"]);
    d = nameDay(d, ids(d)[0], "Push", true);
    expect(names(d)).toEqual(["Push", "Day 2", "Upper", "Day 4"]);
    expect(d.shapes).toEqual({ [ids(d)[0]]: "Push", [ids(d)[2]]: "Upper" });
  });

  it("leaves a typed name alone", () => {
    let d = createDraft(2, null);
    d = nameDay(d, ids(d)[0], "Upper", true);
    d = nameDay(d, ids(d)[1], "  Upper ", false);
    expect(names(d)).toEqual(["Upper", "Upper"]);
    expect(nameDay(d, ids(d)[1], "   ", false)).toBe(d);
  });

  it("keeps a number that someone typed, wherever the day goes", () => {
    let d = createDraft(4, null);
    const [first, second] = ids(d);
    d = nameDay(d, first, " Day 5 ", false);
    expect(names(d)).toEqual(["Day 5", "Day 2", "Day 3", "Day 4"]);
    expect(isUnnamed(d, d.plan.days[0])).toBe(false);
    d = moveDraftDay(d, first, 2);
    expect(names(d)).toEqual(["Day 1", "Day 2", "Day 5", "Day 4"]);
    // Also one that is the number of its place by now.
    d = nameDay(d, second, "Day 1", false);
    d = moveDraftDay(d, second, 3);
    expect(names(d)).toEqual(["Day 1", "Day 5", "Day 3", "Day 1"]);
    d = removeDraftDay(d, ids(d)[0]);
    expect(names(d)).toEqual(["Day 5", "Day 2", "Day 1"]);
    // Another name takes its place, and a typed one can again.
    d = nameDay(d, first, "Upper", true);
    expect(d.shapes[first]).toBe("Upper");
    d = nameDay(d, first, "Day 9", false);
    d = nameDay(d, first, "Day 7", false);
    expect(names(d)).toEqual(["Day 7", "Day 2", "Day 1"]);
    d = nameDay(d, first, "Legs, heavy", false);
    expect(Object.hasOwn(d.shapes, first)).toBe(false);
  });

  it("numbers unnamed days by place, and a letter moves with its day", () => {
    let d = createDraft(4, null);
    d = nameDay(d, ids(d)[1], "Upper", true);
    d = nameDay(d, ids(d)[3], "Upper", true);
    const last = ids(d)[3];
    d = moveDraftDay(d, last, 0);
    expect(ids(d)[0]).toBe(last);
    expect(names(d)).toEqual(["Upper B", "Day 2", "Upper A", "Day 4"]);
  });
});

describe("copying a day", () => {
  const start = (): Draft => {
    let d = createDraft(4, null);
    d = nameDay(d, ids(d)[0], "Upper", true);
    d = addUnknown(addLift(addLift(d, BENCH), CURL), "Belt squat");
    return { ...d, view: "lifts" };
  };

  it("makes separate lifts and opens the copy", () => {
    const before = start();
    const [source, , target] = ids(before);
    const d = copyDay(before, source, target);
    expect(d).toMatchObject({ dayId: target, view: "day" });
    expect(names(d)).toEqual(["Upper A", "Day 2", "Upper B", "Day 4"]);
    expect(lifts(d, 2)).toEqual(lifts(d, 0));
    const slots = d.plan.days.flatMap((day) => day.slots.map((s) => s.id));
    expect(new Set(slots).size).toBe(6);
    const [bench, , unmatched] = d.plan.days[2].slots;
    expect(d.unknown[unmatched.id]).toBe("Belt squat");
    const changed = swapLift(d, bench.id, "incline-dumbbell-press");
    expect(lifts(changed, 0)[0]).toBe(BENCH);
    expect(names(before)[0]).toBe("Upper");
  });

  it("only fills an empty day, from one with lifts", () => {
    const d = start();
    const [a, b, c] = ids(d);
    expect(copyDay(d, b, c)).toBe(d);
    expect(copyDay(d, a, a)).toBe(d);
    const two = copyDay(d, a, b);
    expect(copyDay(two, a, b)).toBe(two);
  });

  it("keeps a number typed for the empty day", () => {
    let d = nameDay(full(3), "none", "x", true);
    d = nameDay(d, ids(d)[0], "Upper", true);
    d = addDraftDay(d)!;
    d = nameDay(d, ids(d)[3], "Day 9", false);
    d = copyDay(d, ids(d)[0], ids(d)[3]);
    expect(names(d)).toEqual(["Upper", "Day 2", "Day 3", "Day 9"]);
  });

  it("keeps a name typed for the empty day", () => {
    let d = start();
    d = nameDay(d, ids(d)[1], "Friday", false);
    expect(names(copyDay(d, ids(d)[0], ids(d)[1])).slice(0, 2)).toEqual([
      "Upper",
      "Friday",
    ]);
  });
});

describe("lifts", () => {
  it("adds in order, once per day, and again on another day", () => {
    let d = createDraft(2, null);
    d = addLift(addLift(d, BENCH), CURL);
    expect(addLift(d, BENCH)).toBe(d);
    expect(addLift(d, "belt-squat")).toBe(d);
    d = addLift(on(d, 1), BENCH);
    expect([lifts(d, 0), lifts(d, 1)]).toEqual([[BENCH, CURL], [BENCH]]);
    expect(d.plan.days[0].slots[0].sets).toBe(3);
  });

  it("starts a maintained muscle at two sets", () => {
    const d = createDraft(2, null);
    const priorities = { ...d.plan.profile.priorities, chest: "maintain" };
    const held = profile(d, {
      priorities: priorities as Plan["profile"]["priorities"],
    });
    expect(currentDay(addLift(held, BENCH)).slots[0].sets).toBe(2);
  });

  it("keeps an unknown lift out of every count until it is matched", () => {
    let d = addUnknown(addLift(createDraft(2, null), BENCH), " Belt squat ");
    expect(addUnknown(d, "belt SQUAT")).toBe(d);
    expect(addUnknown(d, "  ")).toBe(d);
    const [, slot] = currentDay(d).slots;
    expect(slot.exerciseId).toBe("");
    expect(d.unknown).toEqual({ [slot.id]: "Belt squat" });
    expect(counted(d.plan).days[0].slots).toHaveLength(1);
    expect(currentDay(d).slots).toHaveLength(2);
    d = swapLift(d, slot.id, SQUAT);
    expect(d.unknown).toEqual({});
    expect(currentDay(d).slots[1]).toEqual({ ...slot, exerciseId: SQUAT });
    expect(counted(d.plan)).toBe(d.plan);
  });

  it("removes and moves a lift, but never onto its double", () => {
    let d = addLift(createDraft(2, null), BENCH);
    d = addLift(on(d, 1), BENCH);
    const [a, b] = ids(d);
    const [bench] = d.plan.days[0].slots;
    expect(moveLift(d, bench.id, b)).toBe(d);
    expect(swapLift(d, bench.id, BENCH)).toBe(d);
    d = addUnknown(on(d, 0), "Belt squat");
    const belt = d.plan.days[0].slots[1];
    d = moveLift(d, belt.id, b);
    expect(d.plan.days.map((day) => day.slots.length)).toEqual([1, 2]);
    expect(d.unknown[belt.id]).toBe("Belt squat");
    d = removeLift(d, belt.id);
    expect(d.unknown).toEqual({});
    expect(ids(d)).toEqual([a, b]);
  });
});

describe("days", () => {
  it("adds up to six and removes down to two", () => {
    let d = createDraft(5, null);
    d = addDraftDay(d)!;
    expect(names(d)[5]).toBe("Day 6");
    expect(d.plan.profile.days).toBe(6);
    expect(addDraftDay(d)).toBeNull();
    d = addUnknown(on(d, 1), "Belt squat");
    d = removeDraftDay(d, ids(d)[1]);
    expect(d.unknown).toEqual({});
    expect(d.dayId).toBe(ids(d)[1]);
    expect(names(d)).toEqual(["Day 1", "Day 2", "Day 3", "Day 4", "Day 5"]);
    while (d.plan.days.length > 2) d = removeDraftDay(d, ids(d)[0]);
    expect(removeDraftDay(d, ids(d)[0])).toBe(d);
    expect(d.plan.days.every((day) => isUnnamed(d, day))).toBe(true);
  });

  it("keeps time limits with their place when days trade places", () => {
    const schedule = [
      { weekday: 0, minutes: 30 },
      { weekday: 3, minutes: 90 },
    ];
    const d = profile(full(), { schedule });
    const moved = moveDraftDay(d, ids(d)[1], 0);
    expect(moved.plan.profile.schedule).toEqual(schedule);
    expect(ids(moved)).toEqual([...ids(d)].reverse());
  });
});

describe("what stops a save", () => {
  it("names the empty day and the unmatched lift", () => {
    let d = addLift(createDraft(2, null), BENCH);
    expect(saveProblem(d)).toBe("Add a lift to Day 2, or remove the day.");
    d = addUnknown(on(d, 1), "Belt squat");
    expect(saveProblem(d)).toBe(
      "Choose a library lift for Belt squat, or remove it.",
    );
    expect(saveProblem(swapLift(d, currentDay(d).slots[0].id, SQUAT))).toBe(
      null,
    );
  });

  it.each([
    ["a second copy", { exerciseId: CURL }, /twice/],
    ["no sets", { sets: 0 }, /1 to 10 sets/],
    ["half a set", { sets: 2.5 }, /1 to 10 sets/],
    ["eleven sets", { sets: 11 }, /1 to 10 sets/],
    ["no weight step", { increment: 0 }, /weight step/],
  ])("finds %s", (_, patch, problem) => {
    const d = addLift(on(full(), 0), CURL);
    const days = structuredClone(d.plan.days);
    Object.assign(days[0].slots[0], patch);
    expect(saveProblem({ ...d, plan: { ...d.plan, days } })).toMatch(problem);
  });

  it("sees focus work in a lift the library files under another muscle", () => {
    const has = (id: string, muscle: Muscle) =>
      !missingFocus(focusOn(addLift(createDraft(2, null), id), muscle)).length;
    expect(has("bulgarian-split-squat", "quads")).toBe(true);
    expect(has("deadlift", "back")).toBe(false);
  });

  it("asks about a focus without work, and holds the answer to it", () => {
    let d = focusOn(full(), "glutes");
    expect(missingFocus(d)).toEqual(["glutes"]);
    expect(saveProblem(d)).toBe(
      "Glutes is a focus but has no direct sets. Add a lift, or accept the gap.",
    );
    // A screen may set the flag itself. `settle` notes what it was about.
    d = settle(d, { ...d, acceptedFocus: true });
    expect(d.acceptedFor).toEqual(["glutes"]);
    expect(saveProblem(d)).toBeNull();
    // Work on something else does not take the answer back.
    d = settle(d, addLift(d, CURL));
    expect(saveProblem(d)).toBeNull();
  });

  it("asks again about another focus, or the same one later", () => {
    const d = acceptFocus(focusOn(full(), "glutes"));
    const more = focusOn(d, "calves");
    expect(saveProblem(more)).toMatch(/no direct sets/);
    expect(settle(d, more).acceptedFocus).toBeUndefined();

    const trained = settle(d, addLift(d, "hip-thrust"));
    expect(trained.acceptedFocus).toBeUndefined();
    const slot = currentDay(trained).slots.slice(-1)[0];
    expect(saveProblem(settle(trained, removeLift(trained, slot.id)))).toMatch(
      /^Glutes/,
    );
  });

  it("counts an unknown lift as no work for a focus", () => {
    const d = addUnknown(focusOn(full(), "glutes"), "Glute machine");
    expect(missingFocus(d)).toEqual(["glutes"]);
  });
});

describe("the finished plan", () => {
  it("is an ordinary plan with only what plans hold", () => {
    let d = nameDay(full(), "none", "x", true);
    d = {
      ...d,
      plan: { ...d.plan, name: "  ", warnings: ["old"], reasons: ["old"] },
    };
    const before = structuredClone(d);
    const plan = finalPlan(d);
    expect(d).toEqual(before);
    expect(plan).toMatchObject({ name: PLAN_NAME, reasons: [CHOSEN_REASON] });
    expect(plan.warnings).not.toContain("old");
    expect(Object.keys(plan.days[0].slots[0])).toEqual([
      "id",
      "exerciseId",
      "sets",
    ]);
    expect(() => exportData(fresh(plan, 1000))).not.toThrow();
  });

  /** One lift of three sets on each day, for someone who grows everything. */
  const saved = (...lifts: string[]) => {
    let d = createDraft(lifts.length, null);
    lifts.forEach((id, i) => (d = addLift(on(d, i), id)));
    return finalPlan(
      profile(d, { volume: "standard", experience: "advanced" }),
    );
  };
  const notes = (plan: Plan) => plan.warnings.join("\n");

  it("keeps the counts of the builder in its notes", () => {
    const curls = saved("hammer-curl", "hammer-curl");
    const { biceps } = directSets(curls.days);
    expect(biceps).toBeGreaterThan(0);
    expect(notes(curls)).toContain(`biceps ${biceps} of `);
    const dips = saved("dip", "close-grip-bench");
    const { chest, triceps } = directSets(dips.days);
    expect(chest).toBe(triceps);
    expect(notes(dips)).toContain(`chest ${chest} of `);
    expect(notes(dips)).toContain(`triceps ${triceps} of `);
  });

  it("counts no back work for a deadlift, and names none", () => {
    const plan = saved("deadlift", "back-squat");
    expect(notes(plan)).toMatch(/back 0 of \d+/);
    expect(notes(plan)).not.toMatch(
      /direct back work|Only one day trains back/,
    );
  });

  it("names the curls on a leg day for the muscle that wants them", () => {
    const { profile: goals, days } = saved("back-squat", "lat-pulldown");
    days[0].slots.push({ id: "curl", exerciseId: "hammer-curl", sets: 3 });
    const priorities = {
      ...goals.priorities,
      biceps: "emphasize" as const,
      forearms: "off" as const,
    };
    const plan: Plan = {
      name: "x",
      profile: { ...goals, priorities, splitStyle: "focused" },
      days,
      reasons: [CHOSEN_REASON],
      warnings: [],
    };
    const note = (p: Plan) =>
      planWarnings(p).find((x) => x.includes("on a leg day"));
    expect(note(plan)).toMatch(/^Day 1 puts biceps on a leg day\./);
    const both = { ...priorities, forearms: "grow" as const };
    expect(
      note({ ...plan, profile: { ...plan.profile, priorities: both } }),
    ).toMatch(/puts forearms and biceps on a leg day/);
    expect(note({ ...plan, reasons: [] })).toMatch(/puts forearms on a leg/);
  });

  it("still counts like that after an edit or new goals", () => {
    const plan = saved("hammer-curl", "deadlift");
    const next = keepWorkouts(plan, { ...plan.profile, minutes: 75 });
    for (const after of [next, refresh(plan, { ...plan, name: "New" })]) {
      expect(notes(after)).toMatch(/back 0 of/);
      expect(notes(after)).not.toMatch(/biceps 0 of/);
      expect(planShortfall(after)!.short).toContainEqual(
        expect.objectContaining({ muscle: "back", planned: 0 }),
      );
    }
    // The same lifts in a week the planner made count for their library muscle.
    const made = { ...plan, reasons: [] };
    expect(planWarnings(made).join()).toMatch(/back \d+ of/);
    expect(planWarnings(made).join()).not.toMatch(/back 0 of/);
  });

  it("drops weekdays that no longer match the days", () => {
    const d = profile(full(3), {
      schedule: [
        { weekday: 0, minutes: 60 },
        { weekday: 2, minutes: 60 },
      ],
      days: 2,
    });
    expect(finalPlan(d).profile).toMatchObject({ days: 3 });
    expect(finalPlan(d).profile.schedule).toBeUndefined();
  });

  it("follows the default priorities without reporting a missing focus", () => {
    expect(defaultProfile().priorities.glutes).toBe("off");
    expect(saveProblem(full())).toBeNull();
  });
});
