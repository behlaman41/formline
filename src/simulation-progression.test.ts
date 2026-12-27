import { describe, expect, it } from "vitest";
import {
  BENCH,
  Clock,
  T0,
  DAY,
  begin,
  compliant,
  nextEntry,
  skipAll,
  straight,
  trainBlock,
  trainPass,
  twoDay,
  type Log,
  type Logged,
  type Script,
} from "./simulation/driver";

/** One script per pass, applied to bench. Everything else is compliant. */
function benchAfter(
  logs: Log[],
  extra: Partial<Script> = {},
  last: Partial<Script> = extra,
) {
  const clock = new Clock();
  let state = begin(twoDay({ buildingPasses: 12 }));
  logs.forEach((log, i) => {
    state = trainPass(state, clock, {
      slots: { [BENCH]: log },
      ...(i === logs.length - 1 ? last : extra),
    });
  });
  return nextEntry(state, BENCH).target;
}
const sets =
  (...logged: Logged[]): Log =>
  () =>
    logged;
const good = straight(100, 8);

describe("a repeatable performance opens a path to progress", () => {
  it("leaves the load blank until the lifter has chosen one", () => {
    const target = nextEntry(begin(twoDay()), BENCH).target;
    expect(target.kg).toBeNull();
    expect(target.reason.trim()).not.toBe("");
    expect(target.tryExtra).not.toBe(true);
  });

  it("does not progress from a single calibration exposure", () => {
    const target = benchAfter([good]);
    expect(target.kg).toBe(100);
    expect(target.reps).toBeLessThanOrEqual(8);
    expect(target.tryExtra).not.toBe(true);
  });

  it("offers a ninth rep at the same load and effort after two exact 8s", () => {
    const target = benchAfter([good, good]);
    expect(target.kg).toBe(100);
    expect(target.rir).toBe(2);
    expect(target.sets).toBe(3);
    expect(target.tryExtra || target.reps === 9).toBe(true);
    expect(target.reps).toBeGreaterThanOrEqual(8);
    expect(target.reps).toBeLessThanOrEqual(9);
    expect(target.reason.trim()).not.toBe("");
  });

  it("does not punish a lifter who declines the optional rep", () => {
    const target = benchAfter([good, good, good, good]);
    expect(target.kg).toBe(100);
    expect(target.reps).toBeGreaterThanOrEqual(8);
    expect(target.sets).toBe(3);
  });

  it("climbs 8, 9, 10 and only then adds the smallest plate jump", () => {
    const climb = [8, 8, 9, 9, 10, 10].map((r) => straight(100, r));
    for (let n = 1; n < climb.length; n++)
      expect(benchAfter(climb.slice(0, n)).kg, `after ${n} exposures`).toBe(
        100,
      );
    const target = benchAfter(climb);
    expect(target.kg).toBe(102.5);
    expect(target.reps).toBeGreaterThanOrEqual(6);
    expect(target.reps).toBeLessThan(10);
    expect(target.rir).toBe(2);
  });

  it("uses the lifter's own equipment increment", () => {
    const plan = twoDay({ buildingPasses: 12 });
    plan.days[0].slots[0].increment = 5;
    const clock = new Clock();
    let state = begin(plan);
    for (let i = 0; i < 2; i++)
      state = trainPass(state, clock, {
        slots: { [BENCH]: straight(100, 10) },
      });
    expect(nextEntry(state, BENCH).target.kg).toBe(105);
  });

  it("never raises load and reps together over a long compliant block", () => {
    const clock = new Clock();
    // Opens at the bottom of the range and takes every optional rep.
    const eager: Log = (entry) =>
      Array.from({ length: entry.target.sets }, (_, i) => ({
        kg: entry.target.kg ?? 100,
        reps: Math.min(
          10,
          entry.target.reps + (entry.target.tryExtra && i === 0 ? 1 : 0),
        ),
        rir: 2,
      }));
    const state = trainBlock(begin(twoDay({ buildingPasses: 16 })), clock, {
      log: eager,
    });
    const bench = state.history
      .filter((s) => !s.deload)
      .flatMap((s) => s.entries.filter((e) => e.slot.id === BENCH))
      .slice(1);
    for (let i = 1; i < bench.length; i++) {
      const [a, b] = [bench[i - 1].target, bench[i].target];
      expect(b.kg! - a.kg!).toBeGreaterThanOrEqual(0);
      expect(b.kg! - a.kg!).toBeLessThanOrEqual(2.5);
      if (b.kg! > a.kg!) expect(b.reps).toBeLessThan(10);
      expect(b.reps).toBeGreaterThanOrEqual(6);
      expect(b.reps).toBeLessThanOrEqual(10);
      expect(b.sets).toBe(3);
    }
    expect(bench.at(-1)!.target.kg!).toBeGreaterThan(100);
  });
});

describe("difficulty and incomplete evidence never earn progress", () => {
  const s = (
    kg: number,
    reps: number,
    rir: number | null,
    stop?: "failure" | "interrupted" | "discomfort",
  ) => ({ kg, reps, rir, ...(stop ? { stop } : {}) });
  const hold: Record<string, Log> = {
    "effort unknown": straight(100, 8, null),
    "interrupted early with 4 left": sets(
      s(100, 6, 4, "interrupted"),
      s(100, 6, 4, "interrupted"),
      s(100, 6, 4, "interrupted"),
    ),
    "later sets skipped": sets(s(100, 10, 2), "skip", "skip"),
    "later sets never logged": sets(s(100, 10, 2), null, null),
    "first set skipped, later sets heavier": sets(
      "skip",
      s(120, 10, 2),
      s(120, 10, 2),
    ),
    "whole exercise skipped": skipAll,
    "one side unfinished": sets(s(100, 10, 2), s(100, 10, 2), {
      ...s(100, 10, 2),
      partial: true,
    }),
  };
  for (const [name, log] of Object.entries(hold))
    it(`holds exactly at 100 kg: ${name}`, () => {
      const target = benchAfter([good, log, log]);
      expect(target.kg).toBe(100);
      expect(target.reps).toBeLessThanOrEqual(8);
      expect(target.sets).toBe(3);
      expect(target.tryExtra).not.toBe(true);
      expect(target.reason.trim()).not.toBe("");
    });

  const hard: Record<string, Log> = {
    "8 reps but nothing left": straight(100, 8, 0),
    "top of the range at failure": sets(
      s(100, 10, 0, "failure"),
      s(100, 10, 0, "failure"),
      s(100, 10, 0, "failure"),
    ),
    "later sets collapse 8, 4, 3": sets(
      s(100, 8, 2),
      s(100, 4, 2),
      s(100, 3, 2),
    ),
    "below the rep range": straight(100, 5, 0),
  };
  for (const [name, log] of Object.entries(hard))
    it(`does not increase and does not cut sets: ${name}`, () => {
      const target = benchAfter([good, log, log]);
      expect(target.kg!).toBeLessThanOrEqual(100);
      // Any easing is one modest step, never a jump back to the start.
      expect(target.kg!).toBeGreaterThanOrEqual(90);
      expect(target.sets).toBe(3);
      expect(target.tryExtra).not.toBe(true);
    });

  it("suppresses an otherwise earned increase after discomfort", () => {
    const top = straight(100, 10);
    expect(benchAfter([top, top]).kg).toBe(102.5);
    const target = benchAfter(
      [top, top],
      {},
      {
        feedback: (m) =>
          m === "chest" ? { workload: "right", discomfort: true } : undefined,
      },
    );
    expect(target.kg!).toBeLessThanOrEqual(100);
    expect(target.tryExtra).not.toBe(true);
  });

  it("one bad day does not cut the load", () => {
    expect(benchAfter([good, good, straight(100, 7, 0)]).kg).toBe(100);
  });

  it("a one-rep error in reported effort moves the load by at most one step", () => {
    for (const reps of [8, 10]) {
      const kgs = [1, 2, 3].map(
        (rir) =>
          benchAfter([straight(100, reps, rir), straight(100, reps, rir)]).kg!,
      );
      expect(Math.max(...kgs) - Math.min(...kgs)).toBeLessThanOrEqual(2.5);
    }
  });

  it("keeps one lift's failure from changing another lift", () => {
    const run = (bench: Log) => {
      const clock = new Clock();
      let state = begin(twoDay());
      for (let i = 0; i < 2; i++)
        state = trainPass(state, clock, {
          log: compliant(60),
          slots: { [BENCH]: bench },
        });
      return nextEntry(state, "A/barbell-row").target;
    };
    expect(run(straight(100, 5, 0))).toEqual(run(good));
  });
});

it("a ten-day pause keeps the workout and never raises the load", () => {
  const clock = new Clock();
  let state = begin(twoDay());
  state = trainPass(state, clock, { slots: { [BENCH]: good } });
  const queued = state.nextDayId;
  clock.now = T0 + 40 * DAY;
  state = trainPass(state, clock, { slots: { [BENCH]: good } });
  const second = state.history[2];
  expect(second.dayId).toBe(queued);
  const bench = second.entries.find((e) => e.slot.id === BENCH)!;
  expect(bench.target.kg!).toBeLessThanOrEqual(100);
  expect(bench.target.sets).toBe(3);
  expect(state.history).toHaveLength(4);
});
