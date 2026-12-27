import { expect, it } from "vitest";
import { muscles, type Plan, type State } from "../model";
import { fresh, start, finish } from "../session";
import { exportData, importData } from "../storage";
import { swapChoices, swapToday } from "./swap";

const original = "barbell-bench-press";
const substitute = "dumbbell-bench-press";
function sample() {
  const plan: Plan = {
    name: "Test",
    warnings: [],
    reasons: [],
    profile: {
      goal: "balanced",
      cutting: false,
      experience: "intermediate",
      days: 2,
      minutes: 60,
      equipment: ["dumbbell", "barbell"],
      excluded: ["incline-barbell-press"],
      priorities: Object.fromEntries(
        muscles.map((m) => [m, "grow"]),
      ) as Plan["profile"]["priorities"],
      recent: {},
      rir: 2,
      buildingPasses: 3,
    },
    days: [
      {
        id: "push",
        name: "Push",
        slots: [
          { id: "one", exerciseId: original, sets: 3, increment: 5 },
          { id: "two", exerciseId: "incline-dumbbell-press", sets: 2 },
        ],
      },
      {
        id: "next",
        name: "Next",
        slots: [{ id: "three", exerciseId: "barbell-row", sets: 2 }],
      },
    ],
  };
  return start(fresh(plan, 1), 2);
}
function swap(state: State, id = substitute): State {
  const active = swapToday(state, 0, id);
  expect(active).not.toBeNull();
  return { ...state, active };
}
it("only offers available, unreserved exercises for the same muscle", () => {
  const state = sample();
  expect(swapChoices(state, 0).map((x) => x.id)).toEqual([
    substitute,
    "dumbbell-floor-press",
  ]);
  for (const id of [
    "incline-barbell-press",
    "incline-dumbbell-press",
    "machine-chest-press",
    "barbell-row",
    "unknown",
    original,
  ])
    expect(swapToday(state, 0, id)).toBeNull();
  state.plan.profile.accessories = [];
  expect(swapChoices(state, 0).map((x) => x.id)).toEqual([
    "dumbbell-floor-press",
  ]);
  expect(swapToday({ ...state, active: null }, 0, substitute)).toBeNull();
});
it("retains rest, extra sets, unrelated work and plan through a backup and restore", () => {
  const state = sample();
  const active = state.active!;
  active.restUntil = 10000;
  active.entries[0].sets.push(null);
  active.entries[1].sets[0] = { kg: 20, reps: 9, rir: 1 };
  const changed = swap(state);
  expect(changed.active!.entries[0].slot.increment).toBeUndefined();
  expect(changed.active!.entries[0].target).toMatchObject({
    kg: null,
    reps: 8,
    rir: 2,
  });
  expect(changed.active!.entries[0].sets).toHaveLength(4);
  expect(changed.plan.days[0].slots[0].exerciseId).toBe(original);
  const restored = importData(exportData(changed));
  expect(restored).toEqual(changed);
  expect(swap(restored, original)).toEqual(state);
});
it("locks a logged lift and records its real identity without transferring its load", () => {
  const state = swap(sample());
  state.active!.entries[0].sets[0] = { kg: 26, reps: 10, rir: 2 };
  expect(swapToday(state, 0, original)).toBeNull();
  const done = finish(state, 3);
  expect(done.history[0].entries[0].slot.exerciseId).toBe(substitute);
  const again = start(finish(start(done, 4), 5), 6);
  expect(again.active!.entries[0].slot.exerciseId).toBe(original);
  expect(again.active!.entries[0].target.kg).toBeNull();
  expect(swap(again).active!.entries[0].target.kg).toBeNull();
});
it("keeps prior discomfort visible on the substitute and respects a lighter week", () => {
  const state = swap(sample());
  state.active!.entries[0].sets[0] = {
    kg: 26,
    reps: 3,
    rir: 2,
    stop: "discomfort",
  };
  const again = start(finish(start(finish(state, 3), 4), 5), 6);
  expect(swap(again).active!.entries[0].target.reason).toMatch(/discomfort/i);
  const light = start({ ...sample(), active: null, pass: 4 }, 9);
  const target = swap(light).active!.entries[0].target;
  expect(target.rir).toBe(light.active!.entries[0].target.rir);
  expect(target.sets).toBe(2);
});
