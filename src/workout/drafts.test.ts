import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Entry, LoggedSet, Session } from "../model";
import {
  carryDrafts,
  filledFor,
  keepUndo,
  keptUndo,
  loadDrafts,
  loadQuestion,
  saveDrafts,
  saveQuestion,
  type Typed,
} from "./drafts";

const BENCH = "barbell-bench-press";
const ROW = "barbell-row";
const done: LoggedSet = { kg: 80, reps: 8, rir: 2 };
const typed: Typed = { kg: "82.5", reps: "7", rir: 1, limit: null };

const entry = (id: string, exerciseId: string, sets: Entry["sets"]): Entry => ({
  slot: { id, exerciseId, sets: sets.length },
  target: { kg: 80, reps: 8, rir: 2, sets: sets.length, reason: "" },
  sets,
});
const session = (entries: Entry[], more: Partial<Session> = {}) =>
  ({ id: "s1", startedAt: 1, name: "A", entries, ...more }) as Session;
const open = () =>
  session([entry("a", BENCH, [null, null]), entry("b", ROW, [null])]);

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  carryDrafts(null, session([], { id: "none" }));
});

describe("what was typed for an open set", () => {
  it("comes back for the same set, and says nothing about the others", () => {
    saveDrafts(open(), { "a:1": typed }, {});
    expect(loadDrafts(open())).toEqual({ "a:1": typed });
  });

  it("goes once the set is logged, skipped or taken away", () => {
    for (const sets of [[null, done], [null, "skip"], [null]] as const) {
      saveDrafts(open(), { "a:1": typed }, {});
      const now = session([entry("a", BENCH, [...sets])]);
      expect(loadDrafts(now)).toEqual({});
      saveDrafts(now, {}, {});
      expect(kept.size).toBe(0);
    }
  });

  it("never shows in another workout, even with the same plan", () => {
    saveDrafts(open(), { "a:0": typed }, {});
    expect(loadDrafts({ ...open(), id: "s2" })).toEqual({});
    expect(loadDrafts({ ...open(), startedAt: 2 })).toEqual({});
  });

  it("stays with its exercise through a swap, and returns when that is undone", () => {
    const before = open();
    const after = session([
      entry("a", "push-up", [null, null]),
      open().entries[1],
    ]);
    saveDrafts(before, { "a:0": typed, "b:0": typed }, {});
    expect(loadDrafts(after)).toEqual({ "b:0": typed });
    carryDrafts(before, after);
    expect(loadDrafts(after)).toEqual({ "b:0": typed });
    // What is typed for the new one stays with that one.
    const other: Typed = { kg: "5", limit: null };
    const all = { "a:0": other, "b:0": typed };
    saveDrafts(after, all, { "b:0": typed });
    carryDrafts(after, before);
    expect(loadDrafts(before)).toEqual({ "a:0": typed, "b:0": typed });
    carryDrafts(before, after);
    expect(loadDrafts(after)).toEqual(all);
  });

  it("does not return to another workout, or to a set that is logged", () => {
    const after = session([
      entry("a", "push-up", [null, null]),
      open().entries[1],
    ]);
    const swap = () => {
      saveDrafts(open(), { "a:0": typed, "a:1": typed }, {});
      carryDrafts(open(), after);
    };
    swap();
    const logged = session([
      entry("a", BENCH, [done, null]),
      open().entries[1],
    ]);
    carryDrafts(after, logged);
    expect(loadDrafts(logged)).toEqual({ "a:1": typed });
    swap();
    carryDrafts(after, null);
    carryDrafts(null, { ...open(), startedAt: 2 });
    expect(kept.size).toBe(0);
  });

  it("goes with a finish or discard, and only an undo gives it back", () => {
    saveDrafts(open(), { "a:0": typed }, {});
    carryDrafts(open(), null);
    expect(kept.size).toBe(0);
    carryDrafts(null, open());
    expect(loadDrafts(open())).toEqual({ "a:0": typed });
    carryDrafts(open(), null);
    // The same day, started again.
    carryDrafts(null, { ...open(), startedAt: 2 });
    expect(kept.size).toBe(0);
    carryDrafts(null, open());
    expect(kept.size).toBe(0);
  });

  it("takes the open question away with the workout too", () => {
    const short = session([entry("a", BENCH, [{ ...done, reps: 3 }, null])]);
    saveQuestion(short, { entry: 0, set: 0 });
    expect(loadQuestion(short)).toEqual({ entry: 0, set: 0 });
    carryDrafts(short, null);
    expect(kept.size).toBe(0);
  });

  it("stores only what changed here, beside what another window typed", () => {
    saveDrafts(open(), { "a:0": typed }, {});
    // This window opened before that, and knows nothing of it.
    const mine = { "a:1": { ...typed, kg: "70" } };
    saveDrafts(open(), mine, {});
    saveDrafts(open(), mine, mine);
    expect(Object.keys(loadDrafts(open()))).toEqual(["a:0", "a:1"]);
    saveDrafts(open(), {}, mine);
    expect(loadDrafts(open())).toEqual({ "a:0": typed });
  });

  it("ignores what it cannot read", () => {
    for (const text of ["", "{", "null", "[]", '{"session":["s1",1]}']) {
      kept.set("formline-workout-draft", text);
      expect(loadDrafts(open())).toEqual({});
    }
    saveDrafts(open(), { "a:0": { kg: 5 } as unknown as Typed }, {});
    expect(loadDrafts(open())).toEqual({});
  });
});

describe("the undo of the last set", () => {
  const undo = { label: "Set 1 logged" };
  const after = session([entry("a", BENCH, [done, null])]);

  it("waits while the same workout is as it was left", () => {
    keepUndo(after, undo);
    expect(keptUndo(structuredClone(after))).toEqual(undo);
    // Which exercise is on screen changes nothing about the set.
    expect(keptUndo({ ...after, index: 1 })).toEqual(undo);
    keepUndo(after, null);
    expect(keptUndo(after)).toBeNull();
  });

  it("goes after any other edit, a swap, a finish or a discard", () => {
    keepUndo(after, undo);
    expect(keptUndo(session([entry("a", BENCH, [done, done])]))).toBeNull();
    expect(keptUndo({ ...after, startedAt: 2 })).toBeNull();
    const swapped = session([entry("a", "push-up", [done, null])]);
    carryDrafts(after, swapped);
    carryDrafts(swapped, after);
    expect(keptUndo(after)).toBeNull();
    keepUndo(after, undo);
    carryDrafts(after, null);
    carryDrafts(null, after);
    expect(keptUndo(after)).toBeNull();
  });
});

describe("what was typed against a suggestion that has changed", () => {
  const next = (first: LoggedSet) => entry("a", BENCH, [first, null]);

  it("stands, and what was not typed follows the suggestion", () => {
    const only: Typed = { reps: "7", limit: null };
    expect(filledFor(next({ ...done, kg: 85 }), 1, only)).toMatchObject({
      kg: "85",
      reps: "7",
    });
    expect(filledFor(next({ ...done, kg: 85 }), 1, typed).kg).toBe("82.5");
  });

  it("comes down to a limit that nobody had seen while typing", () => {
    const hurt = next({ kg: 60, reps: 3, rir: null, stop: "discomfort" });
    expect(filledFor(hurt, 1, typed)).toMatchObject({ kg: "60", reps: "3" });
    // What was already below it is left alone.
    expect(
      filledFor(hurt, 1, { kg: "40", reps: "2", limit: null }),
    ).toMatchObject({ kg: "40", reps: "2" });
    const sides: Typed = {
      side: "unequal",
      left: "6",
      right: "2",
      limit: null,
    };
    expect(filledFor(hurt, 1, sides)).toMatchObject({ left: "3", right: "2" });
  });

  it("may go past a limit that was on screen", () => {
    const hurt = next({ kg: 60, reps: 3, rir: null, stop: "discomfort" });
    const knowing: Typed = { kg: "65", limit: { kg: 60, reps: 3 } };
    expect(filledFor(hurt, 1, knowing)).toMatchObject({ kg: "65", reps: "3" });
    // Until a stricter one takes its place.
    const worse = next({ kg: 50, reps: 3, rir: null, stop: "discomfort" });
    expect(filledFor(worse, 1, knowing).kg).toBe("50");
  });
});
