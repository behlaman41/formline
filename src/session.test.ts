import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_BUILDING_PASSES, muscles } from "./model";
import type { Day, LoggedSet, Offer, Plan, Session, State } from "./model";

const mocks = vi.hoisted(() => ({ prescribe: vi.fn(), canApply: vi.fn() }));
vi.mock("./progression", () => mocks);

import { deloadEndedEarly, totalPasses } from "./app/data";
import {
  canDelayDeload,
  decide,
  finish,
  fresh,
  nextBlock,
  passProgress,
  revise,
  scheduleDeload,
  start,
} from "./session";
import { planWarnings } from "./planner";
import { exportData, importData } from "./storage";

const T0 = 1_800_000_000_000;
const DAY = 86_400_000;
const set: LoggedSet = { kg: 60, reps: 8, rir: 2 };
/** The weeks of this block that hold workouts, as Today adds them up. */
const trainedWeeks = (state: State) =>
  new Set(
    state.history
      .filter((s) => s.blockId === state.blockId)
      .map((s) => (s.deload ? "deload" : s.pass)),
  ).size;

const day = (id: string, ...slots: [string, string, number][]): Day => ({
  id,
  name: `Day ${id}`,
  slots: slots.map(([slotId, exerciseId, sets]) => ({
    id: slotId,
    exerciseId,
    sets,
  })),
});
const bench: [string, string, number] = ["bench", "barbell-bench-press", 4];
const incline: [string, string, number] = [
  "incline",
  "incline-dumbbell-press",
  3,
];

function makePlan(days?: Day[], buildingPasses = 2): Plan {
  return {
    name: "Test",
    profile: {
      goal: "balanced",
      cutting: false,
      experience: "intermediate",
      days: 3,
      minutes: 60,
      equipment: ["barbell", "dumbbell"],
      excluded: [],
      priorities: Object.fromEntries(
        muscles.map((muscle) => [muscle, "grow"]),
      ) as Plan["profile"]["priorities"],
      recent: {},
      rir: 2,
      buildingPasses,
    },
    days: days ?? [
      day("a", bench),
      day("b", incline),
      day("c", ["bench-2", "barbell-bench-press", 3]),
    ],
    reasons: [],
    warnings: [],
  };
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}
const init = (plan = makePlan()) => freeze(fresh(plan, T0));

/** Log every set, optionally editing the session before it is finished. */
function train(
  state: State,
  now = T0,
  edit: (session: Session) => Session = (s) => s,
): State {
  const open = start(state, now);
  const active = open.active!;
  const logged = {
    ...active,
    entries: active.entries.map((e) => ({
      ...e,
      sets: e.sets.map(() => ({ ...set })),
    })),
  };
  return freeze(finish(freeze({ ...open, active: edit(logged) }), now + 1000));
}
const times = (state: State, n: number) => {
  for (let i = 0; i < n; i++) state = train(state, T0 + i * DAY);
  return state;
};
const offer = (over: Partial<Offer> = {}): Offer => ({
  id: "o1",
  muscle: "chest",
  slotId: "bench",
  delta: 1,
  reason: "Recovered early",
  ...over,
});
const setsOf = (plan: Plan, id: string) =>
  plan.days.flatMap((d) => d.slots).find((s) => s.id === id)?.sets;

beforeEach(() => {
  mocks.canApply.mockReset().mockReturnValue(true);
  mocks.prescribe.mockReset().mockImplementation((slot, state: State) => {
    const deload = !state.skipDeload && state.pass > state.buildingPasses;
    return {
      kg: 60,
      reps: 8,
      rir: deload ? 4 : 2,
      sets: deload ? Math.ceil(slot.sets / 2) : slot.sets,
      reason: "test",
    };
  });
});

describe("fresh", () => {
  it("opens pass 1 with independent plan copies", () => {
    const plan = makePlan();
    const state = fresh(plan, T0);
    expect(state).toMatchObject({
      version: 1,
      pass: 1,
      buildingPasses: 2,
      nextDayId: "a",
      doneDayIds: [],
      active: null,
      history: [],
    });
    plan.days[0].slots[0].sets = 9;
    expect(setsOf(state.plan, "bench")).toBe(4);
    expect(setsOf(state.baseline, "bench")).toBe(4);
    expect(state.plan).not.toBe(state.baseline);
  });

  it("keeps history and gives the block a new ID even at the same instant", () => {
    const before = train(init());
    const after = fresh(makePlan(), T0, before);
    expect(after.history).toEqual(before.history);
    expect(after.blockId).not.toBe(before.blockId);
    expect(after.pass).toBe(1);
  });

  it("keeps logged work from an unfinished session, and drops an empty one", () => {
    const open = start(init(), T0);
    expect(fresh(makePlan(), T0 + 5, open).history).toEqual([]);
    const active = structuredClone(open.active!);
    active.entries[0].sets[0] = set;
    const after = fresh(makePlan(), T0 + 5, { ...open, active });
    expect(after.active).toBeNull();
    expect(after.history[0].entries[0].sets).toEqual([
      set,
      "skip",
      "skip",
      "skip",
    ]);
  });

  it.each([
    ["no days", makePlan([])],
    ["an empty day", makePlan([day("a")])],
    ["zero sets", makePlan([day("a", ["x", "barbell-bench-press", 0])])],
    ["duplicate days", makePlan([day("a", bench), day("a", incline)])],
    ["duplicate slots", makePlan([day("a", bench), day("b", bench)])],
    ["no building pass", makePlan(undefined, 0)],
  ])("rejects a plan with %s", (_, plan) => {
    expect(() => fresh(plan, T0)).toThrow();
  });
});

describe("start and finish", () => {
  it("snapshots targets with unlogged sets as null", () => {
    const { active } = start(init(), T0);
    expect(active).toMatchObject({
      dayId: "a",
      pass: 1,
      deload: false,
      startedAt: T0,
      finishedAt: null,
      index: 0,
    });
    expect(active!.entries[0].sets).toEqual([null, null, null, null]);
  });

  it("resumes rather than restarting", () => {
    const open = start(init(), T0);
    expect(start(open, T0 + 99)).toBe(open);
  });

  it("isolates the snapshot from the plan and the prescription", () => {
    const shared = { kg: 60, reps: 8, rir: 2, sets: 4, reason: "x" };
    mocks.prescribe.mockReturnValue(shared);
    const open = start(init(), T0);
    shared.kg = 999;
    expect(open.active!.entries[0].target.kg).toBe(60);
    expect(open.active!.entries[0].slot).not.toBe(open.plan.days[0].slots[0]);
  });

  it("marks unlogged sets skipped and preserves planned values and actuals", () => {
    const open = start(init(), T0);
    const active = structuredClone(open.active!);
    active.entries[0].sets[1] = { ...set, kg: 55, partial: true };
    active.restUntil = T0 + 90;
    const [done] = finish({ ...open, active }, T0 + 10).history;
    expect(done.entries[0].sets).toEqual([
      "skip",
      { ...set, kg: 55, partial: true },
      "skip",
      "skip",
    ]);
    expect(done.entries[0].target).toEqual(open.active!.entries[0].target);
    expect(done.entries[0].slot).toEqual(open.active!.entries[0].slot);
    expect(done).toMatchObject({ finishedAt: T0 + 10, restUntil: null });
  });

  it("advances once when finish is repeated", () => {
    const open = start(init(), T0);
    const done = finish(open, T0 + 1);
    expect(done.nextDayId).toBe("b");
    expect(finish(done, T0 + 2)).toBe(done);
    expect(finish({ ...done, active: open.active }, T0 + 3)).toEqual(done);
  });

  it("creates no backlog after a long gap", () => {
    const state = train(init());
    const { active } = start(state, T0 + 60 * DAY);
    expect(active).toMatchObject({ dayId: "b", pass: 1 });
    expect(state.history).toHaveLength(1);
  });

  it("never records a finish before its start", () => {
    const done = finish(start(init(), T0), T0 - 500);
    expect(done.history[0].finishedAt).toBe(T0);
  });
});

describe("feedback ownership", () => {
  const answer = (recovery: Session["recovery"]) => (s: Session) => ({
    ...s,
    recovery,
  });

  it("attaches recovery to the previous exposure and leaves its own unset", () => {
    let state = train(init(), T0, (s) => ({
      ...s,
      feedback: { chest: { workload: "right", pump: "good" } },
    }));
    state = train(state, T0 + DAY, (s) => ({
      ...s,
      recovery: { chest: "sore" },
      feedback: { chest: { workload: "easy", recovery: "early" } },
    }));
    expect(state.history[0].feedback.chest).toEqual({
      workload: "right",
      pump: "good",
      recovery: "sore",
    });
    expect(state.history[1].feedback.chest).toEqual({ workload: "easy" });
  });

  it("applies one answer to only one session and never overwrites it", () => {
    let state = times(init(), 2);
    // All sets skipped, so the next answer is about the same exposure.
    const open = start(state, T0 + 2 * DAY);
    state = finish(
      { ...open, active: { ...open.active!, recovery: { chest: "early" } } },
      T0 + 2 * DAY,
    );
    expect(state.history.map((s) => s.feedback.chest?.recovery)).toEqual([
      undefined,
      "early",
      undefined,
    ]);
    state = train(state, T0 + 3 * DAY, answer({ chest: "sore" }));
    expect(state.history.map((s) => s.feedback.chest?.recovery)).toEqual([
      undefined,
      "early",
      undefined,
      undefined,
    ]);
  });

  it("looks past sessions that did not train the muscle", () => {
    const plan = makePlan([
      day("a", bench),
      day("b", ["curl", "barbell-curl", 3]),
      day("c", incline),
    ]);
    let state = times(init(plan), 2);
    const untouched = state.history[1];
    state = train(state, T0 + 2 * DAY, answer({ chest: "ready" }));
    expect(state.history[0].feedback.chest?.recovery).toBe("ready");
    expect(state.history[1]).toBe(untouched);
  });

  it("ignores recovery with no earlier exposure", () => {
    const state = train(init(), T0, answer({ chest: "sore" }));
    expect(state.history[0].feedback).toEqual({});
  });

  it("credits the deload session, not older work, in the next block", () => {
    let state = nextBlock(times(init(), 9), T0 + 10 * DAY);
    state = train(state, T0 + 10 * DAY, answer({ chest: "early" }));
    expect(state.history[8]).toMatchObject({
      deload: true,
      feedback: { chest: { recovery: "early" } },
    });
    expect(state.history[7].feedback.chest).toBeUndefined();
  });
});

describe("block lifecycle", () => {
  it("runs building passes, one deload, then stops", () => {
    const state = times(init(), 9);
    expect(state.history.map((s) => [s.dayId, s.pass, s.deload])).toEqual(
      [1, 2, 3].flatMap((p) => ["a", "b", "c"].map((d) => [d, p, p === 3])),
    );
    expect(state.history[6].entries[0].sets).toHaveLength(2);
    expect(state).toMatchObject({ blockComplete: true, pass: 3 });
    expect(start(state, T0)).toBe(state);
  });

  it("restores the baseline, keeps history and ignores a repeated tap", () => {
    let state = decide(init(), offer(), true);
    state = times(state, 9);
    expect(nextBlock(init(), T0).blockComplete).toBe(false);
    const next = nextBlock(state, T0 + 20 * DAY);
    expect(setsOf(state.plan, "bench")).toBe(5);
    expect(setsOf(next.plan, "bench")).toBe(4);
    expect(next.history).toBe(state.history);
    expect(next).toMatchObject({ pass: 1, blockComplete: false, active: null });
    expect(next.blockId).not.toBe(state.blockId);
    expect(nextBlock(next, T0 + 21 * DAY)).toBe(next);
  });

  it("does not restart a block that is still running", () => {
    const state = times(init(), 4);
    expect(nextBlock(state, T0)).toBe(state);
  });

  it("gives every session a unique ID across blocks", () => {
    let state: State = init();
    for (let block = 0; block < 4; block++)
      state = nextBlock(times(state, 9), T0);
    const ids = state.history.map((s) => s.id);
    expect(ids).toHaveLength(36);
    expect(new Set(ids).size).toBe(36);
  });
});

describe("scheduleDeload", () => {
  it("next makes the following pass lighter", () => {
    const state = times(scheduleDeload(init(), "next"), 6);
    expect(state.blockComplete).toBe(true);
    expect(state.history.map((s) => s.deload)).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
    ]);
  });

  it("later adds a building pass, even once the lighter pass is queued", () => {
    const due = times(init(), 6);
    expect(start(due, T0).active!.deload).toBe(true);
    const later = scheduleDeload(due, "later");
    expect(start(later, T0).active!.deload).toBe(false);
    const end = times(later, 6);
    expect(end.history.filter((s) => s.deload)).toHaveLength(3);
    expect(end.blockComplete).toBe(true);
  });

  it("skip ends after the last building pass", () => {
    const state = times(scheduleDeload(init(), "skip"), 6);
    expect(state.blockComplete).toBe(true);
    expect(state.history.some((s) => s.deload)).toBe(false);
  });

  it("skip ends the block at once when only the lighter pass remains", () => {
    expect(scheduleDeload(times(init(), 6), "skip").blockComplete).toBe(true);
    expect(scheduleDeload(times(init(), 7), "skip").blockComplete).toBe(true);
  });

  it("counts a deload that was trained in, however it ended", () => {
    const weeks = (state: State) => ({
      // What Plan shows, and what Today adds up from the workouts.
      plan: totalPasses(state),
      today: trainedWeeks(state),
      early: deloadEndedEarly(state),
    });
    const begun = times(init(), 7);
    expect(totalPasses(begun)).toBe(3);
    expect(weeks(scheduleDeload(begun, "skip"))).toEqual({
      plan: 3,
      today: 3,
      early: true,
    });
    // Ended before its first workout, it was never one of the weeks.
    expect(weeks(scheduleDeload(times(init(), 6), "skip"))).toEqual({
      plan: 2,
      today: 2,
      early: false,
    });
    expect(weeks(times(scheduleDeload(init(), "skip"), 6))).toEqual({
      plan: 2,
      today: 2,
      early: false,
    });
    expect(weeks(times(init(), 9))).toEqual({
      plan: 3,
      today: 3,
      early: false,
    });
    // The deload of the block before says nothing about the next one.
    const again = nextBlock(scheduleDeload(begun, "skip"), T0);
    expect(totalPasses(scheduleDeload(again, "skip"))).toBe(2);
    expect(deloadEndedEarly(scheduleDeload(again, "skip"))).toBe(false);
  });

  it("can restore a skipped deload", () => {
    const state = scheduleDeload(scheduleDeload(init(), "skip"), "next");
    expect(state).toMatchObject({ skipDeload: false, buildingPasses: 1 });
  });

  it("does not split a lighter pass or rewrite an active workout", () => {
    const begun = times(init(), 7);
    expect(scheduleDeload(begun, "later")).toBe(begun);
    expect(scheduleDeload(begun, "next")).toBe(begun);
    const open = start(times(init(), 6), T0);
    for (const when of ["next", "later", "skip"] as const)
      expect(scheduleDeload(open, when)).toBe(open);
    const building = start(init(), T0);
    expect(scheduleDeload(building, "next").active).toBe(building.active);
    const ended = times(init(), 9);
    expect(scheduleDeload(ended, "later")).toBe(ended);
  });
});

describe("decide", () => {
  it("revalidates, applies once and leaves baseline and active alone", () => {
    const open = freeze(start(init(), T0));
    const next = decide(open, offer(), true);
    expect(mocks.canApply).toHaveBeenCalledWith(open, offer());
    expect(setsOf(next.plan, "bench")).toBe(5);
    expect(next.baseline).toBe(open.baseline);
    expect(next.active).toBe(open.active);
    expect(decide(next, offer(), true)).toBe(next);
  });

  it("declines without changing the plan or needing revalidation", () => {
    mocks.canApply.mockReturnValue(false);
    const state = init();
    const next = decide(state, offer(), false);
    expect(next.plan).toBe(state.plan);
    expect(next.resolved).toEqual(["o1"]);
    expect(decide(next, offer(), true)).toBe(next);
  });

  it("leaves a stale offer unresolved so it can still be declined", () => {
    const state = init();
    mocks.canApply.mockReturnValue(false);
    expect(decide(state, offer(), true)).toBe(state);
    mocks.canApply.mockReturnValue(true);
    expect(decide(state, offer({ slotId: "gone" }), true)).toBe(state);
    const ended = times(state, 9);
    expect(decide(ended, offer(), true)).toBe(ended);
  });

  it("keeps the saved trade-offs in step with the sets", () => {
    const plan = makePlan();
    plan.profile.recent = { chest: 13 };
    const state = init({ ...plan, warnings: planWarnings(plan) });
    expect(state.plan.warnings.join(" ")).toContain("chest 10 of 13");
    const added = decide(state, offer(), true);
    expect(added.plan.warnings.join(" ")).toContain("chest 11 of 13");
    expect(added.plan.warnings).toEqual(planWarnings(added.plan));
    // An edit saves the higher count's text, but the next block starts lower.
    const edited = revise(added, { ...added.plan, name: "Renamed" });
    const next = nextBlock(times(edited, 9), T0 + 30 * DAY);
    expect(setsOf(next.plan, "bench")).toBe(4);
    expect(next.plan.warnings).toEqual(planWarnings(next.plan));
  });

  it("never removes the last set", () => {
    const state = init(makePlan([day("a", ["x", "barbell-bench-press", 1])]));
    const drop = offer({ slotId: "x", delta: -1 });
    expect(decide(state, drop, true)).toBe(state);
  });
});

describe("revise", () => {
  const edit = (state: State, change: (plan: Plan) => void) => {
    const plan = structuredClone(state.plan);
    change(plan);
    return revise(state, plan);
  };

  it("refuses while a workout is active", () => {
    const open = start(init(), T0);
    expect(() => revise(open, open.plan)).toThrow(/Finish/);
  });

  it("keeps the queue on the same day after a reorder", () => {
    const state = edit(times(init(), 1), (p) => p.days.reverse());
    expect(state.nextDayId).toBe("b");
    const end = times(state, 2);
    expect(end.history.map((s) => s.dayId)).toEqual(["a", "b", "c"]);
    // C leads the new order but was just trained, so B opens the next pass.
    expect(end).toMatchObject({ pass: 2, nextDayId: "b" });
  });

  describe("order at the start of a pass", () => {
    const extra = (id = "n") => day(id, [`${id}-curl`, "barbell-curl", 2]);
    const order = (state: State) => state.history.map((s) => s.dayId).join("");
    const move = (id: string) => (p: Plan) =>
      void p.days.sort((x, y) => +(y.id === id) - +(x.id === id));

    it("follows a reorder made before the first workout", () => {
      const state = edit(init(), move("c"));
      expect(state.nextDayId).toBe("c");
      expect(order(times(state, 6))).toBe("cabcab");
    });

    it("follows a reorder made before week 2, even onto the day just trained", () => {
      const state = edit(times(init(), 3), move("c"));
      expect(state).toMatchObject({ pass: 2, nextDayId: "c" });
      // Unrelated edits keep that choice.
      const later = edit(state, (p) => {
        p.name = "Renamed";
        p.days.push(extra());
      });
      expect(later.nextDayId).toBe("c");
      expect(order(times(state, 3))).toBe("abccab");
    });

    it("does not repeat a day added in front mid-pass", () => {
      const state = edit(times(init(), 1), (p) => p.days.unshift(extra()));
      expect(state.nextDayId).toBe("b");
      const rolled = times(state, 3);
      expect(rolled).toMatchObject({ pass: 2, nextDayId: "a" });
      expect(order(times(rolled, 5))).toBe("abcnabcna");
      // Edits that leave N in front do not bring the repeat back.
      expect(edit(rolled, (p) => (p.name = "Renamed")).nextDayId).toBe("a");
      expect(edit(rolled, (p) => p.days.push(extra("m"))).nextDayId).toBe("a");
      expect(edit(rolled, (p) => p.days.splice(1, 1)).nextDayId).toBe("b");
    });

    it("repeats a day when it is the only one", () => {
      const state = times(init(makePlan([day("a", bench)])), 1);
      expect(state).toMatchObject({ pass: 2, nextDayId: "a" });
    });

    it("applies the same rule when a block repeats", () => {
      const ended = times(
        edit(times(init(), 7), (p) => p.days.unshift(extra())),
        3,
      );
      expect(ended.blockComplete).toBe(true);
      expect(nextBlock(ended, T0).nextDayId).toBe("a");
      const chosen = edit(edit(ended, move("a")), move("n"));
      expect(nextBlock(chosen, T0).nextDayId).toBe("n");
      const cut = scheduleDeload(times(init(), 7), "skip");
      expect(nextBlock(cut, T0).nextDayId).toBe("b");
      const early = scheduleDeload(times(init(), 6), "skip");
      expect(nextBlock(early, T0).nextDayId).toBe("a");
    });
  });

  it("moves on when the next day is removed", () => {
    const state = edit(times(init(), 1), (p) => p.days.splice(1, 1));
    expect(state).toMatchObject({ pass: 1, nextDayId: "c" });
  });

  it("closes the pass when the last unfinished day is removed", () => {
    const drop = (p: Plan) => void p.days.pop();
    expect(edit(times(init(), 2), drop)).toMatchObject({
      pass: 2,
      nextDayId: "a",
      doneDayIds: [],
    });
    expect(edit(times(init(), 8), drop).blockComplete).toBe(true);
  });

  it("includes an added day in the current pass", () => {
    const state = edit(times(init(), 2), (p) =>
      p.days.unshift(day("new", ["n", "barbell-curl", 2])),
    );
    const end = times(state, 2);
    expect(end.history.map((s) => s.dayId)).toEqual(["a", "b", "c", "new"]);
    expect(end.pass).toBe(2);
  });

  it("does not repeat a finished day that is removed then restored", () => {
    const state = times(init(), 1);
    const back = revise(
      edit(state, (p) => p.days.shift()),
      state.plan,
    );
    expect(back).toMatchObject({ doneDayIds: ["a"], nextDayId: "b" });
  });

  it("carries edits to the next block without accepted offers", () => {
    let state = decide(init(), offer(), true);
    state = edit(state, (p) => {
      p.days[1].slots[0].exerciseId = "incline-barbell-press";
      p.days[2].slots[0].sets = 2;
    });
    expect(setsOf(state.plan, "bench")).toBe(5);
    expect(setsOf(state.baseline, "bench")).toBe(4);
    const next = nextBlock(times(state, 9), T0 + 30 * DAY);
    expect(next.plan.days[1].slots[0].exerciseId).toBe("incline-barbell-press");
    expect(setsOf(next.plan, "bench-2")).toBe(2);
    expect(setsOf(next.plan, "bench")).toBe(4);
  });

  describe("baseline", () => {
    const accept = (state: State, delta: 1 | -1 = 1) =>
      decide(state, offer({ delta }), true);
    const sets = (n: number) => (p: Plan) => void (p.days[0].slots[0].sets = n);
    const from = (n: number) =>
      init(
        makePlan([
          day("a", ["bench", "barbell-bench-press", n]),
          day("b", incline),
        ]),
      );
    const restarted = (state: State) =>
      setsOf(nextBlock(times(state, 6), T0 + 30 * DAY).plan, "bench");

    it.each([
      ["3, accept 4, edit 3", 3, 1, 3],
      ["3, accept 4, edit 5", 3, 1, 5],
      ["4, accept 3, edit 5", 4, -1, 5],
      ["4, accept 3, edit 4", 4, -1, 4],
    ] as const)("restarts at the edited count: %s", (_, n, delta, edited) => {
      const state = edit(accept(from(n), delta), sets(edited));
      expect(setsOf(state.plan, "bench")).toBe(edited);
      expect(restarted(state)).toBe(edited);
    });

    it("drops an offer accepted after a manual edit", () => {
      const state = accept(edit(from(3), sets(5)));
      expect(setsOf(state.plan, "bench")).toBe(6);
      expect(restarted(state)).toBe(5);
    });

    it("keeps the starting count through unrelated edits", () => {
      const state = edit(accept(from(3)), (p) => {
        p.name = "Renamed";
        p.days[1].slots[0].sets = 2;
        p.days[0].slots[0].increment = 5;
        p.days.reverse();
      });
      expect(setsOf(state.plan, "bench")).toBe(4);
      expect(restarted(state)).toBe(3);
    });

    it("takes the count shown when the exercise is replaced", () => {
      const state = edit(accept(from(3)), (p) => {
        p.days[0].slots[0].exerciseId = "incline-barbell-press";
      });
      expect(restarted(state)).toBe(4);
      // The replacement then keeps that start through later offers and edits.
      const later = edit(
        decide(state, offer({ id: "o2" }), true),
        (p) => (p.name = "Renamed"),
      );
      expect(setsOf(later.plan, "bench")).toBe(5);
      expect(restarted(later)).toBe(4);
    });
  });

  it("keeps a begun deload light after its finished day is removed", () => {
    const state = edit(times(init(), 7), (p) => p.days.shift());
    expect(state).toMatchObject({ doneDayIds: [], pass: 3, nextDayId: "b" });
    expect(scheduleDeload(state, "later")).toBe(state);
    expect(scheduleDeload(state, "next")).toBe(state);
    expect(start(state, T0).active!.deload).toBe(true);
    const end = times(scheduleDeload(state, "later"), 2);
    expect(end.blockComplete).toBe(true);
    expect(end.history.slice(6).map((s) => s.deload)).toEqual([
      true,
      true,
      true,
    ]);
    expect(scheduleDeload(state, "skip").blockComplete).toBe(true);
  });

  describe("a split replaced during the lighter pass", () => {
    const split = (tag: string, n = 3) =>
      Array.from({ length: n }, (_, i) =>
        day(`${tag}${i}`, [`${tag}-s${i}`, "barbell-curl", 2]),
      );
    const replace = (state: State, tag: string, n?: number) =>
      edit(state, (p) => (p.days = split(tag, n)));
    const lighter = (state: State) =>
      state.history.filter((s) => s.deload).length;

    it("spends only the workouts that were left", () => {
      const before = times(init(), 8);
      const state = replace(before, "x");
      expect(state).toMatchObject({ nextDayId: "x0", blockComplete: false });
      expect(state.history).toBe(before.history);
      expect(passProgress(state)).toEqual({
        done: 2,
        total: 3,
        days: [state.plan.days[0]],
      });
      const end = train(state);
      expect(end.blockComplete).toBe(true);
      expect(lighter(end)).toBe(3);
      expect(importData(exportData(end))).toEqual(end);
      const next = nextBlock(end, T0 + 30 * DAY);
      expect(next).toMatchObject({ pass: 1, nextDayId: "x1" });
      expect(start(next, T0).active!.deload).toBe(false);
    });

    it("ends even when the split is replaced after every workout", () => {
      let state = times(init(), 6);
      for (let i = 0; i < 10 && !state.blockComplete; i++)
        state = replace(train(state), `r${i}`);
      expect(state.blockComplete).toBe(true);
      expect(lighter(state)).toBe(3);
    });

    it("still fits a day added to the plan", () => {
      const state = edit(times(init(), 8), (p) =>
        p.days.push(...split("x", 1)),
      );
      const end = times(state, 2);
      expect(end.blockComplete).toBe(true);
      expect(lighter(end)).toBe(4);
    });

    it("saves the edit and ends the block when no lighter work is left", () => {
      const grown = edit(times(init(), 6), (p) =>
        p.days.push(...split("x", 1)),
      );
      const state = replace(times(grown, 3), "y", 2);
      expect(state).toMatchObject({ blockComplete: true, nextDayId: "y0" });
      expect(nextBlock(state, T0).plan.days.map((d) => d.id)).toEqual([
        "y0",
        "y1",
      ]);
    });
  });

  it("prevents an extension that would make a backup unrestorable", () => {
    const state = { ...init(), buildingPasses: MAX_BUILDING_PASSES };
    expect(canDelayDeload(state)).toBe(false);
    expect(scheduleDeload(state, "later")).toBe(state);
    expect(importData(exportData(state))).toEqual(state);
  });

  it("can still delay an unstarted deload after a day is removed", () => {
    const state = edit(times(init(), 6), (p) => p.days.shift());
    const later = scheduleDeload(state, "later");
    expect(start(later, T0).active!.deload).toBe(false);
  });

  it("leaves history untouched", () => {
    const state = times(init(), 2);
    const after = edit(state, (p) => (p.days[0].slots[0].sets = 1));
    expect(after.history).toBe(state.history);
  });

  it("keeps deload timing unless block length was edited", () => {
    const later = scheduleDeload(init(), "later");
    expect(edit(later, (p) => (p.name = "New")).buildingPasses).toBe(3);
    const length = (n: number) => (p: Plan) =>
      void (p.profile.buildingPasses = n);
    expect(edit(later, length(5)).buildingPasses).toBe(5);
    // Shortening cannot turn the current building pass into a deload.
    expect(edit(times(init(), 4), length(1)).buildingPasses).toBe(2);
    // A lighter pass already begun stays lighter.
    expect(edit(times(init(), 7), length(6)).buildingPasses).toBe(2);
  });

  it("does not reopen a completed block", () => {
    const state = edit(times(init(), 9), (p) =>
      p.days.push(day("new", ["n", "barbell-curl", 2])),
    );
    expect(state.blockComplete).toBe(true);
  });
});

it(
  "holds queue invariants through 40 seeded histories of mixed actions",
  { timeout: 30000 },
  () => {
    for (let seed = 1; seed <= 40; seed++) {
      let x = seed;
      const roll = (n: number) => (x = (x * 48271) % 2147483647) % n;
      let state: State = init();
      for (let step = 0; step < 150; step++) {
        const now = T0 + step * DAY;
        const before = state;
        const action = roll(8);
        if (state.blockComplete) state = nextBlock(state, now);
        else if (action < 4)
          state = train(state, now, (s) => ({
            ...s,
            recovery: s.entries.some(
              (e) => e.slot.exerciseId !== "barbell-curl",
            )
              ? { chest: "ready" }
              : {},
          }));
        else if (action === 4)
          state = scheduleDeload(
            state,
            (["next", "later", "skip"] as const)[roll(3)],
          );
        else if (action === 5)
          state = decide(
            state,
            offer({ id: `o${step}`, delta: roll(2) ? 1 : -1 }),
            roll(3) > 0,
          );
        else {
          const plan = structuredClone(state.plan);
          if (action === 6) plan.days.reverse();
          else if (plan.days.length > 1) {
            const at = plan.days.findIndex((d) => d.id !== "a");
            plan.days.splice(at, 1);
          } else
            plan.days.push(day(`n${step}`, [`s${step}`, "barbell-curl", 2]));
          state = revise(state, plan);
        }
        freeze(state);
        if (state.blockComplete)
          expect(totalPasses(state)).toBe(trainedWeeks(state));
        expect(importData(exportData(state))).toEqual(state);
        expect(() => exportData(start(state, now))).not.toThrow();

        const ids = state.plan.days.map((d) => d.id);
        expect(ids).toContain(state.nextDayId);
        expect(state.doneDayIds.every((id) => ids.includes(id))).toBe(true);
        if (!state.blockComplete)
          expect(state.doneDayIds).not.toContain(state.nextDayId);
        expect(state.history.length - before.history.length).toBeLessThan(2);
        const planned = (s: Session) =>
          s.entries.map((e) => [e.slot, e.target, e.sets]);
        expect(
          state.history.slice(0, before.history.length).map(planned),
        ).toEqual(before.history.map(planned));
      }
      const all = state.history.map((s) => s.id);
      expect(new Set(all).size).toBe(all.length);
      // Within a block, lighter sessions only ever come last.
      for (const block of new Set(state.history.map((s) => s.blockId))) {
        const flags = state.history
          .filter((s) => s.blockId === block)
          .map((s) => s.deload);
        expect(flags).toEqual([...flags].sort((a, b) => +a - +b));
      }
    }
  },
);
