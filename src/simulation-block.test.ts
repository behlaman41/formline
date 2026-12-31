import { describe, expect, it } from "vitest";
import {
  equipment,
  exercise,
  muscles,
  type Plan,
  type Priority,
  type Profile,
  type Muscle,
  type State,
} from "./model";
import {
  dayMinutes,
  defaultProfile,
  generatePlan,
  planWarnings,
} from "./planner";
import {
  decide,
  finish,
  fresh,
  nextBlock,
  revise,
  scheduleDeload,
  start,
} from "./session";
import { exportData, importData } from "./storage";
import { canApply, volumeOffers } from "./progression";
import {
  BENCH,
  Clock,
  DAY,
  SQUAT,
  T0,
  additions,
  begin,
  close,
  compliant,
  copy,
  freeze,
  handPlan,
  muscleSets,
  nextEntry,
  open,
  perform,
  setMap,
  skipAll,
  straight,
  takeOffers,
  thriving,
  train,
  trainBlock,
  trainPass,
  twoDay,
  verbatim,
  type Script,
} from "./simulation/driver";

const mains: Muscle[] = [
  "chest",
  "back",
  "side_delts",
  "biceps",
  "triceps",
  "quads",
  "hamstrings",
  "calves",
];
const priorities = (
  over: Partial<Record<Muscle, Priority>> = {},
  main: Priority = "grow",
) =>
  Object.fromEntries(
    muscles.map((m) => [m, over[m] ?? (mains.includes(m) ? main : "off")]),
  ) as Profile["priorities"];
const make = (over: Partial<Profile> = {}): Plan =>
  freeze(
    generatePlan(
      freeze({ ...defaultProfile(), equipment: [...equipment], ...over }),
    ),
  );

const lifters: Record<string, Partial<Profile>> = {
  balanced: {
    goal: "balanced",
    days: 4,
    minutes: 60,
    priorities: priorities(),
  },
  specialize: {
    goal: "specialize",
    days: 4,
    minutes: 75,
    priorities: priorities({ chest: "emphasize", side_delts: "emphasize" }),
  },
  maintain: {
    goal: "maintain",
    days: 2,
    minutes: 60,
    priorities: priorities({}, "maintain"),
  },
  cutting: {
    goal: "balanced",
    cutting: true,
    days: 3,
    minutes: 60,
    priorities: priorities(),
  },
};

describe.each(Object.entries(lifters))(
  "full block for a %s lifter",
  (_name, over) => {
    it("builds, lightens, ends once and restarts from the starting allocation", () => {
      const plan = make({ ...over, buildingPasses: 4 });
      const clock = new Clock();
      const first = begin(plan);
      const start0 = setMap(first.plan);
      let snapshots: ReturnType<typeof verbatim> = [];
      let state = trainBlock(
        first,
        clock,
        { log: compliant(40), ...thriving },
        (s) => {
          // Completed work is append-only, whatever was decided in between.
          expect(verbatim(s.history).slice(0, snapshots.length)).toEqual(
            snapshots,
          );
          expect(s.history).toHaveLength(snapshots.length + 1);
          snapshots = verbatim(s.history);
          return takeOffers(s);
        },
      );

      const history = state.history;
      expect(history).toHaveLength(plan.days.length * 5);
      expect(history.map((s) => s.dayId)).toEqual(
        Array.from({ length: 5 }, () => plan.days.map((d) => d.id)).flat(),
      );
      expect(new Set(history.map((s) => s.id)).size).toBe(history.length);
      expect(new Set(history.map((s) => s.blockId))).toEqual(
        new Set([first.blockId]),
      );
      history.forEach((s, i) => {
        const pass = Math.floor(i / plan.days.length) + 1;
        expect(s.pass).toBe(pass);
        expect(s.deload).toBe(pass === 5);
        expect(s.finishedAt).toBeGreaterThan(s.startedAt);
      });

      const last = plan.days.length;
      const build = history.slice(-2 * last, -last).flatMap((s) => s.entries);
      const light = history.slice(-last).flatMap((s) => s.entries);
      for (const easy of light) {
        const hard = build.find((e) => e.slot.id === easy.slot.id)!;
        expect(easy.target.sets).toBeGreaterThan(0);
        expect(easy.target.sets).toBeLessThanOrEqual(hard.target.sets);
        expect(easy.target.rir).toBeGreaterThan(hard.target.rir);
        expect(easy.target.kg!).toBeLessThanOrEqual(hard.target.kg!);
        expect(easy.target.tryExtra).not.toBe(true);
      }
      const total = (es: typeof light) =>
        es.reduce((n, e) => n + e.target.sets, 0);
      expect(total(light)).toBeLessThan(total(build));

      expect(state.blockComplete).toBe(true);
      expect(state.active).toBeNull();
      expect(additions(state)).toEqual([]);

      const done = copy(history);
      state = freeze(nextBlock(state, clock.next(3)));
      expect(state.blockId).not.toBe(first.blockId);
      expect(state).toMatchObject({
        pass: 1,
        blockComplete: false,
        active: null,
        nextDayId: plan.days[0].id,
      });
      expect(setMap(state.plan)).toEqual(start0);
      expect(state.history).toEqual(done);

      // Second block runs too, and its opening loads come from building work.
      const opening = open(state, clock.next()).active!;
      expect(opening).toMatchObject({ pass: 1, deload: false });
      for (const e of opening.entries) {
        const hard = build.find((b) => b.slot.id === e.slot.id)!;
        if (hard.target.kg)
          expect(e.target.kg!).toBeGreaterThan(hard.target.kg * 0.85);
        expect(e.target.sets).toBe(start0[e.slot.id]);
      }
      state = trainBlock(state, clock, { log: compliant(40) });
      expect(state.history).toHaveLength(done.length * 2);
      expect(verbatim(state.history).slice(0, done.length)).toEqual(
        verbatim(done),
      );
    });
  },
);

describe("plans respect the lifter's limits", () => {
  const cases = [2, 3, 4, 5, 6].flatMap((days) =>
    [30, 45, 60, 90].flatMap((minutes) =>
      Object.entries(lifters).map(([name, l]) => ({
        ...l,
        name,
        days,
        minutes,
      })),
    ),
  );
  it.each(cases)(
    "$name, $days days of $minutes minutes",
    ({ name: _n, ...over }) => {
      const plan = make(over);
      expect(plan.days.length).toBeGreaterThan(0);
      expect(plan.days.length).toBeLessThanOrEqual(over.days);
      const ids = plan.days.flatMap((d) => [d.id, ...d.slots.map((s) => s.id)]);
      expect(new Set(ids).size).toBe(ids.length);
      const notes = [...plan.warnings, ...planWarnings(plan)];
      for (const day of plan.days)
        if (dayMinutes(day) > over.minutes)
          expect(notes.length).toBeGreaterThan(0);
      for (const m of muscles) {
        const sets = muscleSets(plan, m);
        if (over.priorities![m] === "off") expect(sets, m).toBe(0);
        // Work that did not fit is named, never silently dropped.
        else if (sets === 0) expect(notes.length, m).toBeGreaterThan(0);
      }
      expect(make(over)).toEqual(plan);
    },
  );

  it("honours equipment and excluded exercises", () => {
    const plan = make({
      days: 3,
      minutes: 75,
      priorities: priorities(),
      equipment: ["dumbbell", "bodyweight"],
      excluded: ["dumbbell-bench-press", "pull-up"],
    });
    const used = plan.days.flatMap((d) =>
      d.slots.map((s) => exercise(s.exerciseId)),
    );
    expect(used.length).toBeGreaterThan(0);
    for (const x of used) {
      expect(["dumbbell", "bodyweight"]).toContain(x.type);
      expect(["dumbbell-bench-press", "pull-up"]).not.toContain(x.id);
    }
  });

  it("gives an emphasized muscle a larger share than it had when growing", () => {
    const base = { days: 4, minutes: 75 };
    const share = (p: Plan) =>
      muscleSets(p, "chest") /
      p.days.flatMap((d) => d.slots).reduce((n, s) => n + s.sets, 0);
    const grow = make({ ...base, goal: "balanced", priorities: priorities() });
    const focus = make({
      ...base,
      goal: "specialize",
      priorities: priorities({ chest: "emphasize" }),
    });
    expect(share(focus)).toBeGreaterThan(share(grow));
  });

  it("counts both sides of unilateral work as time", () => {
    const day = (id: string) => handPlan({ A: [[id, 4]] }).days[0];
    expect(dayMinutes(day("dumbbell-row"))).toBeGreaterThan(
      dayMinutes(day("barbell-row")),
    );
  });
});

/** Trains until an extra set is on the table, or the passes run out. */
function untilOffer(
  plan: Plan,
  script: Script = {},
  passes = 6,
): { state: State; clock: Clock } {
  const clock = new Clock();
  let state = begin(plan);
  for (let i = 0; i < passes * plan.days.length; i++) {
    state = train(state, clock.next(), { ...thriving, ...script });
    if (additions(state).length) break;
  }
  return { state, clock };
}
const roomy = (over: Partial<Profile> = {}) =>
  twoDay({ minutes: 120, buildingPasses: 8, ...over });

describe("extra sets are earned, optional and bounded", () => {
  it("offers one set when work is complete, easy and recovered early", () => {
    const { state } = untilOffer(roomy());
    const offers = additions(state);
    expect(offers.length).toBeGreaterThan(0);
    expect(new Set(volumeOffers(state).map((o) => o.muscle)).size).toBe(
      volumeOffers(state).length,
    );
    for (const o of offers) {
      expect(o.reason.trim()).not.toBe("");
      expect(canApply(state, o)).toBe(true);
    }
    // Merely being offered a set changes nothing.
    expect(setMap(state.plan)).toEqual(setMap(state.baseline));
  });

  it("accepting adds exactly one set, once, and leaves history and baseline alone", () => {
    const { state } = untilOffer(roomy());
    const offer = additions(state)[0];
    const after = freeze(decide(state, offer, true));
    expect(setMap(after.plan)).toEqual({
      ...setMap(state.plan),
      [offer.slotId]: setMap(state.plan)[offer.slotId] + 1,
    });
    expect(after.history).toEqual(state.history);
    expect(after.baseline).toEqual(state.baseline);
    expect(canApply(after, offer)).toBe(false);
    expect(volumeOffers(after).map((o) => o.id)).not.toContain(offer.id);
    expect(volumeOffers(after).map((o) => o.muscle)).not.toContain(
      offer.muscle,
    );
  });

  it("does not pair the new set with a harder target on the same lift", () => {
    let { state, clock } = untilOffer(roomy());
    const offer = additions(state)[0];
    state = freeze(decide(state, offer, true));
    for (let i = 0; i < 2; i++) {
      const active = open(state, clock.next()).active!;
      const entry = active.entries.find((e) => e.slot.id === offer.slotId);
      if (entry) {
        const before = state.history
          .flatMap((s) => s.entries)
          .filter((e) => e.slot.id === offer.slotId)
          .at(-1)!;
        expect(entry.target.sets).toBe(before.target.sets + 1);
        expect(entry.target.tryExtra).not.toBe(true);
        expect(entry.target.kg).toBe(before.target.kg ?? 60);
        return;
      }
      state = train(state, clock.now, thriving);
    }
    expect.unreachable("the offered slot never came up");
  });

  it("declining keeps the plan and does not ask the same question again", () => {
    const { state } = untilOffer(roomy());
    const offer = additions(state)[0];
    const after = freeze(decide(state, offer, false));
    expect(after.plan).toEqual(state.plan);
    expect(volumeOffers(after).map((o) => o.id)).not.toContain(offer.id);
  });

  it("does not offer more than one set per muscle per pass over a block", () => {
    const clock = new Clock();
    // Chest is trained twice each pass, so it could be counted twice.
    let state = begin(
      handPlan(
        {
          A: [
            ["barbell-bench-press", 3],
            ["barbell-row", 3],
          ],
          B: [
            ["incline-dumbbell-press", 3],
            ["back-squat", 3],
          ],
        },
        { minutes: 120, buildingPasses: 6 },
      ),
    );
    while (!state.blockComplete) {
      const before = state;
      state = trainPass(state, clock, thriving);
      state = takeOffers(state);
      for (const m of ["chest", "back", "quads"] as Muscle[])
        expect(
          muscleSets(state.plan, m) - muscleSets(before.plan, m),
        ).toBeLessThanOrEqual(1);
    }
    expect(muscleSets(state.plan, "chest")).toBeGreaterThan(6);
  });

  const vetoes: Record<string, { plan?: Partial<Profile>; script?: Script }> = {
    "during a cut": { plan: { cutting: true } },
    "ordinary recovery": { script: { recovery: "ready" } },
    "sore muscles": { script: { recovery: "sore" } },
    "recovery never answered": { script: { recovery: () => undefined } },
    "feedback never answered": { script: { feedback: () => undefined } },
    "hard workload": { script: { feedback: { workload: "hard" } } },
    "a low pump alone": {
      script: {
        feedback: { workload: "right", pump: "low" },
        recovery: "ready",
      },
    },
    discomfort: {
      script: { feedback: { workload: "easy", discomfort: true } },
    },
    "half the work skipped": {
      script: {
        log: (e) =>
          compliant()(e, null as never).map((s, i) => (i ? "skip" : s)),
      },
    },
    "everything skipped": { script: { log: skipAll } },
  };
  for (const [name, v] of Object.entries(vetoes))
    it(`no extra set: ${name}`, () => {
      const { state } = untilOffer(roomy(v.plan), v.script);
      expect(additions(state)).toEqual([]);
      expect(setMap(state.plan)).toEqual(setMap(state.baseline));
    });

  it("no extra set for maintained muscles", () => {
    const plan = roomy();
    for (const m of Object.keys(plan.profile.priorities) as Muscle[])
      if (plan.profile.priorities[m] === "grow")
        plan.profile.priorities[m] = "maintain";
    expect(
      additions(
        untilOffer({ ...plan, profile: { ...plan.profile, goal: "maintain" } })
          .state,
      ),
    ).toEqual([]);
  });

  it("a cut still lets load progress", () => {
    const clock = new Clock();
    let state = begin(twoDay({ cutting: true }));
    for (let i = 0; i < 2; i++)
      state = trainPass(state, clock, {
        slots: { [BENCH]: straight(100, 10) },
      });
    expect(nextEntry(state, BENCH).target).toMatchObject({
      kg: 102.5,
      sets: 3,
    });
  });

  it("no extra set when the day is already full", () => {
    const plan = roomy();
    const full = Math.ceil(Math.max(...plan.days.map(dayMinutes)));
    const day = plan.days.find((d) => Math.ceil(dayMinutes(d)) === full)!;
    const { state } = untilOffer(roomy({ minutes: full }), {}, 6);
    expect(state.history.length).toBeGreaterThan(plan.days.length); // it did train
    const after = takeOffers(state).plan.days.find((d) => d.id === day.id)!;
    expect(dayMinutes(after)).toBeLessThanOrEqual(full);
  });

  it("two muscles competing for the last free minutes cannot both take them", () => {
    const base = handPlan({
      A: [
        ["barbell-bench-press", 3],
        ["barbell-row", 3],
      ],
    });
    const plus = (i: number) => {
      const day = copy(base.days[0]);
      day.slots[i].sets++;
      return dayMinutes(day);
    };
    const minutes = Math.ceil(Math.max(plus(0), plus(1)));
    const both = copy(base.days[0]);
    both.slots.forEach((s) => s.sets++);
    expect(dayMinutes(both)).toBeGreaterThan(minutes); // the premise
    const plan = handPlan(
      {
        A: [
          ["barbell-bench-press", 3],
          ["barbell-row", 3],
        ],
      },
      { minutes, buildingPasses: 8 },
    );
    // The generic simulation logs an hour per workout. Here the observed
    // pace, like the estimate, must leave enough time for exactly one set.
    const clock = new Clock();
    let state = begin(plan);
    for (let i = 0; i < 6 && !additions(state).length; i++) {
      const at = clock.next();
      const done = perform(open(state, at), thriving);
      state = finish(done, at + dayMinutes(plan.days[0]) * 60_000);
    }
    expect(additions(state).length).toBeGreaterThan(0);
    const after = takeOffers(state);
    expect(dayMinutes(after.plan.days[0])).toBeLessThanOrEqual(minutes);
    const added = Object.entries(setMap(after.plan)).filter(
      ([id, n]) => n > setMap(state.plan)[id],
    );
    expect(added).toHaveLength(1);
  });

  it("repeated poor recovery with falling reps offers one fewer set, by consent", () => {
    const clock = new Clock();
    let state = begin(roomy());
    for (const reps of [10, 9, 8, 7, 6]) {
      state = trainPass(state, clock, {
        log: straight(100, reps, 0),
        feedback: { workload: "hard" },
        recovery: "sore",
      });
      expect(additions(state)).toEqual([]);
      expect(setMap(state.plan)).toEqual(setMap(state.baseline));
    }
    const offer = volumeOffers(state).find((o) => o.delta === -1);
    expect(offer).toBeDefined();
    const after = decide(state, offer!, true);
    expect(setMap(after.plan)).toEqual({
      ...setMap(state.plan),
      [offer!.slotId]: 2,
    });
    expect(after.baseline).toEqual(state.baseline);
  });

  it("a unilateral set counts once", () => {
    const { state } = untilOffer(
      handPlan(
        { A: [["dumbbell-row", 4]] },
        { minutes: 120, buildingPasses: 8 },
      ),
    );
    const offer = additions(state)[0];
    expect(offer).toBeDefined();
    expect(muscleSets(decide(state, offer, true).plan, "back")).toBe(5);
  });
});

describe("skips and pauses leave no debt", () => {
  it("skipping a workout advances the queue and holds its plan", () => {
    const clock = new Clock();
    let state = begin(twoDay());
    state = trainPass(state, clock, { slots: { [BENCH]: straight(100, 8) } });
    const held = nextEntry(state, BENCH).target;
    state = train(state, clock.next(), { log: skipAll });
    expect(state.nextDayId).toBe("B");
    expect(state.pass).toBe(2);
    state = train(state, clock.next());
    expect(state).toMatchObject({ pass: 3, nextDayId: "A" });
    const next = nextEntry(state, BENCH).target;
    expect([next.kg, next.reps, next.sets]).toEqual([
      held.kg,
      held.reps,
      held.sets,
    ]);
    expect(volumeOffers(state)).toEqual([]);
  });

  it("finishing with nothing logged records skips, not failures", () => {
    const state = close(open(begin(twoDay()), T0));
    expect(state.history[0].entries.flatMap((e) => e.sets)).toEqual(
      Array(6).fill("skip"),
    );
    expect(state.history[0].entries[0].target.sets).toBe(3);
  });

  it("long gaps do not change what comes next or how much of it there is", () => {
    const run = (gap: number) => {
      const clock = new Clock();
      let state = trainPass(begin(twoDay()), clock, { log: straight(60, 8) });
      const next = open(state, clock.next(gap)).active!;
      return [
        next.dayId,
        next.pass,
        next.entries.map((e) => [e.slot.id, e.target.sets]),
      ];
    };
    expect(run(30)).toEqual(run(2));
  });
});

describe("sessions are durable", () => {
  it("finish is idempotent and a second start never discards logged sets", () => {
    const logged = perform(open(begin(twoDay()), T0));
    let again = logged;
    try {
      again = start(logged, T0 + DAY);
    } catch {
      /* refusing is fine */
    }
    expect(again.active).toEqual(logged.active);
    const done = close(logged);
    expect(finish(done, T0 + 9 * DAY)).toEqual(done);
  });

  it("does not restart a completed block by itself", () => {
    const state = trainBlock(begin(twoDay({ buildingPasses: 2 })), new Clock());
    let after = state;
    try {
      after = start(state, T0 + 99 * DAY);
    } catch {
      /* refusing is fine */
    }
    expect(after.active).toBeNull();
    expect(after.history).toEqual(state.history);
  });

  it("attaches a late recovery answer to the previous exposure only", () => {
    const clock = new Clock();
    let state = begin(twoDay());
    const say = (recovery: Script["recovery"]): Script => ({
      feedback: { workload: "right" },
      recovery,
    });
    state = trainPass(state, clock, say(undefined));
    const before = verbatim(state.history);
    state = train(state, clock.next(), say("sore"));
    expect(state.history[0].feedback.chest).toEqual({
      workload: "right",
      recovery: "sore",
    });
    expect(state.history[1].feedback.quads?.recovery).toBeUndefined();
    expect(state.history[2].feedback.chest?.recovery).toBeUndefined();
    expect(verbatim(state.history).slice(0, 2)).toEqual(before);
    state = train(state, clock.next(), say("ready"));
    state = train(state, clock.next(), say("early"));
    expect(
      state.history.map(
        (s) => s.feedback.chest?.recovery ?? s.feedback.quads?.recovery,
      ),
    ).toEqual(["sore", "ready", "early", undefined, undefined]);
  });

  it("the order of good and bad feedback within a pass does not change set totals", () => {
    const run = (hardDay: string) => {
      let state = begin(
        handPlan(
          {
            A: [["barbell-bench-press", 3]],
            B: [["incline-dumbbell-press", 3]],
          },
          { minutes: 120, buildingPasses: 6 },
        ),
      );
      const clock = new Clock();
      const script = (s: State): Script => ({
        feedback: { workload: s.nextDayId === hardDay ? "hard" : "easy" },
        recovery: "early",
      });
      const seen: number[] = [];
      for (let i = 0; i < 4; i++) {
        state = takeOffers(trainPass(state, clock, script));
        seen.push(muscleSets(state.plan, "chest"));
      }
      return seen;
    };
    expect(run("A")).toEqual(run("B"));
  });

  it("a decision during a workout waits for the next one", () => {
    const { state, clock } = untilOffer(roomy());
    const offer = additions(state)[0];
    const active = open(state, clock.next());
    const decided = freeze(decide(active, offer, true));
    expect(decided.active).toEqual(active.active);
    const done = close(perform(decided));
    expect(done.history.at(-1)!.entries.map((e) => [e.slot, e.target])).toEqual(
      active.active!.entries.map((e) => [e.slot, e.target]),
    );
  });
});

describe("editing a running block", () => {
  const mid = () => {
    const clock = new Clock();
    let state = trainPass(begin(twoDay()), clock, { log: straight(60, 8) });
    state = train(state, clock.next(), { log: straight(60, 8) }); // pass 2, B is next
    return { state, clock };
  };

  it("swaps one lift without touching the rest", () => {
    const { state, clock } = mid();
    const plan = copy(state.plan);
    plan.days[1].slots[1] = {
      ...plan.days[1].slots[1],
      exerciseId: "seated-leg-curl",
    };
    const after = freeze(revise(state, freeze(plan)));
    expect(after.history).toEqual(state.history);
    expect(after).toMatchObject({
      pass: 2,
      nextDayId: "B",
      blockId: state.blockId,
    });
    const [squat, curl] = open(after, clock.next()).active!.entries;
    expect(squat.target).toEqual(nextEntry(state, SQUAT).target);
    expect(curl.slot.exerciseId).toBe("seated-leg-curl");
    expect(curl.target.kg).toBeNull(); // no borrowed load from the old machine
    const finished = trainBlock(after, clock);
    expect(
      nextBlock(finished, clock.next()).plan.days[1].slots[1].exerciseId,
    ).toBe("seated-leg-curl");
  });

  it("follows the queued day by identity when days are reordered or removed", () => {
    const { state, clock } = mid();
    const flipped = {
      ...copy(state.plan),
      days: copy(state.plan.days).reverse(),
    };
    expect(revise(state, flipped).nextDayId).toBe("B");
    const removed = freeze(
      revise(state, { ...copy(state.plan), days: [copy(state.plan.days[0])] }),
    );
    expect(removed.nextDayId).toBe("A");
    expect(removed.history).toEqual(state.history);
    expect(open(removed, clock.next()).active!.dayId).toBe("A");
  });

  it("an added day joins this pass without repeating finished days", () => {
    const { state, clock } = mid();
    const plan = copy(state.plan);
    plan.days.push({
      id: "C",
      name: "Arms",
      slots: [{ id: "C/curl", exerciseId: "cable-curl", sets: 2 }],
    });
    let after = freeze(revise(state, plan));
    after = trainPass(after, clock);
    expect(
      after.history.filter((s) => s.pass === 2).map((s) => s.dayId),
    ).toEqual(["A", "B", "C"]);
  });

  it("does not fold an accepted extra set into the next block's start", () => {
    let { state, clock } = untilOffer(roomy());
    const offer = additions(state)[0];
    state = freeze(decide(state, offer, true));
    const renamed = copy(state.plan);
    renamed.days[0].name = "Push and pull";
    state = freeze(revise(state, renamed));
    expect(setMap(state.plan)[offer.slotId]).toBe(4);
    state = freeze(nextBlock(trainBlock(state, clock), clock.next()));
    expect(state.plan.days[0].name).toBe("Push and pull");
    expect(setMap(state.plan)[offer.slotId]).toBe(3);
  });

  it("never rewrites a workout already in progress", () => {
    const { state, clock } = mid();
    const active = open(state, clock.next());
    const plan = copy(state.plan);
    plan.days[1].slots[0].sets = 1;
    let after = active;
    try {
      after = revise(active, plan);
    } catch {
      /* refusing is fine */
    }
    expect(after.active).toEqual(active.active);
    expect(after.history).toEqual(active.history);
  });

  it("splitting work over more days keeps totals and earns nothing by itself", () => {
    const clock = new Clock();
    const make = (days: string[], sets: number) =>
      handPlan(
        Object.fromEntries(
          days.map((d) => [
            d,
            [["barbell-bench-press", sets]] as [string, number][],
          ]),
        ),
        { minutes: 120, buildingPasses: 8 },
      );
    let state = begin(make(["A", "B"], 4));
    state = trainPass(state, clock, thriving);
    state = freeze(revise(state, make(["A", "B", "C", "D"], 2)));
    expect(muscleSets(state.plan, "chest")).toBe(8);
    expect(additions(state)).toEqual([]);
  });
});

describe("the lifter controls the lighter pass", () => {
  const deloads = (state: State) => {
    const done = trainBlock(state, new Clock(T0 + 30 * DAY));
    return [...new Map(done.history.map((s) => [s.pass, s.deload])).values()];
  };
  const inPassTwo = () =>
    trainPass(begin(twoDay({ buildingPasses: 4 })), new Clock());

  it("runs as scheduled, earlier, later or not at all", () => {
    const state = inPassTwo();
    expect(deloads(state)).toEqual([false, false, false, false, true]);
    expect(deloads(scheduleDeload(state, "next"))).toEqual([
      false,
      false,
      true,
    ]);
    expect(deloads(scheduleDeload(state, "later"))).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(deloads(scheduleDeload(state, "skip"))).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it.each([20, 75, 130])(
    "ignores %d kg deload work when the next block opens",
    (odd) => {
      const clock = new Clock();
      let state = begin(twoDay({ buildingPasses: 3 }));
      state = trainBlock(state, clock, (s) => ({
        log: s.pass > 3 ? straight(odd, 15, 5) : straight(100, 8),
      }));
      state = freeze(nextBlock(state, clock.next()));
      const target = nextEntry(state, BENCH).target;
      expect(target.kg!).toBeGreaterThanOrEqual(90);
      expect(target.kg!).toBeLessThanOrEqual(102.5);
      expect(target.reps).toBeLessThanOrEqual(10);
    },
  );
});

it("a brand new plan keeps history and starts its own block", () => {
  const clock = new Clock();
  const old = trainPass(begin(twoDay()), clock, {
    slots: { [BENCH]: straight(100, 8) },
  });
  const next = freeze(fresh(twoDay({ rir: 3 }), clock.next(), old));
  expect(next.history).toEqual(old.history);
  expect(next).toMatchObject({
    pass: 1,
    active: null,
    blockComplete: false,
    doneDayIds: [],
  });
  expect(next.blockId).not.toBe(old.blockId);
  expect(nextEntry(next, BENCH).target.kg).toBeNull();
  const restored = importData(exportData(next));
  expect(nextEntry(restored, BENCH).target.kg).toBeNull();
  expect(() =>
    importData(
      JSON.stringify({
        ...JSON.parse(exportData(next)),
        state: { ...next, loadStart: next.history.length + 1 },
      }),
    ),
  ).toThrow();
  const newPass = trainPass(restored, clock, {
    slots: { [BENCH]: straight(50, 8) },
  });
  expect(nextEntry(newPass, BENCH).target.kg).toBe(50);
  const reused = freeze(fresh(twoDay({ rir: 3 }), clock.next(), old, true));
  expect(reused.history).toEqual(old.history);
  expect(nextEntry(reused, BENCH).target.kg!).toBeGreaterThanOrEqual(90);
});

it("starting weights reset without clearing a previous discomfort warning", () => {
  const clock = new Clock();
  const before = trainPass(begin(twoDay()), clock, {
    slots: { [BENCH]: straight(80, 8) },
    feedback: { workload: "easy", discomfort: true },
  });
  const next = fresh(twoDay(), clock.next(), before);
  expect(nextEntry(next, BENCH).target.reason).toMatch(/discomfort/i);
});
