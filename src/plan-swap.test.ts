import { describe, expect, it } from "vitest";
import { setsPerMuscle } from "./app/data";
import { exercise, exercises, type Plan, type State } from "./model";
import { overlaps, pattern } from "./movements";
import {
  allowAgain,
  planChoices,
  swapFromNowOn,
  undoPlanSwap,
} from "./plan-swap";
import { generatePlan } from "./planner";
import { finish, nextBlock, revise, scheduleDeload, start } from "./session";
import { hiddenBySetup, rankSwaps } from "./setup/equipment";
import { EDITED_REASON } from "./setup/edit";
import { begin as frozen, handPlan } from "./simulation/driver";
import { exportData, importData } from "./storage";
import { swapToday } from "./workout/swap";

const HIP = "hip-thrust";
const BRIDGE = "glute-bridge";

const begin = (plan: Plan) => structuredClone(frozen(plan));

/** Hip thrusts twice a week, with other work around them. */
const lower = () =>
  begin(
    handPlan(
      {
        A: [
          ["leg-press", 3],
          [HIP, 4],
          ["seated-calf-raise", 3],
        ],
        B: [
          ["romanian-deadlift", 3],
          [HIP, 2],
        ],
        C: [["lat-pulldown", 3]],
      },
      { minutes: 90, buildingPasses: 3 },
    ),
  );
const lifts = (state: State, plan = state.plan) =>
  plan.days.map((day) => day.slots.map((slot) => slot.exerciseId));
const log = (state: State, kg: number, at: number) => {
  const open = start(state, at);
  for (const entry of open.active!.entries)
    entry.sets = entry.sets.map(() => ({ kg, reps: 10, rir: 2 }));
  return finish(open, at + 1);
};
const ids = (state: State, from: string, opened?: string) =>
  planChoices(state, from, opened).swaps.map((s) => s.exercise.id);

describe("ranking", () => {
  const top = (id: string) =>
    rankSwaps(
      id,
      exercises.filter((x) => x.muscleGroup === exercise(id).muscleGroup),
    ).map((s) => s.exercise.id);
  it.each([
    [HIP, [BRIDGE, "bodyweight-glute-bridge", "cable-kickback"]],
    ["leg-extension", ["leg-press"]],
    ["pec-deck", ["cable-fly", "machine-chest-press"]],
    ["lat-pulldown", ["pull-up", "seated-cable-row"]],
    ["seated-calf-raise", ["leg-press-calf-raise", "standing-calf-raise"]],
    ["standing-calf-raise", ["leg-press-calf-raise", "db-calf-raise"]],
    ["barbell-bench-press", ["dumbbell-bench-press", "machine-chest-press"]],
    ["incline-dumbbell-press", ["incline-barbell-press"]],
    ["overhead-triceps-ext", ["db-overhead-triceps-ext"]],
    ["back-squat", ["front-squat", "hack-squat"]],
  ])("%s", (id, expected) => {
    expect(top(id).slice(0, expected.length)).toEqual(expected);
  });
  it("never puts another movement before the same one", () => {
    for (const { id } of exercises) {
      const same = top(id).map((x) => pattern(x) === pattern(id));
      expect(same).toEqual([...same].sort((a, b) => Number(b) - Number(a)));
    }
  });
});

describe("choices", () => {
  it("offers what fits every workout with the exercise", () => {
    const state = lower();
    expect(ids(state, HIP)[0]).toBe(BRIDGE);
    state.plan.days[1].slots.push({ id: "x", exerciseId: BRIDGE, sets: 2 });
    const { swaps, elsewhere } = planChoices(state, HIP, "A/hip-thrust");
    expect(swaps.map((s) => s.exercise.id)).not.toContain(BRIDGE);
    expect(elsewhere.map((x) => [x.exercise.id, x.day.id])).toEqual([
      [BRIDGE, "B"],
    ]);
    // In the workout that has both there is nothing to explain.
    expect(planChoices(state, HIP, "B/hip-thrust").elsewhere).toEqual([]);
    expect(swapFromNowOn(state, HIP, BRIDGE)).toBe(state);
  });
  it("respects equipment and says what the setup hides", () => {
    const state = lower();
    const { profile } = state.plan;
    profile.equipment = ["dumbbell", "cable"];
    profile.accessories = ["support"];
    expect(ids(state, HIP)).toEqual(["bulgarian-split-squat"]);
    expect(hiddenBySetup(profile, "glutes", HIP)).toBe(1);
    expect(hiddenBySetup(profile, "glutes", "bulgarian-split-squat")).toBe(0);
  });
  it("only offers the same muscle", () => {
    for (const { id } of exercises) {
      const state = begin(handPlan({ A: [[id, 3]] }));
      for (const x of ids(state, id))
        expect(exercise(x).muscleGroup).toBe(exercise(id).muscleGroup);
    }
  });
});

describe("from now on", () => {
  it("replaces every occurrence and carries the block on", () => {
    let state = log(log(log(lower(), 60, 1000), 60, 2000), 60, 3000);
    state = log(scheduleDeload(state, "later"), 60, 4000);
    const next = swapFromNowOn(state, HIP, BRIDGE, { avoid: true });
    expect(lifts(next)).toEqual([
      ["leg-press", BRIDGE, "seated-calf-raise"],
      ["romanian-deadlift", BRIDGE],
      ["lat-pulldown"],
    ]);
    expect(lifts(next, next.baseline)).toEqual(lifts(next));
    const { plan: _, baseline: __, ...rest } = next;
    const { plan: ___, baseline: ____, ...before } = state;
    expect(rest).toEqual(before);
    expect(next.pass).toBe(2);
    expect(next.plan.days[0].slots[1]).toEqual({
      ...state.plan.days[0].slots[1],
      exerciseId: BRIDGE,
    });
    expect(next.plan.profile.excluded).toEqual([HIP]);
    expect(next.baseline.profile.excluded).toEqual([HIP]);
    expect(next.plan.reasons).toContain(EDITED_REASON);
    expect(next.plan.warnings.join()).not.toContain("avoid list");
    // The following workout and week use it, and saved data stays valid.
    expect(importData(exportData(next))).toEqual(next);
    const later = log(log(next, 40, 5000), 40, 6000);
    expect(later.pass).toBe(3);
    expect(start(later, 7000).active!.entries[1].slot.exerciseId).toBe(BRIDGE);
    // History keeps what was done.
    expect(later.history[0].entries[1].slot.exerciseId).toBe(HIP);
  });
  it("drops the old weight step", () => {
    const state = lower();
    state.plan.days[0].slots[1].increment = 10;
    state.plan.days[0].slots[0].increment = 20;
    const [press, bridge] = swapFromNowOn(state, HIP, BRIDGE).plan.days[0]
      .slots;
    expect(bridge).not.toHaveProperty("increment");
    expect(press.increment).toBe(20);
  });
  it("starts without a borrowed weight, or from its own history", () => {
    const state = log(lower(), 60, 1000);
    const blank = start(swapFromNowOn(state, HIP, BRIDGE), 2000);
    expect(blank.active!.entries[1].target.kg).toBeNull();
    state.history[0].entries[2].slot = {
      id: "old",
      exerciseId: BRIDGE,
      sets: 3,
    };
    const known = start(swapFromNowOn(state, HIP, BRIDGE), 2000);
    expect(known.active!.entries[1].target.kg).toBe(60);
  });
  it("keeps weekly sets right, with accepted sets apart from the baseline", () => {
    const state = lower();
    state.plan.days[0].slots[1].sets = 5;
    const next = swapFromNowOn(state, HIP, "bulgarian-split-squat");
    expect(setsPerMuscle(next.plan.days)).toEqual(
      setsPerMuscle(state.plan.days),
    );
    expect(setsPerMuscle(next.baseline.days)).toEqual(
      setsPerMuscle(state.baseline.days),
    );
    expect(next.baseline.days[0].slots[1].sets).toBe(4);
    // "Also trained" is read from the exercises in the plan.
    expect(overlaps("bulgarian-split-squat")).toEqual(["quads"]);
    const again = nextBlock({ ...next, blockComplete: true }, 9000);
    expect(lifts(again)[0][1]).toBe("bulgarian-split-squat");
  });
  it("moves only when the replacement has to lead or follow another lift", () => {
    const day = (...slots: [string, number][]) => begin(handPlan({ A: slots }));
    const press = day(
      ["machine-chest-press", 3],
      ["cable-fly", 2],
      ["triceps-pushdown", 2],
      ["db-lateral-raise", 2],
    );
    const next = swapFromNowOn(press, "triceps-pushdown", "close-grip-bench");
    expect(lifts(next)[0]).toEqual([
      "machine-chest-press",
      "close-grip-bench",
      "cable-fly",
      "db-lateral-raise",
    ]);
    expect(lifts(next, next.baseline)).toEqual(lifts(next));
    const curl = day(["cable-curl", 3], ["lat-pulldown", 3]);
    // The person put the curl first, and another curl changes nothing about that.
    expect(
      lifts(swapFromNowOn(curl, "cable-curl", "dumbbell-curl"))[0],
    ).toEqual(["dumbbell-curl", "lat-pulldown"]);
  });
  it("leaves the exercise out of new plans until it is allowed again", () => {
    const state = lower();
    const next = swapFromNowOn(state, HIP, BRIDGE, { avoid: true });
    const has = (s: State) =>
      generatePlan({
        ...s.plan.profile,
        goal: "specialize",
        priorities: { ...s.plan.profile.priorities, glutes: "emphasize" },
      }).days.some((d) => d.slots.some((x) => x.exerciseId === HIP));
    expect(has(state)).toBe(true);
    expect(has(next)).toBe(false);
    expect(ids(next, BRIDGE)).not.toContain(HIP);
    const allowed = allowAgain(next, HIP);
    expect(allowed.baseline.profile.excluded).toEqual([]);
    expect(has(allowed)).toBe(true);
    expect(ids(allowed, BRIDGE)).toContain(HIP);
    expect(allowAgain(allowed, HIP)).toBe(allowed);
  });
  it("goes back through the sheet, which allows the exercise again", () => {
    const state = lower();
    const next = swapFromNowOn(state, HIP, BRIDGE, { avoid: true });
    expect(planChoices(next, BRIDGE).avoided.map((x) => x.id)).toEqual([HIP]);
    const back = swapFromNowOn(next, BRIDGE, HIP);
    expect(back.plan.days).toEqual(state.plan.days);
    expect(back.plan.profile).toEqual(state.plan.profile);
  });
  it("changes nothing for a choice that does not apply", () => {
    const state = lower();
    for (const [from, to] of [
      [HIP, HIP],
      [HIP, "leg-press"],
      [HIP, "unknown"],
      ["pec-deck", "cable-fly"],
    ])
      expect(swapFromNowOn(state, from, to)).toBe(state);
  });
});

describe("with a workout open", () => {
  it("follows the plan when nothing is logged, and keeps the rest", () => {
    const state = start(lower(), 1000);
    state.active!.entries[0].sets[0] = { kg: 100, reps: 10, rir: 2 };
    state.active!.entries[1].sets.push(null);
    const next = swapFromNowOn(state, HIP, BRIDGE);
    const [press, bridge] = next.active!.entries;
    expect(press).toBe(state.active!.entries[0]);
    expect(bridge.slot).toEqual(next.plan.days[0].slots[1]);
    expect(bridge.target).toMatchObject({ kg: null, reps: 10, sets: 4 });
    expect(bridge.sets).toHaveLength(5);
    expect(importData(exportData(next))).toEqual(next);
  });
  it("never rewrites logged sets", () => {
    const state = start(lower(), 1000);
    state.active!.entries[1].sets[0] = { kg: 80, reps: 10, rir: 2 };
    const next = swapFromNowOn(state, HIP, BRIDGE, { opened: "A/hip-thrust" });
    expect(next.active).toEqual(state.active);
    expect(lifts(next)[0][1]).toBe(BRIDGE);
    expect(undoPlanSwap(next, state, next)).toEqual(state);
  });
  it("keeps another choice for today, unless that is what changes", () => {
    const open = start(lower(), 1000);
    const state = { ...open, active: swapToday(open, 1, "cable-kickback") };
    expect(
      swapFromNowOn(state, HIP, BRIDGE).active!.entries[1].slot.exerciseId,
    ).toBe("cable-kickback");
    const kept = swapFromNowOn(state, HIP, "cable-kickback", {
      opened: "A/hip-thrust",
    });
    expect(lifts(kept)[0][1]).toBe("cable-kickback");
    expect(kept.active!.entries[1].slot).toEqual(kept.plan.days[0].slots[1]);
  });
  it("cannot put one exercise into today's workout twice", () => {
    const open = start(
      begin(
        handPlan({
          A: [
            [HIP, 3],
            ["cable-kickback", 3],
          ],
        }),
      ),
      1000,
    );
    const state = { ...open, active: swapToday(open, 1, BRIDGE) };
    expect(ids(state, HIP)).not.toContain(BRIDGE);
  });
});

describe("undo", () => {
  it("restores the plan and what was open", () => {
    const state = start(lower(), 1000);
    const after = swapFromNowOn(state, HIP, BRIDGE, { avoid: true });
    expect(undoPlanSwap(after, state, after)).toEqual(state);
  });
  it("still works after other sets, a start or a finish", () => {
    const state = lower();
    const after = swapFromNowOn(state, HIP, BRIDGE, { avoid: true });
    const open = start(after, 1000);
    open.active!.entries[0].sets[0] = { kg: 100, reps: 10, rir: 2 };
    const back = undoPlanSwap(open, state, after)!;
    expect(back.plan).toBe(state.plan);
    expect(back.active!.entries[1]).toEqual(
      start(state, 1000).active!.entries[1],
    );
    expect(back.active!.entries[0]).toBe(open.active!.entries[0]);
    open.active!.entries[1].sets[0] = { kg: 50, reps: 10, rir: 2 };
    expect(
      undoPlanSwap(open, state, after)!.active!.entries[1].slot.exerciseId,
    ).toBe(BRIDGE);
    const done = undoPlanSwap(finish(open, 2000), state, after)!;
    expect(done.history).toHaveLength(1);
    expect(done.plan).toBe(state.plan);
  });
  it("refuses once the plan has changed again", () => {
    const state = lower();
    const after = swapFromNowOn(state, HIP, BRIDGE);
    const later = revise(after, { ...after.plan, name: "Mine" });
    expect(undoPlanSwap(later, state, after)).toBeNull();
  });
});

it("accepts plans saved before accessories, weekdays and levels", () => {
  const state = lower();
  for (const { profile } of [state.plan, state.baseline]) {
    delete profile.accessories;
    delete profile.schedule;
    delete profile.volume;
  }
  const old = importData(exportData(state));
  const next = swapFromNowOn(old, HIP, BRIDGE, { avoid: true });
  expect(importData(exportData(next))).toEqual(next);
  expect(next.plan.profile).not.toHaveProperty("accessories");
  expect(next.plan.profile).not.toHaveProperty("volume");
});
