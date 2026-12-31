import { describe, expect, it } from "vitest";
import {
  muscles,
  type LoggedSet,
  type Muscle,
  type Plan,
  type Session,
  type State,
} from "./model";
import { dayMinutes } from "./planner";
import { canApply, prescribe, volumeHolds, volumeOffers } from "./progression";
import { decide, revise } from "./session";
import {
  additions,
  begin,
  BENCH as TWO_DAY_BENCH,
  Clock,
  compliant,
  copy,
  freeze,
  handPlan,
  skipAll,
  straight,
  thriving,
  trainPass,
  type Log,
  type Script,
  twoDay,
} from "./simulation/driver";

const CURL = "A/cable-curl";
const PRESS = "A/barbell-bench-press";
const PULL = "A/lat-pulldown";
const room = { minutes: 120, buildingPasses: 20 };

const arms = () =>
  handPlan(
    {
      A: [
        ["cable-curl", 3],
        ["barbell-bench-press", 3],
        ["lat-pulldown", 3],
      ],
    },
    room,
  );
const lifts = (curl: Log, bench: Log, pull: Log): Script["slots"] => ({
  [CURL]: curl,
  [PRESS]: bench,
  [PULL]: pull,
});
const usual = lifts(straight(20, 12), straight(100, 8), straight(55, 10));
const shifted = lifts(straight(20, 10), straight(100, 8), straight(55, 12));

function reorder(state: State, ids: string[]): State {
  const plan = copy(state.plan);
  const day = plan.days[0]!;
  day.slots = ids.map((id) => day.slots.find((s) => s.id === id)!);
  return freeze(revise(state, plan));
}
const target = (state: State, id: string) =>
  prescribe(
    state.plan.days.flatMap((d) => d.slots).find((s) => s.id === id)!,
    state,
  );
function passes(state: State, clock: Clock, scripts: Script[]): State {
  for (const script of scripts) state = trainPass(state, clock, script);
  return state;
}
const NEW = "starts a new comparison";

describe("order changes", () => {
  const moved = [PRESS, PULL, CURL];
  const before = (clock: Clock) =>
    passes(begin(arms()), clock, [{ slots: usual }, { slots: usual }]);

  it("IR-14 restarts curls and pulldown but not bench", () => {
    const old = before(new Clock());
    const state = reorder(old, moved);
    for (const id of [CURL, PULL]) {
      expect(target(old, id).tryExtra).toBe(true);
      expect(target(state, id).tryExtra).toBeUndefined();
      expect(target(state, id).reason).toContain(NEW);
      expect(target(state, id).reason).toContain("planned order");
    }
    expect(target(state, CURL)).toMatchObject({ kg: 20, reps: 12 });
    expect(target(state, PULL)).toMatchObject({ kg: 55, reps: 10 });
    expect(target(state, PRESS)).toEqual(target(old, PRESS));
  });

  it("counts the first new session as sample one, never a gain or a miss", () => {
    const clock = new Clock();
    let state = reorder(before(clock), moved);
    state = passes(state, clock, [{ slots: shifted }]);
    expect(target(state, CURL)).toMatchObject({ kg: 20, reps: 10 });
    expect(target(state, PULL)).toMatchObject({ kg: 55, reps: 12 });
    for (const id of [CURL, PULL]) {
      expect(target(state, id).tryExtra).toBeUndefined();
      expect(target(state, id).reason).not.toMatch(/under target|fell short/);
    }
    state = passes(state, clock, [{ slots: shifted }]);
    expect(target(state, CURL)).toMatchObject({ reps: 10, tryExtra: true });
    expect(target(state, PULL)).toMatchObject({ reps: 12, tryExtra: true });
  });

  it("starts again when an old order returns after training a new one", () => {
    const clock = new Clock();
    let state = reorder(before(clock), moved);
    const undone = reorder(state, [CURL, PRESS, PULL]);
    expect(target(undone, CURL).tryExtra).toBe(true);
    state = passes(state, clock, [{ slots: shifted }]);
    state = reorder(state, [CURL, PRESS, PULL]);
    expect(target(state, CURL).reason).toContain(NEW);
  });

  it("does not regrade a saved session that kept the old target", () => {
    const clock = new Clock();
    let state = reorder(before(clock), moved);
    state = passes(state, clock, [{ slots: shifted }, { slots: shifted }]);
    const legacy = copy(state);
    for (const session of legacy.history.slice(2))
      for (const entry of session.entries)
        if (entry.slot.id === CURL) entry.target.reps = 12;
    expect(target(legacy, CURL)).toMatchObject({ reps: 10, tryExtra: true });
  });

  it("restarts when earlier related work changes by more than one set", () => {
    const state = passes(reorder(begin(arms()), moved), new Clock(), [
      { slots: usual },
      { slots: usual },
    ]);
    const pulls = (sets: number) => {
      const plan = copy(state.plan);
      plan.days[0]!.slots[1]!.sets = sets;
      return target(freeze(revise(state, plan)), CURL);
    };
    expect(pulls(4).tryExtra).toBe(true);
    expect(pulls(5).reason).toContain(NEW);
  });

  it("does not compare a session whose earlier related work was skipped", () => {
    const clock = new Clock();
    const state = passes(reorder(begin(arms()), moved), clock, [
      { slots: usual },
      { slots: usual },
    ]);
    const without = (curl: Log) =>
      passes(state, clock, [
        { slots: { ...usual, [PULL]: skipAll, [CURL]: curl } },
      ]);
    const better = target(without(straight(20, 15)), CURL);
    expect(better).toMatchObject({ kg: 20, reps: 12 });
    expect(better.reason).toContain("not compared");
    const worse = target(without(straight(20, 9)), CURL);
    expect(worse).toMatchObject({ kg: 20, reps: 12 });
    expect(worse.tryExtra).toBeUndefined();
    // Bench shares nothing with the skipped pulldown.
    expect(target(without(straight(20, 9)), PRESS).tryExtra).toBe(true);
  });

  it("carries no promotion or failed heavier attempt into the new spot", () => {
    const run = (curl: Log) => {
      const clock = new Clock();
      const slots = { ...usual, [CURL]: straight(20, 15) };
      return reorder(
        passes(begin(arms()), clock, [
          { slots },
          { slots: { ...slots, [CURL]: curl } },
        ]),
        moved,
      );
    };
    expect(target(run(straight(20, 15)), CURL)).toMatchObject({
      kg: 20,
      reps: 15,
    });
    expect(target(run(straight(30, 5, 0)), CURL).kg).toBe(20);
  });

  it("keeps a discomfort ceiling and the lighter week across a reorder", () => {
    const clock = new Clock();
    const sore = passes(before(clock), clock, [
      {
        slots: { ...usual, [CURL]: straight(10, 10) },
        feedback: (m: Muscle) => ({ discomfort: m === "biceps" }),
      },
    ]);
    const state = reorder(sore, moved);
    expect(target(state, CURL).kg).toBe(10);
    expect(target(state, CURL).reason).toContain("discomfort");
    const light = target({ ...state, pass: 21 }, CURL);
    expect(light.kg).toBe(10);
    expect(light.sets).toBe(2);
  });
});

describe("a steady difference from the planned earlier work", () => {
  const PUSH = "A/triceps-pushdown";
  const ASIDE = "not compared";
  const pushDay = () =>
    handPlan(
      {
        A: [
          ["barbell-bench-press", 3],
          ["triceps-pushdown", 3],
        ],
      },
      room,
    );
  const bench =
    (sets: number, extra: Partial<LoggedSet> = {}): Log =>
    (entry) =>
      Array.from({ length: Math.max(sets, entry.target.sets) }, (_, i) =>
        i < sets ? { kg: 80, reps: 8, rir: 2, ...extra } : "skip",
      );
  const day = (
    sets: number,
    reps = 10,
    extra?: Partial<LoggedSet>,
  ): Script => ({
    slots: { [PRESS]: bench(sets, extra), [PUSH]: straight(40, reps) },
  });
  const after = (...scripts: Script[]) =>
    passes(begin(pushDay()), new Clock(), scripts);
  const push = (...scripts: Script[]) => target(after(...scripts), PUSH);

  it.each([5, 1])("progresses pushdowns after %i of 3 bench sets", (sets) => {
    const once = push(day(sets));
    expect(once.tryExtra).toBeUndefined();
    for (const count of [2, 3, 4]) {
      const next = push(...Array.from({ length: count }, () => day(sets)));
      expect(next).toMatchObject({ kg: 40, reps: 10, tryExtra: true });
      expect(next.reason).not.toContain(NEW);
      expect(next.reason).not.toContain(ASIDE);
      expect(next.reason).toContain("instead of the planned 3");
    }
  });

  it("builds on extra reps and then weight in that context", () => {
    expect(push(day(5, 10), day(5, 11), day(5, 11))).toMatchObject({
      kg: 40,
      reps: 11,
      tryExtra: true,
    });
    expect(push(day(5, 15), day(5, 15)).kg).toBeGreaterThan(40);
  });

  it("still leaves out a one-off difference in either direction", () => {
    const usualPlan = push(day(3), day(3), day(5, 14));
    expect(usualPlan).toMatchObject({ kg: 40, reps: 10 });
    expect(usualPlan.reason).toContain(ASIDE);
    expect(usualPlan.reason).not.toContain("instead of the planned");
    const usualExtra = push(day(5), day(5), day(3, 14));
    expect(usualExtra).toMatchObject({ kg: 40, reps: 10 });
    expect(usualExtra.reason).toContain(ASIDE);
    // The exception does not break the run on either side of it.
    expect(push(day(5), day(3, 14), day(5), day(5)).reason).toContain(
      "3 times",
    );
    // Occasional extras that never repeat back to back are not a habit.
    expect(push(day(3), day(3), day(5, 14), day(3), day(5, 14))).toMatchObject({
      kg: 40,
      reps: 10,
    });
  });

  it("follows the lifter back to the planned work", () => {
    const back = push(day(5, 12), day(5, 12), day(3), day(3));
    expect(back).toMatchObject({ kg: 40, reps: 10, tryExtra: true });
    expect(back.reason).not.toContain("instead of the planned");
  });

  it("needs two sessions that agree with each other", () => {
    const next = push(day(5), day(7), day(1));
    expect(next.tryExtra).toBeUndefined();
    expect(next.reason).toContain(NEW);
  });

  it("does not treat a repeatedly skipped lift as the usual work", () => {
    const next = push(day(0), day(0), day(0));
    expect(next.tryExtra).toBeUndefined();
    expect(next.reason).toContain(NEW);
  });

  it.each<Partial<LoggedSet>>([
    { stop: "discomfort" },
    { stop: "interrupted" },
    { partial: true },
  ])("does not build a habit from earlier work with %o", (extra) => {
    const bad = day(1, 10, extra);
    expect(push(bad, bad, bad).tryExtra).toBeUndefined();
    expect(push(bad, bad, bad).reason).toContain(NEW);
    const once = push(day(1), day(1), day(1, 14, extra));
    expect(once).toMatchObject({ kg: 40, reps: 10 });
    expect(once.reason).toContain("uncomfortable or cut short");
  });

  it("does not build a habit when chest discomfort was reported", () => {
    const sore: Script = {
      ...day(1),
      feedback: (m) => ({ discomfort: m === "chest" }),
    };
    expect(push(sore, sore).tryExtra).toBeUndefined();
  });

  it("starts again when the prescription or order changes", () => {
    const state = after(day(5), day(5), day(5));
    const plan = copy(state.plan);
    plan.days[0]!.slots[0]!.sets = 1;
    const fewer = freeze(revise(state, plan));
    expect(target(fewer, PUSH).reason).toContain(NEW);
    expect(target(reorder(state, [PUSH, PRESS]), PUSH).reason).toContain(NEW);

    // Sessions under the new plan form their own habit.
    const clock = new Clock(state.history.at(-1)!.finishedAt!);
    const once = passes(fewer, clock, [day(5)]);
    expect(target(once, PUSH).tryExtra).toBeUndefined();
    const twice = passes(once, clock, [day(5)]);
    expect(target(twice, PUSH).tryExtra).toBe(true);
    expect(target(twice, PUSH).reason).toContain("twice");
  });

  it("does not turn unplanned extra sets into a volume offer", () => {
    const run = (sets: number) => {
      const script = { ...day(sets), ...thriving };
      return additions(after(script, script, script)).map((o) => o.muscle);
    };
    expect(run(3)).toContain("triceps");
    expect(run(5)).not.toContain("triceps");
  });
});

describe("additions and overlapping work", () => {
  /** Curls on their own day, so a skipped pull never changes their order. */
  const split = () =>
    handPlan(
      {
        A: [["lat-pulldown", 3]],
        B: [
          ["cable-curl", 3],
          ["back-squat", 3],
        ],
      },
      room,
    );
  const curlsOnly: Pick<Script, "feedback" | "recovery"> = {
    feedback: (m) => ({ workload: m === "biceps" ? "easy" : "right" }),
    recovery: (m) => (m === "biceps" ? "early" : "ready"),
  };
  const three = (last: Script, plan = split()) =>
    passes(begin(plan), new Clock(), [
      curlsOnly,
      curlsOnly,
      { ...curlsOnly, ...last },
    ]);
  const grows = (state: State, muscle: Muscle) =>
    additions(state).some((o) => o.muscle === muscle);

  it("WL-08 holds curls when pulls were skipped, not when squats were", () => {
    expect(grows(three({}), "biceps")).toBe(true);
    const missed = three({ slots: { "A/lat-pulldown": skipAll } });
    expect(grows(missed, "biceps")).toBe(false);
    expect(volumeHolds(missed)).toMatchObject([{ muscle: "biceps" }]);
    expect(volumeHolds(missed)[0]!.reason).toContain("Lat Pulldown");
    expect(grows(three({ slots: { "B/back-squat": skipAll } }), "biceps")).toBe(
      true,
    );
  });

  it("holds after contributing work changes, but accepts a like-for-like swap", () => {
    const state = three({});
    const offer = additions(state).find((o) => o.muscle === "biceps")!;
    const edit = (change: (plan: Plan) => void) => {
      const plan = copy(state.plan);
      change(plan);
      return freeze(revise(state, plan));
    };
    const more = edit((p) => void p.days[0]!.slots[0]!.sets++);
    expect(canApply(more, offer)).toBe(false);
    const fly = edit((p) => {
      p.days[0]!.slots[0]!.exerciseId = "cable-pullover";
    });
    expect(canApply(fly, offer)).toBe(false);
    const pullUp = edit((p) => {
      p.days[0]!.slots[0]!.exerciseId = "pull-up";
    });
    expect(canApply(pullUp, offer)).toBe(true);
  });

  it("holds when a contributing lift was uncomfortable", () => {
    const state = three({
      feedback: (m) => ({
        workload: "easy",
        discomfort: m === "back",
      }),
    });
    expect(grows(state, "biceps")).toBe(false);
  });

  const push = (chest: string) =>
    handPlan({ A: [[chest, 3]], B: [["triceps-pushdown", 3]] }, room);
  const ready = (plan: Plan) =>
    passes(begin(plan), new Clock(), [thriving, thriving, thriving]);

  it("lets only one of two overlapping additions through, in either order", () => {
    const state = ready(push("barbell-bench-press"));
    const offers = additions(state);
    expect(offers.map((o) => o.muscle).sort()).toEqual(["chest", "triceps"]);
    for (const offer of offers) expect(offer.reason).toContain("overlaps with");
    for (const [first, second] of [offers, [...offers].reverse()]) {
      const after = decide(state, first!, true);
      expect(canApply(after, second!)).toBe(false);
      expect(decide(after, second!, true)).toBe(after);
      expect(additions(after)).toEqual([]);
      // Declining uses no evidence, so the other choice stays open.
      expect(canApply(decide(state, first!, false), second!)).toBe(true);
    }
  });

  it("allows both when the chest lift does not work triceps", () => {
    let state = ready(push("pec-deck"));
    const offers = additions(state);
    expect(offers).toHaveLength(2);
    for (const offer of offers) {
      expect(canApply(state, offer)).toBe(true);
      state = decide(state, offer, true);
    }
  });

  it("names side effects and avoids a muscle with discomfort", () => {
    const state = ready(push("barbell-bench-press"));
    const chest = additions(state).find((o) => o.muscle === "chest")!;
    expect(chest.reason).toContain(
      "adds work for your triceps and front delts",
    );
    const hurt = copy(state);
    hurt.history.at(-1)!.feedback.triceps!.discomfort = true;
    expect(additions(hurt)).toEqual([]);
    expect(canApply(hurt, chest)).toBe(false);
  });

  it("can add to a lift without that overlap instead", () => {
    const plan = handPlan(
      {
        A: [["barbell-bench-press", 3]],
        B: [
          ["pec-deck", 4],
          ["triceps-pushdown", 3],
        ],
      },
      room,
    );
    const state = ready(plan);
    const at = (s: State) =>
      additions(s).find((o) => o.muscle === "chest")?.slotId;
    expect(at(state)).toBe("A/barbell-bench-press");
    const hurt = copy(state);
    hurt.history.at(-1)!.feedback.triceps!.discomfort = true;
    expect(at(hurt)).toBe("B/pec-deck");
  });

  it("checks each day's own time limit", () => {
    const base = ready(push("pec-deck"));
    const extra = copy(base.plan.days[0]!);
    extra.slots[0]!.sets++;
    const need = dayMinutes(extra);
    // The simulation logs an hour per workout. Here the logged pace agrees
    // with the estimate, so the day's own limit alone decides.
    const pace = Math.floor(dayMinutes(base.plan.days[0]!)) * 60_000;
    const limited = (minutes: number) => {
      const state = copy(base);
      for (const s of state.history)
        if (s.finishedAt != null) s.finishedAt = s.startedAt + pace;
      state.plan.profile.schedule = [
        { weekday: 0, minutes },
        { weekday: 3, minutes: 120 },
      ];
      return additions(state).map((o) => o.muscle);
    };
    expect(limited(need)).toContain("chest");
    expect(limited(need - 1)).toEqual(["triceps"]);
  });

  it("still offers growth when every gap is longer than 60 hours", () => {
    const clock = new Clock();
    let state = begin(push("pec-deck"));
    for (let i = 0; i < 3; i++) {
      clock.next(2);
      state = trainPass(state, clock, thriving);
    }
    const gaps = state.history
      .filter((s: Session) => s.dayId === "A")
      .map((s) => s.startedAt);
    expect(gaps[1]! - gaps[0]!).toBeGreaterThan(60 * 3_600_000);
    expect(additions(state)).toHaveLength(2);
  });

  it("offers a reduction after a reorder on soreness and hard work alone", () => {
    const clock = new Clock();
    const strained: Script = {
      feedback: { workload: "hard" },
      recovery: "sore",
    };
    let state = passes(begin(arms()), clock, [strained, strained]);
    state = reorder(state, [PRESS, PULL, CURL]);
    state = passes(state, clock, [strained, strained]);
    const offer = volumeOffers(state).find((o) => o.muscle === "biceps");
    expect(offer).toMatchObject({ delta: -1 });
  });

  it("reads a two-day history deterministically and never changes it", () => {
    const state = passes(begin(twoDay(room)), new Clock(), [
      { log: compliant() },
      { log: compliant() },
    ]);
    const saved = copy(state);
    const once = target(state, TWO_DAY_BENCH);
    expect(target(state, TWO_DAY_BENCH)).toEqual(once);
    expect(state).toEqual(saved);
  });

  it("fits every muscle into the 31-bit overlap mask", () => {
    expect(muscles.length).toBeLessThanOrEqual(31);
  });
});
