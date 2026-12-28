import { describe, expect, it } from "vitest";
import {
  muscles,
  type Entry,
  type LoggedSet,
  type Session,
  type Slot,
  type State,
} from "../model";
import { prescribe } from "../progression";
import {
  draftFor,
  extraRep,
  formatGoal,
  formatLoad,
  isBodyweight,
  isOver,
  limitOf,
} from "./logic";

const DAY = 86_400_000;
const LIFTS = ["pull-up", "barbell-bench-press", "incline-dumbbell-press"];

function start(slot: Slot): State {
  const days = [{ id: "A", name: "Day A", slots: [slot] }];
  const plan = {
    name: "Test",
    profile: {
      goal: "balanced",
      cutting: false,
      experience: "intermediate",
      days: 1,
      minutes: 60,
      equipment: ["barbell", "dumbbell", "machine", "cable", "bodyweight"],
      excluded: [],
      priorities: Object.fromEntries(muscles.map((m) => [m, "grow"])),
      recent: {},
      rir: 2,
      buildingPasses: 4,
    },
    days,
    reasons: [],
    warnings: [],
  } as unknown as State["plan"];
  return {
    version: 1,
    plan,
    baseline: plan,
    blockId: "b1",
    pass: 1,
    buildingPasses: 4,
    skipDeload: false,
    blockComplete: false,
    nextDayId: "A",
    doneDayIds: [],
    active: null,
    history: [],
    resolved: [],
  };
}

/** Repeatable, so a failure can be looked into. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const entryFor = (slot: Slot, state: State): Entry => {
  const target = prescribe(slot, state);
  return { slot, target, sets: Array(target.sets).fill(null) };
};

/** Lifters who do as asked, do more, do less, skip, stop, and hurt. */
function live(slot: Slot, seed: number) {
  const next = random(seed);
  const pick = <T>(list: readonly T[]) =>
    list[Math.floor(next() * list.length)];
  let state = start(slot);
  const seen: Entry[] = [];
  for (let n = 0; n < 7; n++) {
    const entry = entryFor(slot, state);
    seen.push(entry);
    const from = entry.target.kg ?? 60;
    const kg = pick([from, from, from, from + 2.5, Math.max(0, from - 5)]);
    const mood = pick(["ok", "ok", "ok", "hurt", "muscle", "skip"] as const);
    const sets = entry.sets.map((): LoggedSet | "skip" => {
      if (mood === "skip" || (mood === "muscle" && next() < 0.4)) return "skip";
      const stop = mood === "hurt" ? { stop: "discomfort" as const } : {};
      return {
        kg,
        reps: Math.max(1, entry.target.reps + pick([0, 0, 1, -2])),
        rir: pick([2, 2, 3, 0, null]),
        ...stop,
      };
    });
    const muscle = isBodyweight(entry) ? "back" : "chest";
    const session = {
      id: `s${n}`,
      blockId: "b1",
      dayId: "A",
      name: "Day A",
      pass: state.pass,
      deload: state.pass > 4,
      startedAt: n * 2 * DAY,
      finishedAt: n * 2 * DAY + 1,
      index: 0,
      restUntil: null,
      entries: [{ ...entry, sets }],
      feedback: mood === "muscle" ? { [muscle]: { discomfort: true } } : {},
      recovery: {},
    } as Session;
    state = {
      ...state,
      history: [...state.history, session],
      pass: Math.min(5, state.pass + 1),
    };
  }
  return seen;
}

describe("one limit after discomfort", () => {
  const all = LIFTS.flatMap((exerciseId) =>
    Array.from({ length: 500 }, (_, seed) =>
      live({ id: exerciseId, exerciseId, sets: 3 }, seed + 1),
    ).flat(),
  );
  const cautioned = all.filter((e) => /discomfort/i.test(e.target.reason));

  it("covers every way progression has of saying it", () => {
    const starts = new Set(
      cautioned.map((e) =>
        e.target.reason
          .replace(/(bodyweight( \+ )?)?\d*(\.\d+)?( kg)?/g, "#")
          .slice(0, 60),
      ),
    );
    expect(cautioned.length).toBeGreaterThan(1000);
    expect(starts.size).toBeGreaterThanOrEqual(4);
  });

  // So "BW × 6, optional 7" above a caution about 60 kg cannot be prescribed.
  it("never comes with an optional rep, or with another load in its warning", () => {
    for (const entry of cautioned) {
      expect(entry.target.tryExtra, entry.target.reason).toBeUndefined();
      const named =
        /(?:Treat|so treat) (.+?) (?:and the rep count|as a ceiling)/.exec(
          entry.target.reason,
        )?.[1];
      if (!named) continue;
      const { kg } = entry.target;
      expect(named).toBe(
        !isBodyweight(entry)
          ? `${kg} kg`
          : kg === 0
            ? "bodyweight"
            : `bodyweight + ${kg} kg`,
      );
    }
  });

  it("is what the target, the first entry and the warning agree on", () => {
    for (const entry of cautioned) {
      const limit = limitOf(entry);
      // Work since then was comfortable, so this is a place to restart.
      if (/discomfort with this exercise earlier/.test(entry.target.reason))
        expect(limit).toBeNull();
      else {
        expect(limit, entry.target.reason).not.toBeNull();
        if (entry.target.kg !== null) expect(limit!.kg).toBe(entry.target.kg);
        expect(limit!.reps).toBe(entry.target.reps);
        expect(isOver(limit!, draftFor(entry, 0))).toBe(false);
      }
    }
    for (const entry of all)
      if (!/discomfort/i.test(entry.target.reason))
        expect(limitOf(entry), entry.target.reason).toBeNull();
  });

  it("keeps the last known load when none can be suggested", () => {
    const entry: Entry = {
      slot: { id: "a", exerciseId: "barbell-bench-press", sets: 1 },
      target: {
        kg: null,
        reps: 6,
        rir: 2,
        sets: 1,
        reason:
          "You reported discomfort and logged no load, so there is no weight to suggest. Do not go above 62.5 kg. Skip, swap or adjust this exercise. If you do train it, use only what feels comfortable, for as few reps as you like.",
      },
      sets: [null],
    };
    expect(limitOf(entry)).toEqual({ kg: 62.5, reps: 6 });
    expect(draftFor(entry, 0).kg).toBe("");
    expect(isOver(limitOf(entry)!, { ...draftFor(entry, 0), kg: "65" })).toBe(
      true,
    );
  });
});

describe("discomfort during the workout", () => {
  const set = (kg: number, reps: number, stop?: LoggedSet["stop"]) => ({
    kg,
    reps,
    rir: 2,
    ...(stop && { stop }),
  });
  const entry = (sets: Entry["sets"]): Entry => ({
    slot: { id: "a", exerciseId: "incline-dumbbell-press", sets: sets.length },
    target: {
      kg: 30,
      reps: 8,
      rir: 2,
      sets: sets.length,
      reason: "Try 9.",
      tryExtra: true,
    },
    sets,
  });

  it("limits the sets that are left to what hurt", () => {
    const now = entry([set(30, 8), set(27.5, 5, "discomfort"), null]);
    expect(limitOf(now)).toEqual({ kg: 27.5, reps: 5, set: 2 });
    expect(draftFor(now, 2)).toMatchObject({ kg: "27.5", reps: "5" });
  });

  it("changes nothing for any other reason to stop", () => {
    const now = entry([set(30, 5, "failure"), null]);
    expect(limitOf(now)).toBeNull();
    expect(draftFor(now, 1)).toMatchObject({ kg: "30", reps: "8" });
  });

  it("offers the optional rep for a first set to come, and no longer", () => {
    expect(extraRep(entry([null, null]))).toBe(9);
    expect(extraRep(entry([set(30, 8), null]))).toBeNull();
    expect(extraRep(entry([null, set(30, 5, "discomfort")]))).toBeNull();
  });
});

it("says whose weight a pair of dumbbells is", () => {
  const of = (exerciseId: string) =>
    ({ slot: { id: "a", exerciseId, sets: 1 } }) as Entry;
  expect(formatGoal(of("incline-dumbbell-press"), 30, 8)).toBe(
    "30 kg each × 8",
  );
  expect(formatGoal(of("barbell-bench-press"), 60, 8)).toBe("60 kg × 8");
  expect(formatGoal(of("pull-up"), 0, 6)).toBe("BW × 6");
  expect(formatGoal(of("barbell-bench-press"), null, 8)).toBe("8 reps");
  expect(formatLoad(of("pull-up"), 10)).toBe("BW+10 kg");
});
