import { exercises, muscles, type Plan, type Profile } from "../model";
import * as e from "./edit";

const profile: Profile = {
  goal: "balanced",
  cutting: false,
  experience: "intermediate",
  days: 3,
  minutes: 60,
  equipment: ["barbell", "cable"],
  excluded: [],
  priorities: Object.fromEntries(
    muscles.map((m) => [m, m === "traps" ? "off" : "grow"]),
  ) as Profile["priorities"],
  recent: {},
  rir: 2,
  buildingPasses: 4,
};
const plan: Plan = {
  name: "Test",
  profile,
  days: ["a", "b", "c"].map((id, i) => ({
    id,
    name: id.toUpperCase(),
    slots: [0, 1].map((n) => ({
      id: `${id}${n}`,
      exerciseId: exercises[i * 2 + n].id,
      sets: 3,
      increment: 5,
    })),
  })),
  reasons: [],
  warnings: [],
};
const frozen = JSON.stringify(plan);
afterEach(() => expect(JSON.stringify(plan)).toBe(frozen));

test("goal choice resets levels but keeps muscles off", () => {
  const p = e.setGoal(profile, "maintain");
  expect(p.priorities.chest).toBe("maintain");
  expect(p.priorities.traps).toBe("off");
});

test("goal follows muscle choices", () => {
  const focus = {
    ...profile,
    priorities: { ...profile.priorities, chest: "emphasize" as const },
  };
  expect(e.reconcileGoal(focus).goal).toBe("specialize");
  expect(e.reconcileGoal({ ...profile, goal: "specialize" }).goal).toBe(
    "balanced",
  );
});

test("extra sets during a cut need a live opt-in", () => {
  const cut = { ...profile, cutting: true, allowCutAdditions: true };
  expect(e.canAllowCutAdditions(cut)).toBe(true);
  expect(e.clearCutOptIn(cut)).toBe(cut);
  expect(e.clearCutOptIn({ ...cut, cutting: false })).not.toHaveProperty(
    "allowCutAdditions",
  );
  const held = e.setGoal(cut, "maintain");
  expect(held).not.toHaveProperty("allowCutAdditions");
  expect(e.setGoal(held, "balanced")).not.toHaveProperty("allowCutAdditions");
  const allHold = { ...cut, priorities: held.priorities };
  expect(e.reconcileGoal(allHold)).not.toHaveProperty("allowCutAdditions");
});

test("muscle step blocks an empty or unfocused choice", () => {
  expect(e.musclesProblem(profile)).toBeNull();
  expect(e.musclesProblem({ ...profile, goal: "specialize" })).toMatch(/Focus/);
  const off = Object.fromEntries(
    muscles.map((m) => [m, "off"]),
  ) as Profile["priorities"];
  expect(e.musclesProblem({ ...profile, priorities: off })).toMatch(
    /at least one/,
  );
});

test("moving a day or exercise keeps every id", () => {
  expect(e.moveDay(plan, "a", 2).days.map((d) => d.id)).toEqual([
    "b",
    "c",
    "a",
  ]);
  const moved = e.moveSlot(plan, "a", "a0", 1);
  expect(moved.days[0].slots.map((s) => s.id)).toEqual(["a1", "a0"]);
  expect(moved.days[1]).toBe(plan.days[1]);
  expect(e.moveSlot(plan, "a", "a0", -1).days[0].slots[0].id).toBe("a0");
});

test("swap keeps the slot and sets, and drops the old weight step", () => {
  const next = e.swapSlot(plan, "a", "a0", exercises[9].id);
  expect(next.days[0].slots[0]).toEqual({
    id: "a0",
    exerciseId: exercises[9].id,
    sets: 3,
  });
  expect(next.days[0].slots[1]).toBe(plan.days[0].slots[1]);
});

test("added days and exercises get new ids, and empty days are reported", () => {
  const added = e.addDay(plan)!;
  expect(added.plan.profile.days).toBe(4);
  expect(e.emptyDays(added.plan).map((d) => d.id)).toEqual([added.dayId]);
  const filled = e.addSlot(added.plan, added.dayId, exercises[0].id);
  expect(e.emptyDays(filled)).toEqual([]);
  const ids = filled.days.flatMap((d) => [d.id, ...d.slots.map((s) => s.id)]);
  expect(new Set(ids).size).toBe(ids.length);
});

test("day limits hold and the last day stays", () => {
  let p = plan;
  while (e.addDay(p)) p = e.addDay(p)!.plan;
  expect(p.days).toHaveLength(6);
  let one = e.removeDay(e.removeDay(plan, "a"), "b");
  one = e.removeDay(one, "c");
  expect(one.days.map((d) => d.id)).toEqual(["c"]);
});

test("sets are bounded and blank names are ignored", () => {
  expect(e.patchSlot(plan, "a", "a0", { sets: 0 }).days[0].slots[0].sets).toBe(
    1,
  );
  expect(e.patchSlot(plan, "a", "a0", { sets: 99 }).days[0].slots[0].sets).toBe(
    10,
  );
  expect(e.renameDay(plan, "a", "  ")).toBe(plan);
  expect(e.renameDay(plan, "a", " Push ").days[0].name).toBe("Push");
});

test("weight step accepts decimals and rejects junk", () => {
  expect(e.parseStep("2.5")).toBe(2.5);
  expect(e.parseStep("1,25")).toBe(1.25);
  for (const bad of ["", "0", "-2", "abc", "1.2.3", "500"])
    expect(e.parseStep(bad)).toBeNull();
});
