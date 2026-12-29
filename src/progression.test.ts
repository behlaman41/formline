import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  muscles,
  type Day,
  type Entry,
  type Feedback,
  type LoggedSet,
  type Muscle,
  type Priority,
  type Session,
  type Slot,
  type State,
} from "./model";

const mocks = vi.hoisted(() => ({ dayMinutes: vi.fn() }));
vi.mock("./planner", () => mocks);
import { CHOSEN_REASON } from "./planning/dose";
import { canApply, prescribe, volumeHolds, volumeOffers } from "./progression";

beforeEach(() => {
  mocks.dayMinutes.mockImplementation((day: Day) =>
    day.slots.reduce((n, s) => n + s.sets * 3, 0),
  );
});

const DAY = 86_400_000;
const bench: Slot = { id: "a1", exerciseId: "barbell-bench-press", sets: 3 };
type Work = Entry["sets"];

const set = (reps: number, rir: number | null = 2, kg = 100): LoggedSet => ({
  kg,
  reps,
  rir,
});
const straight = (reps: number, rir: number | null = 2, kg = 100, n = 3) =>
  Array.from({ length: n }, () => set(reps, rir, kg));

function makeState(days: Day[], extra: Partial<State> = {}): State {
  const plan: State["plan"] = {
    name: "Test",
    profile: {
      goal: "balanced",
      cutting: false,
      experience: "intermediate",
      days: days.length,
      minutes: 60,
      equipment: ["barbell", "dumbbell", "machine", "cable", "bodyweight"],
      excluded: [],
      priorities: Object.fromEntries(muscles.map((m) => [m, "grow"])) as Record<
        Muscle,
        Priority
      >,
      recent: {},
      rir: 2,
      buildingPasses: 8,
    },
    days,
    reasons: [],
    warnings: [],
  };
  return {
    version: 1,
    plan,
    baseline: structuredClone(plan),
    blockId: "b1",
    pass: 1,
    buildingPasses: 8,
    skipDeload: false,
    blockComplete: false,
    nextDayId: days[0]!.id,
    doneDayIds: [],
    active: null,
    history: [],
    resolved: [],
    ...extra,
  };
}

const oneDay = (slot: Slot = bench) =>
  makeState([{ id: "A", name: "Day A", slots: [slot] }]);

/** Train one day at its real prescription and append it to history. */
function train(
  state: State,
  dayId: string,
  work: Record<string, Work> | ((entry: Entry) => Work),
  feedback: Session["feedback"] = {},
  extra: Partial<Session> = {},
): State {
  const day = state.plan.days.find((d) => d.id === dayId)!;
  const at = state.history.length * 2 * DAY;
  const entries = day.slots.map((slot) => {
    const entry: Entry = {
      slot: structuredClone(slot),
      target: prescribe(slot, state),
      sets: [],
    };
    entry.sets = typeof work === "function" ? work(entry) : work[slot.id]!;
    return entry;
  });
  const session: Session = {
    id: `s${state.history.length}`,
    blockId: state.blockId,
    dayId,
    name: day.name,
    pass: state.pass,
    deload: !state.skipDeload && state.pass > state.buildingPasses,
    startedAt: at,
    finishedAt: at + 1,
    index: 0,
    restUntil: null,
    entries,
    feedback,
    recovery: {},
    ...extra,
  };
  const done = [...state.doneDayIds, dayId];
  const complete = done.length === state.plan.days.length;
  return {
    ...state,
    history: [...state.history, session],
    pass: state.pass + (complete ? 1 : 0),
    doneDayIds: complete ? [] : done,
  };
}

const logs = (work: Work[], state = oneDay()) =>
  work.reduce((s, sets) => train(s, "A", { a1: sets }), state);
const next = (state: State, slot = state.plan.days[0]!.slots[0]!) =>
  prescribe(slot, state);

describe("rep and weight progression", () => {
  it("R-15 starts blank and calibrates before progressing", () => {
    expect(next(oneDay())).toMatchObject({
      kg: null,
      reps: 6,
      rir: 2,
      sets: 3,
    });
    const target = next(logs([straight(8)]));
    expect(target).toMatchObject({ kg: 100, reps: 8 });
    expect(target.tryExtra).toBeUndefined();
  });

  it("R-01 offers one optional rep after two exact sessions, then promotes it", () => {
    const twice = logs([straight(8), straight(8)]);
    expect(next(twice)).toMatchObject({ kg: 100, reps: 8, tryExtra: true });
    expect(next(twice).reason).toContain("Try 9");
    const nine = logs([[set(9), set(8), set(8)]], twice);
    expect(next(nine)).toMatchObject({ kg: 100, reps: 9 });
    expect(next(nine).tryExtra).toBeUndefined();
  });

  it("never treats a missed optional rep as a miss, and explains a stall", () => {
    let state = logs([straight(8), straight(8)]);
    for (let i = 0; i < 3; i++) {
      state = logs([straight(8)], state);
      expect(next(state)).toMatchObject({ kg: 100, reps: 8, tryExtra: true });
    }
    expect(next(state).reason).toContain("Review rest, setup or rep range");
  });

  it("does not promote a ninth rep that cost extra effort", () => {
    const state = logs([straight(8), straight(8), [set(9, 1), set(8), set(8)]]);
    expect(next(state)).toMatchObject({ kg: 100, reps: 8 });
  });

  it("adds one step at the top and restarts low", () => {
    expect(next(logs([straight(10), straight(10)]))).toMatchObject({
      kg: 102.5,
      reps: 6,
    });
  });

  it("steps back once after two sessions below range at the new weight", () => {
    let state = logs([straight(10), straight(10), straight(5, 2, 102.5)]);
    expect(next(state)).toMatchObject({ kg: 102.5, reps: 6 });
    state = logs([straight(5, 2, 102.5)], state);
    expect(next(state)).toMatchObject({ kg: 100, reps: 10 });
  });

  it("builds extra reps before a big equipment jump", () => {
    const slot: Slot = {
      id: "a1",
      exerciseId: "incline-dumbbell-press",
      sets: 3,
    };
    const twelve = logs(
      [straight(12, 2, 12), straight(12, 2, 12)],
      oneDay(slot),
    );
    expect(next(twelve)).toMatchObject({ kg: 12, reps: 12, tryExtra: true });
    const fifteen = logs(
      [straight(15, 2, 12), straight(15, 2, 12)],
      oneDay(slot),
    );
    expect(next(fifteen)).toMatchObject({ kg: 14, reps: 8 });
    expect(next(fifteen).reason).toContain("return to 12 kg");
  });

  it("handles bodyweight, and added load once a step is set", () => {
    const pull: Slot = { id: "a1", exerciseId: "pull-up", sets: 3 };
    const twice = [straight(12, 2, 0), straight(12, 2, 0)];
    expect(next(oneDay(pull)).kg).toBe(0);
    expect(next(logs(twice, oneDay(pull)))).toMatchObject({
      kg: 0,
      reps: 12,
      tryExtra: true,
    });
    const loaded = next(logs(twice, oneDay({ ...pull, increment: 2.5 })));
    expect(loaded).toMatchObject({ kg: 2.5, reps: 6 });
    expect(loaded.reason).toContain("bodyweight + 2.5 kg");
  });

  it("keeps a manual weight as the new baseline", () => {
    const target = next(logs([straight(8), straight(8), straight(9, 2, 95)]));
    expect(target).toMatchObject({ kg: 95, reps: 9 });
    expect(target.reason).toContain("You chose 95 kg");
  });

  it("asks about a likely typo", () => {
    const target = next(logs([straight(8), straight(8, 2, 1000)]));
    expect(target).toMatchObject({ kg: 100, reps: 8 });
    expect(target.reason).toContain("Check that entry");
  });
});

describe("holds", () => {
  const ready = () => logs([straight(8), straight(8)]);

  it("R-04 separates shortfall, early stop and unknown effort", () => {
    const after = (first: LoggedSet) =>
      next(logs([[first, set(6), set(6)]], ready()));
    const all = [after(set(6, 0)), after(set(6, 4)), after(set(6, null))];
    for (const t of all) {
      expect(t).toMatchObject({ kg: 100, reps: 8 });
      expect(t.tryExtra).toBeUndefined();
    }
    expect(new Set(all.map((t) => t.reason)).size).toBe(3);
  });

  it("R-05 holds after later sets collapse", () => {
    const eights = [set(8), set(4), set(3)];
    expect(next(logs([straight(8), eights]))).toMatchObject({
      kg: 100,
      reps: 8,
    });
    const target = next(logs([eights, eights]));
    expect(target.tryExtra).toBeUndefined();
    expect(target.reason).toContain("again");
  });

  it("compares later sets with the lifter's own pattern", () => {
    const steady = [set(10), set(10), set(10)];
    const drop = [set(10), set(8), set(6)];
    expect(next(logs([steady, drop])).kg).toBe(100);
    expect(next(logs([drop, drop])).kg).toBe(102.5);
  });

  it("never promotes a later set into a missing first set", () => {
    const state = logs([["skip", set(10, 2, 120), set(10, 2, 120)]], ready());
    expect(next(state)).toMatchObject({ kg: 100, reps: 8 });
    expect(next(state).tryExtra).toBeUndefined();
  });

  it("treats a fully skipped exercise as neutral", () => {
    const state = ready();
    expect(next(logs([["skip", "skip", "skip"]], state))).toEqual(next(state));
  });

  it("holds after discomfort, even if the next session is skipped", () => {
    const sore = train(
      ready(),
      "A",
      { a1: straight(10) },
      { chest: { discomfort: true } },
    );
    for (const s of [sore, logs([["skip", "skip", "skip"]], sore)]) {
      expect(next(s)).toMatchObject({ kg: 100, reps: 8 });
      expect(next(s).tryExtra).toBeUndefined();
      expect(next(s).reason).toContain("discomfort");
    }
  });

  it("offers a manual review after repeated unknown effort", () => {
    const state = logs([straight(8), straight(8, null), straight(8, null)]);
    expect(next(state).reason).toContain("Review the weight or reps yourself");
  });

  it("does not stack a harder target on a changed set count", () => {
    const state = ready();
    const target = prescribe({ ...bench, sets: 4 }, state);
    expect(target).toMatchObject({ kg: 100, reps: 8, sets: 4 });
    expect(target.tryExtra).toBeUndefined();
  });

  it("starts a swapped exercise fresh and remembers the original", () => {
    const state = logs([straight(10), straight(10)]);
    expect(
      prescribe({ ...bench, exerciseId: "pec-deck" }, state).kg,
    ).toBeNull();
    expect(prescribe(bench, state).kg).toBe(102.5);
  });

  it("carries weight to another slot without progressing it", () => {
    const state = logs([straight(10), straight(10)]);
    const target = prescribe({ ...bench, id: "new" }, state);
    expect(target).toMatchObject({ kg: 100, reps: 10 });
    expect(target.tryExtra).toBeUndefined();
  });

  it("R-16 a one-rep effort error moves weight by at most one step", () => {
    const kg = [1, 2, 3].map(
      (rir) => next(logs([straight(10, rir), straight(10, rir)])).kg!,
    );
    expect(Math.max(...kg) - Math.min(...kg)).toBeLessThanOrEqual(2.5);
  });
});

describe("lighter weeks", () => {
  it("reduces sets and effort from an early weight", () => {
    const built = logs([straight(10), straight(10), straight(6, 2, 102.5)]);
    const light = { ...built, pass: 9 };
    const target = next(light);
    expect(target).toMatchObject({ kg: 100, reps: 8, rir: 4, sets: 2 });
    expect(prescribe({ ...bench, sets: 1 }, light).sets).toBe(1);
    expect(next({ ...light, skipDeload: true }).sets).toBe(3);
  });

  it("R-14 ignores lighter sessions in the next block", () => {
    const built = { ...logs([straight(8), straight(8)]), pass: 9 };
    const after = train(built, "A", { a1: straight(6, 4, 60, 2) });
    const nextBlock = { ...after, blockId: "b2", pass: 1 };
    expect(next(nextBlock)).toMatchObject({ kg: 100, reps: 8, tryExtra: true });
  });
});

describe("lighter weeks stay under recent and uncomfortable loads", () => {
  const built = () => logs([straight(8), straight(8)]);
  const pain: Session["feedback"] = { chest: { discomfort: true } };
  const lighter = (state: State) => next({ ...state, pass: 9 });
  const hurt = (reps: number, kg: number): LoggedSet => ({
    ...set(reps, 2, kg),
    stop: "discomfort",
  });

  it("caps at the discomfort load, reported by muscle or by set", () => {
    const byMuscle = train(built(), "A", { a1: straight(8, 2, 60) }, pain);
    const bySet = logs([[set(8, 2, 60), set(8, 2, 60), hurt(8, 60)]], built());
    for (const state of [byMuscle, bySet]) {
      const target = lighter(state);
      expect(target).toMatchObject({ kg: 60, reps: 6, rir: 4, sets: 2 });
      expect(target.reason).toMatch(/discomfort.*60 kg as a ceiling/);
      expect(target.reason).toContain("Skipping or swapping is fine");
      expect(target.tryExtra).toBeUndefined();
    }
  });

  it("uses the lightest set that hurt, and what was logged in a partial session", () => {
    const eased = logs([[set(8), hurt(5, 80), hurt(4, 70)]], built());
    expect(lighter(eased)).toMatchObject({ kg: 70, reps: 4 });
    const partial = logs([["skip", hurt(3, 60), "skip"]], built());
    expect(lighter(partial)).toMatchObject({ kg: 60, reps: 3, sets: 1 });
    expect(next(partial)).toMatchObject({ kg: 60, reps: 3 });
  });

  it("leaves the weight blank when no comfortable load is known", () => {
    const skipped = train(built(), "A", { a1: ["skip", "skip", "skip"] }, pain);
    expect(lighter(skipped)).toMatchObject({ kg: null, reps: 1, sets: 2 });
    const only = lighter(
      train(oneDay(), "A", { a1: straight(8, 2, 60) }, pain),
    );
    expect(only.kg).toBeNull();
    expect(only.reason).toContain("Do not go above 60 kg");
  });

  it("keeps the ceiling through a skip and across days, until clean work", () => {
    const sore = train(built(), "A", { a1: straight(8, 2, 60) }, pain);
    expect(lighter(logs([["skip", "skip", "skip"]], sore)).kg).toBe(60);
    const elsewhere = structuredClone(sore);
    elsewhere.history.at(-1)!.entries[0]!.slot.id = "other";
    expect(lighter(elsewhere).kg).toBe(60);
    expect(next(elsewhere).kg).toBe(60);
    const clean = lighter(logs([straight(8), straight(8)], sore));
    expect(clean.kg).toBe(100);
    expect(clean.reason).not.toContain("discomfort");
  });

  it("respects discomfort reported during the lighter week", () => {
    const week = train(
      { ...built(), pass: 9 },
      "A",
      { a1: straight(6, 4, 50, 2) },
      pain,
    );
    expect(lighter(week).kg).toBe(50);
    expect(next({ ...week, blockId: "b2", pass: 1 }).kg).toBe(50);
  });

  it("caps at a recent low load without discomfort", () => {
    const recent: Work[] = [
      straight(8, 2, 60),
      straight(8, null, 60),
      [set(8, 2, 60), "skip", "skip"],
      straight(8, 2, 40),
    ];
    for (const work of recent) {
      const target = lighter(logs([work], built()));
      expect(target.kg).toBe((work[0] as LoggedSet).kg);
      expect(target.reason).not.toContain("discomfort");
    }
    expect(lighter(logs([straight(8, 2, 110)], built())).kg).toBe(100);
  });
});

describe("returning after discomfort", () => {
  const benchB: Slot = { ...bench, id: "b1" };
  const both = (buildingPasses: number) =>
    makeState(
      [
        { id: "A", name: "Day A", slots: [bench] },
        { id: "B", name: "Day B", slots: [benchB] },
      ],
      { buildingPasses },
    );
  const at = (kg: number, reps = 6, n = 3) => straight(reps, 2, kg, n);
  const hurt = (kg: number): LoggedSet => ({
    ...set(6, 2, kg),
    stop: "discomfort",
  });
  const skipped: Work = ["skip", "skip", "skip"];
  const go = (state: State, dayId: string, work: Work) =>
    train(state, dayId, { a1: work, b1: work });
  const obey = (state: State, dayId: string) =>
    train(state, dayId, ({ target }) =>
      straight(target.reps, target.rir, target.kg!, target.sets),
    );
  const newBlock = (state: State): State => ({
    ...state,
    blockId: "b2",
    pass: 1,
    doneDayIds: [],
  });
  const twice = (buildingPasses: number) => {
    let state = both(buildingPasses);
    for (const day of ["A", "B", "A", "B"]) state = go(state, day, at(100, 8));
    return state;
  };

  it.each([
    ["a later set", [set(6), hurt(60), "skip"]],
    ["a set after a skipped first", ["skip", hurt(60), "skip"]],
    ["the first set", [hurt(60), "skip", "skip"]],
  ] as [string, Work][])(
    "keeps the lower load through a deload and new block: %s",
    (_, work) => {
      const start = { ...oneDay(), buildingPasses: 3 };
      let state = logs([at(100, 8), at(100, 8), work], start);
      expect(next(state).kg).toBe(60);
      state = obey(state, "A");
      state = newBlock(state);
      expect(next(state)).toMatchObject({ kg: 60, reps: 6 });
      expect(next(state).reason).toContain("discomfort");
      state = obey(state, "A");
      expect(next(state).kg).toBe(60);
    },
  );

  it("does not let one comfortable day restore another day's old load", () => {
    const skipB = go(
      go(twice(3), "A", [hurt(60), "skip", "skip"]),
      "B",
      skipped,
    );
    const hurtB = go(go(twice(3), "A", at(100, 8)), "B", [
      set(6),
      hurt(60),
      "skip",
    ]);
    for (let state of [skipB, hurtB]) {
      expect(prescribe(bench, state).kg).toBe(60);
      state = obey(state, "A");
      expect(prescribe(benchB, state)).toMatchObject({ kg: 60, sets: 2 });
      state = newBlock(obey(state, "B"));
      expect(prescribe(bench, state).kg).toBe(60);
      state = obey(state, "A");
      expect(prescribe(benchB, state).kg).toBe(60);
    }
  });

  it("holds the other day back in a normal block too", () => {
    let state = go(go(twice(6), "A", at(100, 8)), "B", [
      set(6),
      hurt(60),
      "skip",
    ]);
    expect(prescribe(bench, state).kg).toBe(60);
    state = obey(state, "A");
    const target = prescribe(benchB, state);
    expect(target).toMatchObject({ kg: 60, reps: 6 });
    expect(target.tryExtra).toBeUndefined();
  });

  it("builds back one step at a time past the old limit", () => {
    let state = logs([at(100, 8), at(100, 8), [hurt(60), "skip", "skip"]], {
      ...oneDay(),
      buildingPasses: 99,
    });
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      const { kg } = next(state);
      seen.push(kg!);
      state = train(state, "A", ({ target }) => [
        set(target.reps + (target.tryExtra ? 1 : 0), 2, target.kg!),
        ...straight(target.reps, 2, target.kg!, 2),
      ]);
    }
    expect(seen[0]).toBe(60);
    for (let i = 1; i < seen.length; i++)
      expect([0, 2.5]).toContain(seen[i]! - seen[i - 1]!);
    expect(seen.at(-1)!).toBeGreaterThan(65);
  });

  it("follows a heavier load the lifter completes comfortably", () => {
    const state = go(
      go(twice(6), "A", [hurt(60), "skip", "skip"]),
      "B",
      skipped,
    );
    const heavier = go(state, "A", at(80));
    expect(prescribe(bench, heavier).kg).toBe(80);
    expect(prescribe(benchB, heavier).kg).toBe(80);
    const full = go(heavier, "B", at(100));
    expect(prescribe(benchB, full).kg).toBe(100);
    expect(prescribe(bench, full).kg).toBe(80);
  });

  it("does not count a heavier attempt that was cut short or hit failure", () => {
    const state = go(
      go(twice(6), "A", [hurt(60), "skip", "skip"]),
      "B",
      skipped,
    );
    for (const work of [[set(6), "skip", "skip"] as Work, straight(6, 0)]) {
      const after = go(state, "A", work);
      expect(prescribe(bench, after).kg).toBe(60);
      expect(prescribe(benchB, after).kg).toBe(60);
    }
  });

  it("follows an even lighter comfortable load", () => {
    const state = go(
      go(twice(6), "A", [hurt(60), "skip", "skip"]),
      "B",
      skipped,
    );
    expect(prescribe(benchB, go(state, "A", at(40))).kg).toBe(40);
  });

  it("starts blank when discomfort stopped every set, then follows new work", () => {
    const stopped = train(
      logs([at(100, 8), at(100, 8)]),
      "A",
      { a1: skipped },
      { chest: { discomfort: true } },
    );
    expect(next(stopped).kg).toBeNull();
    expect(next(stopped).reason).toContain("Skip, swap or adjust");
    expect(next(logs([at(50)], stopped)).kg).toBe(50);

    const known = train(
      logs([at(100, 8), [hurt(60), "skip", "skip"]]),
      "A",
      { a1: skipped },
      { chest: { discomfort: true } },
    );
    expect(next(known).kg).toBeNull();
    expect(next(known).reason).toContain("Do not go above 60 kg");
  });
});

describe("effort wording", () => {
  it("explains repeated clear surplus without jumping ahead", () => {
    const target = next(logs([straight(6, 5, 90), straight(6, 5, 90)]));
    expect(target).toMatchObject({ kg: 90, reps: 6, tryExtra: true });
    expect(target.reason).not.toContain("intended effort");
    expect(target.reason).toContain(
      "at least 5 in reserve against a target of 2",
    );
    expect(target.reason).toContain("choose a heavier one yourself");
    const top = next(logs([straight(10, 5, 90), straight(10, 5, 90)]));
    expect(top).toMatchObject({ kg: 92.5, reps: 6 });
    expect(top.reason).toContain("choose a heavier one yourself");
  });

  it("does not suggest recalibration from one easy or slightly easy session", () => {
    for (const work of [
      [straight(6, 2, 90), straight(6, 5, 90)],
      [straight(6, 3, 90), straight(6, 3, 90)],
    ]) {
      const { reason } = next(logs(work));
      expect(reason).toContain("intended effort or easier twice");
      expect(reason).not.toContain("choose a heavier one");
    }
  });

  it("does not call harder work the intended effort", () => {
    const { reason } = next(logs([straight(8), [set(9, 1), set(8), set(8)]]));
    expect(reason).toContain("Allowing for the effort you logged");
  });

  it("honours a manual recalibration as the new baseline", () => {
    const state = logs([
      straight(6, 5, 90),
      straight(6, 5, 90),
      straight(7, 2, 105),
    ]);
    expect(next(state)).toMatchObject({ kg: 105, reps: 7 });
  });
});

const easy: Feedback = { workload: "easy", recovery: "early" };
const sore: Feedback = { workload: "hard", recovery: "sore" };
const two = (sets = 3): Day[] => [
  { id: "A", name: "Day A", slots: [{ ...bench, sets }] },
  {
    id: "B",
    name: "Day B",
    slots: [{ id: "b1", exerciseId: "machine-chest-press", sets }],
  },
];
/** Repeats the first performance exactly: 12 is in range for one, 8 for the other. */
const comply = (entry: Entry): Work =>
  Array.from({ length: entry.target.sets }, () =>
    set(entry.slot.exerciseId === "machine-chest-press" ? 12 : 8),
  );
const passes = (
  n: number,
  state = makeState(two()),
  feedback: Session["feedback"] = { chest: easy },
  work = comply,
) => {
  for (let i = 0; i < n; i++)
    for (const day of state.plan.days)
      state = train(state, day.id, work, feedback);
  return state;
};
const withFinal = (state: State, feedback: Session["feedback"]): State => ({
  ...state,
  history: state.history.map((s, i) =>
    i === state.history.length - 1 ? { ...s, feedback } : s,
  ),
});
const profile = (state: State, change: Partial<State["plan"]["profile"]>) => ({
  ...state,
  plan: { ...state.plan, profile: { ...state.plan.profile, ...change } },
});

describe("volume offers", () => {
  it("R-07 makes one stable offer per muscle per pass, after calibration", () => {
    expect(volumeOffers(passes(1))).toEqual([]);
    const state = passes(2);
    const before = structuredClone(state);
    const offers = volumeOffers(state);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      id: "b1:2:chest",
      slotId: "a1",
      delta: 1,
    });
    expect(canApply(state, offers[0]!)).toBe(true);
    expect(volumeOffers(state)).toEqual(offers);
    expect(state).toEqual(before);
  });

  it("R-06 holds on incomplete work or missing or mixed feedback", () => {
    const state = passes(2);
    for (const f of [
      {},
      { recovery: "early" as const },
      { ...easy, workload: "right" as const },
      { ...easy, recovery: "ready" as const },
      { ...easy, discomfort: true },
    ])
      expect(volumeOffers(withFinal(state, { chest: f }))).toEqual([]);
    const partial = passes(1, passes(1), { chest: easy }, (e) => [
      ...comply(e).slice(1),
      "skip",
    ]);
    expect(volumeOffers(partial)).toEqual([]);
  });

  it("R-10 offers growth on a cut only when opted in", () => {
    const state = passes(2);
    const cut = (allowCutAdditions?: boolean) =>
      volumeOffers(profile(state, { cutting: true, allowCutAdditions }));
    expect(cut()).toEqual([]);
    expect(cut(false)).toEqual([]);
    expect(cut(true)).toMatchObject([{ delta: 1, muscle: "chest" }]);
  });

  it("never offers growth for maintenance or no direct work", () => {
    const state = passes(2);
    const opted = { cutting: true, allowCutAdditions: true };
    for (const extra of [{}, opted]) {
      expect(
        volumeOffers(profile(state, { ...extra, goal: "maintain" })),
      ).toEqual([]);
      for (const chest of ["maintain", "off"] as const) {
        const priorities = { ...state.plan.profile.priorities, chest };
        expect(volumeOffers(profile(state, { ...extra, priorities }))).toEqual(
          [],
        );
      }
    }
  });

  it("offers a supported reduction while cutting or maintaining", () => {
    const strained = passes(1, passes(1), { chest: sore });
    const mild: Feedback = { workload: "right", recovery: "sore" };
    const unsupported = passes(1, passes(1), { chest: mild });
    const { priorities } = strained.plan.profile;
    for (const change of [
      { cutting: true },
      { cutting: true, allowCutAdditions: true },
      { goal: "maintain" as const },
      { priorities: { ...priorities, chest: "maintain" as const } },
    ]) {
      const state = profile(strained, change);
      const before = structuredClone(state);
      const offers = volumeOffers(state);
      expect(offers).toMatchObject([{ delta: -1, muscle: "chest" }]);
      expect(canApply(state, offers[0]!)).toBe(true);
      expect(state).toEqual(before);
      expect(volumeOffers(profile(unsupported, change))).toEqual([]);
      const once = withFinal(passes(2), { chest: sore });
      expect(volumeOffers(profile(once, change))).toEqual([]);
    }
    const off = { ...priorities, chest: "off" as const };
    expect(volumeOffers(profile(strained, { priorities: off }))).toEqual([]);
  });

  it("supports a reduction with soreness and falling performance", () => {
    const weaker = (e: Entry): Work =>
      comply(e).map((x) => ({ ...(x as LoggedSet), reps: 6 }));
    const mild: Feedback = { workload: "right", recovery: "sore" };
    const state = passes(1, passes(1), { chest: mild }, weaker);
    const [offer] = volumeOffers(profile(state, { cutting: true }));
    expect(offer).toMatchObject({ delta: -1 });
    expect(offer!.reason).toContain("performance dropped");
  });

  it("does not repeat a resolved offer, or ask again on the next pass", () => {
    const state = passes(2);
    const [offer] = volumeOffers(state);
    const declined = { ...state, resolved: [offer!.id] };
    expect(canApply(declined, offer!)).toBe(false);
    expect(volumeOffers(declined)).toEqual([]);
    expect(volumeOffers(passes(1, declined))).toEqual([]);
    expect(volumeOffers(passes(2, declined))).toHaveLength(1);
  });

  it("does not stack a second set on a pass done at the old volume", () => {
    const state = passes(3);
    const plan = structuredClone(state.plan);
    plan.days[0]!.slots[0]!.sets++;
    expect(volumeOffers({ ...state, plan })).toEqual([]);
  });

  it("waits for late recovery, then uses that pass exactly once", () => {
    // Chest is trained once per pass, so each answer arrives a pass later.
    const start = makeState([two()[0]!]);
    const pending = { chest: { workload: "easy" as const } };
    let state = withFinal(passes(2, start), pending);
    expect(volumeOffers(state)).toEqual([]);
    state = {
      ...state,
      history: state.history.map((s) => ({ ...s, feedback: { chest: easy } })),
    };
    state = passes(1, state, pending);
    const offers = volumeOffers(state);
    expect(offers.map((o) => o.id)).toEqual(["b1:2:chest"]);
    expect(volumeOffers({ ...state, resolved: [offers[0]!.id] })).toEqual([]);
    const bad = withFinal(state, { chest: { workload: "hard" } });
    expect(volumeOffers(bad)).toEqual([]);
  });

  it("R-08 respects the time limit and per-exercise set limit", () => {
    const state = passes(2);
    expect(volumeOffers(profile(state, { minutes: 11 }))).toEqual([]);
    expect(volumeOffers(profile(state, { minutes: 12 }))).toHaveLength(1);
    expect(volumeOffers(passes(2, makeState(two(6))))).toEqual([]);
  });

  describe("in a week that someone built", () => {
    /** Trained twice, found easy and recovered from early. */
    const trained = (days: [string, number][][], chosen: boolean) => {
      const start = profile(
        makeState(
          days.map((lifts, i) => ({
            id: `d${i}`,
            name: `Day ${i + 1}`,
            slots: lifts.map(([exerciseId, sets], j) => ({
              id: `d${i}s${j}`,
              exerciseId,
              sets,
            })),
          })),
        ),
        { minutes: 120, volume: "standard" },
      );
      if (chosen) start.plan.reasons = [CHOSEN_REASON];
      return passes(2, start, { biceps: easy, chest: easy }, (e) =>
        straight(e.target.reps, 2, 100, e.target.sets),
      );
    };
    const of = (state: State, muscle: Muscle) => ({
      offer: volumeOffers(state).find((x) => x.muscle === muscle),
      hold: volumeHolds(state).find((x) => x.muscle === muscle)?.reason,
    });

    it("adds no curls to a day that is full with other curls", () => {
      const day = (hammers: number): [string, number][][] => [
        [
          ["cable-curl", 5],
          ["hammer-curl", hammers],
        ],
      ];
      // Standard volume puts up to 10 sets for a muscle in one day.
      expect(of(trained(day(5), true), "biceps").offer).toBeUndefined();
      expect(of(trained(day(4), true), "biceps").offer).toBeDefined();
      expect(of(trained(day(5), false), "biceps").offer).toBeDefined();
    });

    it("does not let dips fill a day for the chest", () => {
      const day: [string, number][][] = [
        [
          ["barbell-bench-press", 5],
          ["dip", 5],
        ],
      ];
      expect(of(trained(day, true), "chest").offer).toBeDefined();
    });

    it("stops at the top of the range, by the sets that Plan shows", () => {
      const week: [string, number][][] = [0, 1, 2].map(() => [
        ["cable-curl", 5],
        ["hammer-curl", 5],
      ]);
      const own = of(trained(week, true), "biceps");
      expect(own.offer).toBeUndefined();
      expect(own.hold).toContain("You already have 30 direct sets a week");
      expect(of(trained(week, false), "biceps").offer).toBeDefined();
    });
  });

  it("R-09 gives scarce time to the emphasized muscle", () => {
    const state = makeState([
      {
        id: "A",
        name: "Day A",
        slots: [{ id: "c1", exerciseId: "cable-curl", sets: 3 }, bench],
      },
    ]);
    const work = (e: Entry): Work =>
      straight(e.slot.id === "c1" ? 12 : 8, 2, 100, e.target.sets);
    const trained = passes(2, state, { chest: easy, biceps: easy }, work);
    const priorities = {
      ...trained.plan.profile.priorities,
      biceps: "emphasize" as const,
    };
    const tight = profile(trained, { priorities, minutes: 21 });
    expect(volumeOffers(tight).map((o) => o.muscle)).toEqual(["biceps"]);
    const roomy = profile(trained, { priorities, minutes: 24 });
    expect(volumeOffers(roomy).map((o) => o.muscle)).toEqual([
      "biceps",
      "chest",
    ]);
  });

  it("R-12 restarts the comparison after a schedule or exercise change", () => {
    const state = passes(2);
    const extra = structuredClone(state.plan);
    extra.days.push({ id: "C", name: "Day C", slots: [] });
    expect(volumeOffers({ ...state, plan: extra })).toEqual([]);
    const swapped = structuredClone(state.plan);
    swapped.days[1]!.slots[0]!.exerciseId = "pec-deck";
    expect(volumeOffers({ ...state, plan: swapped })).toEqual([]);
  });

  it("offers nothing without normal work left in the block", () => {
    const state = passes(2);
    expect(volumeOffers({ ...state, blockComplete: true })).toEqual([]);
    expect(volumeOffers({ ...state, buildingPasses: 2 })).toEqual([]);
    const last = { ...state, buildingPasses: 3 };
    expect(volumeOffers({ ...last, doneDayIds: ["A"] })[0]!.slotId).toBe("b1");
    expect(volumeOffers({ ...last, doneDayIds: ["A", "B"] })).toEqual([]);
  });

  it("does not read early recovery into a long gap", () => {
    const state = passes(2);
    const history = state.history.map((s, i) =>
      i === 3 ? { ...s, startedAt: s.startedAt + 15 * DAY } : s,
    );
    expect(volumeOffers({ ...state, history })).toEqual([]);
  });

  it("offers one fewer set only for repeated soreness with support", () => {
    const calibrated = passes(1);
    const [offer] = volumeOffers(passes(1, calibrated, { chest: sore }));
    expect(offer).toMatchObject({ delta: -1, muscle: "chest" });
    const once = withFinal(passes(1, calibrated), { chest: sore });
    expect(volumeOffers(once)).toEqual([]);
    const onlySore = {
      chest: { workload: "right", recovery: "sore" } as Feedback,
    };
    expect(volumeOffers(passes(1, calibrated, onlySore))).toEqual([]);
  });

  it("rejects tampered or misplaced offers", () => {
    const state = passes(2);
    const offer = volumeOffers(state)[0]!;
    expect(canApply(state, { ...offer, delta: -1 })).toBe(false);
    expect(canApply(state, { ...offer, slotId: "nope" })).toBe(false);
    expect(canApply(state, { ...offer, id: "b1:1:chest" })).toBe(false);
    expect(canApply(profile(state, { minutes: 5 }), offer)).toBe(false);
  });

  it("rejects a real slot that is not the one offered", () => {
    const state = passes(2);
    const offer = volumeOffers(state)[0]!;
    expect(offer.slotId).toBe("a1");
    expect(canApply(state, { ...offer, slotId: "b1" })).toBe(false);
    // Once Day A is done in the last pass, the old slot is stale.
    const later = { ...state, buildingPasses: 3, doneDayIds: ["A"] };
    expect(canApply(later, offer)).toBe(false);
    expect(canApply(later, volumeOffers(later)[0]!)).toBe(true);
  });

  /** Chest can grow on Day A or B. Biceps shares Day A and goes first. */
  const shared = (biceps: Feedback) => {
    const start = makeState([
      {
        id: "A",
        name: "Day A",
        slots: [{ id: "c1", exerciseId: "cable-curl", sets: 3 }, bench],
      },
      { id: "B", name: "Day B", slots: [{ ...two(4)[1]!.slots[0]! }] },
    ]);
    const work = (e: Entry): Work =>
      straight(
        e.slot.exerciseId === "barbell-bench-press" ? 8 : 12,
        2,
        100,
        e.target.sets,
      );
    const trained = passes(2, start, { chest: easy, biceps }, work);
    const priorities = {
      ...trained.plan.profile.priorities,
      biceps: "emphasize" as const,
    };
    return (minutes: number) => profile(trained, { priorities, minutes });
  };
  const resolve = (
    state: State,
    offer: { id: string; slotId: string; delta: number },
    accept: boolean,
  ): State => {
    const plan = structuredClone(state.plan);
    if (accept)
      for (const day of plan.days)
        for (const slot of day.slots)
          if (slot.id === offer.slotId) slot.sets += offer.delta;
    return { ...state, plan, resolved: [...state.resolved, offer.id] };
  };

  it("keeps other pending offers valid after an accept or decline", () => {
    const state = shared(easy)(21);
    const [biceps, chest] = volumeOffers(state);
    // Biceps takes the last room on Day A, so chest moves to Day B.
    expect(biceps).toMatchObject({ muscle: "biceps", slotId: "c1" });
    expect(chest).toMatchObject({ muscle: "chest", slotId: "b1" });
    for (const accept of [true, false]) {
      const after = resolve(state, biceps!, accept);
      expect(canApply(after, biceps!)).toBe(false);
      expect(canApply(after, chest!)).toBe(true);
    }
  });

  it("keeps a pending addition in place when a reduction frees time", () => {
    const state = shared(sore)(18);
    const [biceps, chest] = volumeOffers(state);
    expect(biceps).toMatchObject({ muscle: "biceps", delta: -1 });
    expect(chest).toMatchObject({ muscle: "chest", slotId: "b1", delta: 1 });
    expect(canApply(resolve(state, biceps!, true), chest!)).toBe(true);
    const both = resolve(state, chest!, true);
    expect(canApply(both, biceps!)).toBe(true);
  });
});

describe("evidence edge cases", () => {
  const ready = () => logs([straight(8), straight(8)]);
  const benchB: Slot = { ...bench, id: "b1" };
  const pair = () =>
    makeState([
      { id: "A", name: "Day A", slots: [bench] },
      { id: "B", name: "Day B", slots: [benchB] },
    ]);

  it("does not call lighter weighted-bodyweight back-off sets a collapse", () => {
    const pull: Slot = {
      id: "a1",
      exerciseId: "pull-up",
      sets: 3,
      increment: 2.5,
    };
    const backOff = [set(8, 2, 10), set(8, 2, 0), set(8, 2, 0)];
    const target = next(logs([backOff, backOff], oneDay(pull)));
    expect(target).toMatchObject({ kg: 10, reps: 8, tryExtra: true });
    // A heavier later set cannot hide a real drop either.
    const drop = [set(8, 2, 2.5), set(3, 2, 10), set(3, 2, 10)];
    expect(next(logs([drop, drop], oneDay(pull))).tryExtra).toBeUndefined();
  });

  it("ignores an added set that was never done, but not a planned one", () => {
    const extra: Work = [...straight(8), "skip"];
    expect(next(logs([extra, extra]))).toMatchObject({
      kg: 100,
      reps: 8,
      tryExtra: true,
    });
    const swapped: Work = [set(8), "skip", set(8), set(8)];
    expect(next(logs([swapped], ready())).tryExtra).toBeUndefined();
  });

  it("does not raise the weight after a heavier attempt below range", () => {
    for (const work of [
      straight(5, 0, 110),
      straight(4, 2, 110),
      straight(5, null, 110),
    ]) {
      const target = next(logs([work], ready()));
      expect(target).toMatchObject({ kg: 100, reps: 8 });
      expect(target.reason).toContain("You tried 110 kg");
    }
  });

  it("does not pair a heavier uncertain weight with the old reps", () => {
    const target = next(logs([straight(9, null, 110)], ready()));
    expect(target).toMatchObject({ kg: 110, reps: 7 });
  });

  it("carries a known load to another day or deload without RIR", () => {
    const state = train(pair(), "A", { a1: straight(9, null) });
    const other = prescribe(benchB, state);
    expect(other).toMatchObject({ kg: 100, reps: 7 });
    expect(other.reason).not.toContain("First time here");
    const light = next({ ...logs([straight(9, null)]), pass: 9 });
    expect(light).toMatchObject({ kg: 100, reps: 5, rir: 4 });
  });

  it("reads a target-effort stop as effort, unless a reserve was typed", () => {
    const stopped = (rir: number | null): Work => [
      { ...set(6, rir), stop: "effort" },
      set(6),
      set(6),
    ];
    const once = logs([stopped(null)], ready());
    expect(next(once)).toMatchObject({ kg: 100, reps: 8 });
    expect(next(once).reason).not.toContain("Effort was unknown");
    expect(next(logs([stopped(null)], once))).toMatchObject({ reps: 6 });
    expect(next(logs([stopped(4)], ready())).reason).toContain("early stop");
  });

  it("does not ask for a reserve that was already logged", () => {
    const unsure: Work = [set(8), set(7), { ...set(6), stop: "unknown" }];
    const once = logs([unsure], ready());
    for (const state of [once, logs([unsure], once)]) {
      expect(next(state)).toMatchObject({ kg: 100, reps: 8 });
      expect(next(state).reason).not.toMatch(/estimate reps in reserve/i);
      expect(next(state).reason).toContain("what stopped");
    }
  });

  it("eases held reps when more reserve is requested", () => {
    const start = profile(oneDay(), { rir: 1 });
    const state = logs([straight(9, 1), straight(9, null)], start);
    expect(next(profile(state, { rir: 3 }))).toMatchObject({
      kg: 100,
      reps: 7,
      rir: 3,
    });
  });

  it("does not call a failed set comfortable after discomfort", () => {
    const skipped: Work = ["skip", "skip", "skip"];
    let state = train(
      pair(),
      "A",
      { a1: skipped },
      { chest: { discomfort: true } },
    );
    state = train(state, "B", { b1: skipped });
    state = train(state, "A", { a1: straight(6, 0) });
    expect(prescribe(benchB, state).reason).not.toContain("comfortably since");
  });
});

describe("volume timing edge cases", () => {
  const pain: Session["feedback"] = { chest: { ...easy, discomfort: true } };

  it("withdraws growth when discomfort is reported before it is accepted", () => {
    const state = passes(2);
    const [offer] = volumeOffers(state);
    const hurt = train(state, "A", comply, { chest: { discomfort: true } });
    expect(volumeOffers(hurt)).toEqual([]);
    expect(canApply(hurt, offer!)).toBe(false);
    expect(volumeOffers(train(state, "A", comply))).toHaveLength(1);
  });

  it("withdraws a waiting addition after newer hard work or poor recovery", () => {
    const state = passes(2);
    const [offer] = volumeOffers(state);
    for (const feedback of [
      { workload: "hard" },
      { recovery: "sore" },
    ] as const) {
      const later = train(state, "A", comply, { chest: feedback });
      expect(volumeOffers(later)).toEqual([]);
      expect(canApply(later, offer!)).toBe(false);
    }
  });

  it("uses the first pass after discomfort as a baseline, not for growth", () => {
    const back = passes(1, passes(1, passes(1), pain));
    expect(volumeOffers(back)).toEqual([]);
    expect(volumeOffers(passes(1, back))).toMatchObject([{ delta: 1 }]);
  });

  it("does not read a long layoff as early recovery across a skip", () => {
    const three = makeState([
      ...two(),
      { id: "C", name: "Day C", slots: [{ ...bench, id: "c1" }] },
    ]);
    const done = passes(2, three);
    const last = done.history.at(-1)!.startedAt;
    const resume = (days: number) => {
      const skipped = train(
        done,
        "A",
        () => ["skip", "skip", "skip"],
        {},
        { startedAt: last + 2 * DAY },
      );
      return train(skipped, "B", comply, {}, { startedAt: last + days * DAY });
    };
    expect(volumeOffers(resume(4))).toHaveLength(1);
    expect(volumeOffers(resume(11))).toEqual([]);
  });

  it("tries an accepted reduction twice before offering another", () => {
    // Trained once per pass, so each recovery answer arrives a pass later.
    const waiting = { chest: { workload: "hard" as const } };
    const answer = (state: State) => withFinal(state, { chest: sore });
    let state = passes(1, makeState([two()[0]!]));
    state = passes(2, state, { chest: sore });
    const [first] = volumeOffers(state);
    expect(first).toMatchObject({ delta: -1 });
    state = answer(passes(1, state, waiting));
    const plan = structuredClone(state.plan);
    plan.days[0]!.slots[0]!.sets--;
    state = { ...state, plan, resolved: [first!.id] };
    state = answer(passes(1, state, waiting));
    expect(volumeOffers(state)).toEqual([]);
    state = answer(passes(1, state, waiting));
    expect(volumeOffers(state)).toMatchObject([{ delta: -1 }]);
  });

  it("handles very large loads without looping in maxShownAt", () => {
    let state = makeState([two()[0]!]);
    for (let i = 0; i < 4; i++) {
      state = train(state, "A", (entry) => [
        { kg: entry.slot.id === bench.id ? 1e13 : 40, reps: 8, rir: 2 },
        { kg: entry.slot.id === bench.id ? 1e13 : 40, reps: 8, rir: 2 },
        { kg: entry.slot.id === bench.id ? 1e13 : 40, reps: 8, rir: 2 },
      ]);
    }
    expect(prescribe(bench, state).kg).toBe(1e13);
  });

  it("treats a negative loadStart like Array.prototype.slice", () => {
    let state = makeState([two()[0]!]);
    state = train(state, "A", () => [
      { kg: 60, reps: 8, rir: 2 },
      { kg: 60, reps: 8, rir: 2 },
      { kg: 60, reps: 8, rir: 2 },
    ]);
    state = train(state, "A", () => [
      { kg: 70, reps: 8, rir: 2 },
      { kg: 70, reps: 8, rir: 2 },
      { kg: 70, reps: 8, rir: 2 },
    ]);
    const sliced = { ...state, loadStart: -1 };
    expect(prescribe(bench, sliced).kg).toBe(70);
  });
});
