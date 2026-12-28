import { describe, expect, it } from "vitest";
import type { Entry, LoggedSet, Session, State } from "../model";
import {
  answerFeedback,
  asksFeedback,
  closeSession,
  draftFor,
  fellShort,
  formatClock,
  formatSet,
  formatSides,
  incrementOf,
  nextOpenEntry,
  parseKg,
  parseReps,
  previousWork,
  recoverySource,
  replacing,
  step,
  toLogged,
} from "./logic";

const set = (kg: number, reps: number, more: Partial<LoggedSet> = {}) => ({
  kg,
  reps,
  rir: 2,
  ...more,
});
const entry = (
  exerciseId: string,
  sets: Entry["sets"],
  target: Partial<Entry["target"]> = {},
  id = exerciseId,
): Entry => ({
  slot: { id, exerciseId, sets: sets.length },
  target: { kg: 80, reps: 8, rir: 2, sets: sets.length, reason: "", ...target },
  sets,
});
const session = (
  id: string,
  entries: Entry[],
  more: Partial<Session> = {},
): Session => ({
  id,
  blockId: "b",
  dayId: "d",
  name: "Upper A",
  pass: 1,
  deload: false,
  startedAt: 0,
  finishedAt: null,
  index: 0,
  restUntil: null,
  entries,
  feedback: {},
  recovery: {},
  ...more,
});
const withHistory = (...history: Session[]) => ({ history }) as State;
const BENCH = "barbell-bench-press";

describe("drafts", () => {
  it("leaves a new load blank and never assumes RIR", () => {
    const draft = draftFor(entry(BENCH, [null], { kg: null }), 0);
    expect(draft).toEqual({
      kg: "",
      reps: "8",
      rir: undefined,
      side: "both",
      left: "8",
      right: "8",
    });
    expect(toLogged(entry(BENCH, [null]), draft, null)).toBeNull();
  });

  it("starts an optional extra rep at the baseline", () => {
    const item = entry(BENCH, [null], { tryExtra: true });
    expect(draftFor(item, 0).reps).toBe("8");
    expect(fellShort(item, set(80, 8))).toBe(false);
  });

  it("carries today's last load over the target", () => {
    const item = entry(BENCH, [set(82.5, 8), "skip", null]);
    expect(draftFor(item, 2).kg).toBe("82.5");
  });

  it("treats bodyweight as zero added load with a usable step", () => {
    const item = entry("pull-up", [null], { kg: null });
    expect(draftFor(item, 0).kg).toBe("0");
    expect(incrementOf(item)).toBe(2.5);
    expect(formatSet(item, set(0, 8))).toBe("BW × 8");
    expect(formatSet(item, set(10, 8))).toBe("BW+10 kg × 8");
  });
});

describe("logging", () => {
  it("parses typed numbers strictly", () => {
    expect(parseKg("82,5")).toBe(82.5);
    expect(parseKg("82.")).toBe(82);
    expect([parseKg(""), parseKg("."), parseKg("1000")]).toEqual([
      null,
      null,
      null,
    ]);
    expect([parseReps("0"), parseReps("8"), parseReps("8.5")]).toEqual([
      null,
      8,
      null,
    ]);
    expect(step(null, 2.5, 0, 999)).toBe("2.5");
    expect(step(1, -2.5, 0, 999)).toBe("0");
  });

  it("keeps a stop reason only while the set is still short", () => {
    const before = set(80, 6, { stop: "interrupted" });
    const item = entry(BENCH, [before]);
    const draft = draftFor(item, 0);
    expect(toLogged(item, draft, before)?.stop).toBe("interrupted");
    expect(toLogged(item, { ...draft, reps: "8" }, before)).not.toHaveProperty(
      "stop",
    );
  });

  it("stores one finished side as partial", () => {
    const item = entry("dumbbell-row", [null]);
    const logged = toLogged(item, { ...draftFor(item, 0), side: "one" }, null);
    expect(logged).toEqual({ kg: 80, reps: 8, rir: null, partial: true });
    expect(fellShort(item, logged!)).toBe(true);
  });
});

describe("unequal sides", () => {
  const item = entry("dumbbell-row", [null]);
  const draft = (left: string, right: string) => ({
    ...draftFor(item, 0),
    side: "unequal" as const,
    left,
    right,
  });

  it("stores both counts as a completed pair scored by the weaker side", () => {
    const logged = toLogged(item, draft("9", "8"), null)!;
    expect(logged).toEqual({
      kg: 80,
      reps: 8,
      rir: null,
      sides: { left: 9, right: 8 },
    });
    expect(fellShort(item, logged)).toBe(false);
    expect(fellShort(item, toLogged(item, draft("9", "7"), null)!)).toBe(true);
    expect(formatSides(logged)).toBe("L 9, R 8");
  });

  it("stores matching counts as an ordinary set", () => {
    expect(toLogged(item, draft("8", "8"), null)).not.toHaveProperty("sides");
  });

  it("needs a positive count on each side", () => {
    expect(toLogged(item, draft("8", ""), null)).toBeNull();
    expect(toLogged(item, draft("0", "8"), null)).toBeNull();
  });

  it("restores both counts for editing and clears them for other options", () => {
    const before = set(80, 7, { sides: { left: 7, right: 9 } });
    const again = draftFor(entry("dumbbell-row", [before]), 0);
    expect(again).toMatchObject({ side: "unequal", left: "7", right: "9" });
    expect(toLogged(item, again, before)).toEqual(before);
    for (const side of ["both", "one"] as const)
      expect(toLogged(item, { ...again, side }, before)).not.toHaveProperty(
        "sides",
      );
  });
});

describe("session", () => {
  it("finds open work forward, then wraps", () => {
    const s = session("s", [
      entry(BENCH, [null]),
      entry("pull-up", ["skip"]),
      entry("cable-fly", [set(1, 1)]),
    ]);
    expect(nextOpenEntry(s, 1)).toBe(0);
    expect(nextOpenEntry(closeSession(s), 1)).toBeNull();
  });

  it("asks for feedback after the last exercise of a muscle, once", () => {
    const open = session("s", [
      entry(BENCH, [set(80, 8)]),
      entry("cable-fly", [null]),
    ]);
    expect(asksFeedback(open, 0)).toBe(false);
    const done = session("s", [
      entry(BENCH, [set(80, 8)]),
      entry("cable-fly", [set(20, 12)]),
    ]);
    expect(asksFeedback(done, 1)).toBe(true);
    const answered = answerFeedback(done, "chest", { pump: "good" });
    expect(asksFeedback(answered, 0)).toBe(false);
    expect(asksFeedback(answered, 1)).toBe(true);
    expect(
      answerFeedback(answered, "chest", { pump: undefined }).feedback,
    ).toEqual({});
  });

  it("does not ask about a muscle that was only skipped", () => {
    expect(asksFeedback(session("s", [entry(BENCH, ["skip"])]), 0)).toBe(false);
  });
});

describe("history", () => {
  const old = session("old", [entry(BENCH, [set(77.5, 8)])]);
  const light = session("light", [entry(BENCH, [set(50, 8)])], {
    deload: true,
  });
  const skipped = session("skipped", [entry(BENCH, ["skip"])]);

  it("compares with the last normal session that has logged work", () => {
    const state = withHistory(old, light, skipped);
    const found = previousWork(state, entry(BENCH, [null], {}, "new-slot"));
    expect(found?.session.id).toBe("old");
    expect(previousWork(state, entry("pull-up", [null]))).toBeNull();
  });

  it("asks recovery for the latest exposure only while unanswered", () => {
    expect(recoverySource(withHistory(old, light, skipped), "chest")?.id).toBe(
      "light",
    );
    const answered = { ...light, feedback: { chest: { recovery: "ready" } } };
    expect(
      recoverySource(withHistory(old, answered as Session), "chest"),
    ).toBeNull();
  });
});

it("formats a countdown by rounding up", () => {
  expect([formatClock(119_001), formatClock(5000), formatClock(-1)]).toEqual([
    "2:00",
    "0:05",
    "0:00",
  ]);
});

describe("the first thing typed into a number", () => {
  const type = (before: string, after: string, data: string | null) =>
    replacing(before, after, { data, inputType: "insertText" });

  it("takes its place, wherever the browser left the caret", () => {
    expect(type("60", "8", "8")).toBe("8");
    expect(type("60", "860", "8")).toBe("8");
    expect(type("60", "680", "8")).toBe("8");
    expect(type("60", "608", "8")).toBe("8");
    expect(type("60", "660", "6")).toBe("6");
    expect(type("60", "600", "0")).toBe("0");
    expect(type("102.25", "102.259", "9")).toBe("9");
  });

  it("works for what is pasted, filled in or composed", () => {
    expect(type("60", "82.5", "82.5")).toBe("82.5");
    expect(type("60", "82.5", null)).toBe("82.5");
    expect(type("60", "682.50", null)).toBe("82.5");
    expect(type("", "8", "8")).toBe("8");
  });

  it("is cleared whole by the first press of delete", () => {
    expect(
      replacing("60", "6", { data: null, inputType: "deleteContentBackward" }),
    ).toBe("");
  });
});
