import { describe, expect, it } from "vitest";
import type { LoggedSet, Session } from "../model";
import {
  allTrends,
  at,
  comparisonRuns,
  finishedText,
  sessionStats,
  trend,
} from "./data";
import { summarizeSets, trendLead } from "./ExerciseTrend";
import { exerciseComparison, sessionRowDetail } from "./History";
import { summaryTitle } from "./warm";

const set = (
  kg: number,
  reps: number,
  extra: Partial<LoggedSet> = {},
): LoggedSet => ({
  kg,
  reps,
  rir: 2,
  ...extra,
});

const makeSession = (
  id: string,
  sets: Session["entries"][number]["sets"],
  extra: Partial<Session> = {},
): Session => ({
  id,
  blockId: "b1",
  dayId: "d1",
  name: "Upper",
  pass: 3,
  deload: false,
  startedAt: Date.UTC(2026, 11, 6, 10, 0),
  finishedAt: Date.UTC(2026, 11, 6, 11, 0),
  index: 0,
  restUntil: null,
  feedback: {},
  recovery: {},
  entries: [
    {
      slot: { id: "s1", exerciseId: "barbell-bench-press", sets: sets.length },
      target: { kg: 60, reps: 6, rir: 2, sets: sets.length, reason: "" },
      sets,
    },
  ],
  ...extra,
});

describe("sessionRowDetail", () => {
  it("formats full, partial, deload, and unavailable-duration rows cleanly", () => {
    const full = makeSession("s1", [set(60, 6), set(60, 6), set(60, 6)]);
    expect(sessionRowDetail(full)).toBe("Week 3 · 3 sets · 60 min");

    const partial = makeSession("s2", [set(60, 6), "skip", "skip"], {
      finishedAt: Date.UTC(2026, 11, 6, 10, 38),
    });
    expect(sessionRowDetail(partial)).toBe("Week 3 · 1 of 3 sets · 38 min");

    const deload = makeSession("s3", [set(40, 6), set(40, 6)], {
      deload: true,
      finishedAt: Date.UTC(2026, 11, 6, 10, 25),
    });
    expect(sessionRowDetail(deload)).toBe("Deload · 2 sets · 25 min");

    const overnight = makeSession("s4", [set(60, 6)], {
      finishedAt: Date.UTC(2026, 11, 7, 10, 0),
    });
    expect(sessionRowDetail(overnight)).toBe("Week 3 · 1 set · Finished 7 Dec");
    expect(sessionRowDetail(deload, true)).toBe(
      "Deload (lighter week) · 2 sets · 25 min",
    );
  });
});

describe("the day a workout belongs to", () => {
  // Local time, as the days are the person's own.
  const night = makeSession("n", [set(60, 6)], {
    startedAt: new Date(2026, 11, 6, 23, 30).getTime(),
    finishedAt: new Date(2026, 11, 7, 0, 20).getTime(),
  });

  it("is the one it was started on, and the end is said when it differs", () => {
    expect(at(night)).toBe(night.startedAt);
    expect(finishedText(night)).toBe("Finished 7 Dec");
    expect(finishedText(night, true)).toBe("Finished Monday 7 December");
    expect(finishedText({ ...night, finishedAt: night.startedAt })).toBeNull();
    expect(finishedText({ ...night, finishedAt: null })).toBeNull();
    // How long it took still comes from the moment it was finished.
    expect(sessionStats(night).minutes).toBe(50);
  });

  it("says Skipped for one that ended without a set", () => {
    const skipped = { ...night, entries: [{ ...night.entries[0] }] };
    skipped.entries[0].sets = ["skip"];
    expect(sessionRowDetail(skipped)).toBe("Week 3 · Skipped 7 Dec · 50 min");
  });

  it("keeps the log and its trends in the order they were finished", () => {
    const next = makeSession("m", [set(62.5, 6)], {
      startedAt: new Date(2026, 11, 7, 9, 0).getTime(),
      finishedAt: new Date(2026, 11, 7, 10, 0).getTime(),
    });
    const history = [night, next];
    const days = history.map(at);
    expect([...days].sort((a, b) => a - b)).toEqual(days);
    const [{ points }] = allTrends(history);
    expect(points.map((p) => p.session.id)).toEqual(["n", "m"]);
  });
});

describe("exerciseComparison", () => {
  it("includes comparison window basis for unchanged, progressed, and same-day runs", () => {
    const a = makeSession("a", [set(60, 6)], {
      startedAt: Date.UTC(2026, 11, 6, 10, 0),
      finishedAt: Date.UTC(2026, 11, 6, 11, 0),
    });
    const b = makeSession("b", [set(60, 6)], {
      startedAt: Date.UTC(2026, 11, 13, 10, 0),
      finishedAt: Date.UTC(2026, 11, 13, 11, 0),
    });
    const c = makeSession("c", [set(62.5, 6)], {
      startedAt: Date.UTC(2026, 11, 20, 10, 0),
      finishedAt: Date.UTC(2026, 11, 20, 11, 0),
    });
    const sameDay = makeSession("d", [set(60, 6)], {
      startedAt: Date.UTC(2026, 11, 6, 14, 0),
      finishedAt: Date.UTC(2026, 11, 6, 15, 0),
    });

    expect(exerciseComparison(trend([a], "barbell-bench-press"))).toBeNull();
    expect(exerciseComparison(trend([a, b], "barbell-bench-press"))).toEqual({
      text: "Unchanged since 6 Dec",
      up: false,
    });
    expect(exerciseComparison(trend([a, b, c], "barbell-bench-press"))).toEqual(
      {
        text: "+2.5 kg since 6 Dec",
        up: true,
      },
    );
    expect(
      exerciseComparison(trend([a, sameDay], "barbell-bench-press")),
    ).toEqual({
      text: "Unchanged over 2 workouts",
      up: false,
    });
  });
});

describe("summaryTitle", () => {
  it("binds compound separators with non-breaking spaces so '+' never dangles", () => {
    expect(summaryTitle("Lower + arms")).toBe(
      "Lower\u00A0+\u00A0arms finished",
    );
    expect(summaryTitle("Push / pull")).toBe("Push\u00A0/\u00A0pull finished");
    expect(summaryTitle("Upper")).toBe("Upper finished");
    expect(summaryTitle("Upper", true)).toBe("Upper skipped");
  });
});

describe("summarizeSets", () => {
  it("groups identical, equivalent sets", () => {
    const result = summarizeSets(
      [set(60, 6), set(60, 6), set(60, 6), set(60, 6)],
      "barbell-bench-press",
    );
    expect(result).toEqual({
      grouped: true,
      text: "4 sets of 60 kg × 6",
    });
  });

  it("never merges partial, unequal, stopped, or changed-effort sets", () => {
    const partial = summarizeSets(
      [set(60, 6), set(60, 6, { partial: true })],
      "barbell-bench-press",
    );
    expect(partial.grouped).toBe(false);

    const unequal = summarizeSets(
      [
        set(20, 8, { sides: { left: 8, right: 8 } }),
        set(20, 8, { sides: { left: 8, right: 8 } }),
      ],
      "dumbbell-row",
    );
    expect(unequal.grouped).toBe(false);

    const stopped = summarizeSets(
      [set(60, 6), set(60, 6, { stop: "discomfort" })],
      "barbell-bench-press",
    );
    expect(stopped.grouped).toBe(false);

    const changedRir = summarizeSets(
      [set(60, 6, { rir: 2 }), set(60, 6, { rir: 0 })],
      "barbell-bench-press",
    );
    expect(changedRir.grouped).toBe(false);

    const differentReps = summarizeSets(
      [set(60, 6), set(60, 5)],
      "barbell-bench-press",
    );
    expect(differentReps.grouped).toBe(false);

    const single = summarizeSets([set(60, 6)], "barbell-bench-press");
    expect(single).toEqual({
      grouped: false,
      items: [{ text: "60 kg × 6", partial: false }],
    });
  });
});

describe("trendLead", () => {
  it("builds measure-specific comparison lead lines and omits change with no valid pair", () => {
    const first = makeSession(
      "a",
      [set(60, 6), set(60, 6), set(60, 6), set(60, 6)],
      {
        startedAt: Date.UTC(2026, 11, 6, 10, 0),
        finishedAt: Date.UTC(2026, 11, 6, 11, 0),
      },
    );
    const second = makeSession(
      "b",
      [set(60, 6), set(60, 6), set(60, 6), set(60, 6)],
      {
        startedAt: Date.UTC(2026, 11, 13, 10, 0),
        finishedAt: Date.UTC(2026, 11, 13, 11, 0),
      },
    );
    const points = trend([first, second], "barbell-bench-press");
    const runs = comparisonRuns(points, "barbell-bench-press");

    expect(trendLead(runs, "weight", "barbell-bench-press")).toEqual({
      text: "60 kg · unchanged since 6 Dec",
      up: false,
    });
    expect(trendLead(runs, "reps", "barbell-bench-press")).toEqual({
      text: "6 reps · unchanged since 6 Dec",
      up: false,
    });
    expect(trendLead(runs, "work", "barbell-bench-press")).toEqual({
      text: "1,440 kg total work · unchanged since 6 Dec",
      up: false,
    });

    // Single valid point in latest run (e.g. after a comparison reset) omits change.
    const singleRun = comparisonRuns(points.slice(0, 1), "barbell-bench-press");
    expect(trendLead(singleRun, "weight", "barbell-bench-press")).toBeNull();
  });

  it("reports positive and negative deltas accurately per measure", () => {
    const first = makeSession("a", [set(60, 6), set(60, 6)], {
      startedAt: Date.UTC(2026, 11, 6, 10, 0),
      finishedAt: Date.UTC(2026, 11, 6, 11, 0),
    });
    const second = makeSession("b", [set(62.5, 8), set(62.5, 8)], {
      startedAt: Date.UTC(2026, 11, 13, 10, 0),
      finishedAt: Date.UTC(2026, 11, 13, 11, 0),
    });
    const points = trend([first, second], "barbell-bench-press");
    const runs = comparisonRuns(points, "barbell-bench-press");

    expect(trendLead(runs, "weight", "barbell-bench-press")).toEqual({
      text: "62.5 kg · +2.5 kg since 6 Dec",
      up: true,
    });
    expect(trendLead(runs, "reps", "barbell-bench-press")).toEqual({
      text: "8 reps · +2 reps since 6 Dec",
      up: true,
    });
    expect(trendLead(runs, "work", "barbell-bench-press")).toEqual({
      text: "1,000 kg total work · +280 kg since 6 Dec",
      up: true,
    });
  });
});
