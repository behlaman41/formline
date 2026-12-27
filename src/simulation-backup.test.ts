import { describe, expect, it } from "vitest";
import { exportData, importData } from "./storage";
import { nextBlock } from "./session";
import type { State } from "./model";
import {
  Clock,
  T0,
  begin,
  copy,
  open,
  perform,
  straight,
  thriving,
  trainBlock,
  trainPass,
  twoDay,
} from "./simulation/driver";

const history = () => {
  const clock = new Clock();
  return {
    clock,
    state: trainPass(begin(twoDay()), clock, {
      log: straight(60, 8),
      ...thriving,
    }),
  };
};

/** Rewrites every `key` in the exported file, wherever the format puts it. */
const tamper = (state: State, key: string, value: unknown) =>
  JSON.stringify(JSON.parse(exportData(state)), (k, v) =>
    k === key ? value : v,
  );

describe("backup", () => {
  it("restores the plan, history and queue at every stage", () => {
    const { state, clock } = history();
    const active = perform(open(state, clock.next()), {
      log: (e) => [
        { kg: 60, reps: 8, rir: null },
        "skip",
        ...Array(e.target.sets - 2).fill(null),
      ],
    });
    const complete = trainBlock(state, clock);
    for (const s of [
      begin(twoDay()),
      state,
      active,
      complete,
      nextBlock(complete, clock.next()),
    ])
      expect(importData(exportData(s))).toEqual(JSON.parse(JSON.stringify(s)));
  });

  it("training on from a restored backup matches never having left", () => {
    const { state } = history();
    const on = (s: State) => trainBlock(s, new Clock(T0 + 1e9), thriving);
    expect(on(importData(exportData(state)))).toEqual(on(state));
  });

  it("rejects damaged files without touching the source", () => {
    const { state } = history();
    const before = copy(state);
    const good = exportData(state);
    const bad: Record<string, string> = {
      empty: "",
      text: "not a backup",
      "wrong shape": "{}",
      null: "null",
      list: "[]",
      truncated: good.slice(0, good.length / 2),
      "future version": tamper(state, "version", 99),
      "unknown next day": tamper(state, "nextDayId", "missing"),
      "unknown exercise": tamper(state, "exerciseId", "made-up-lift"),
      "history is not a list": tamper(state, "history", "gone"),
    };
    for (const [name, json] of Object.entries(bad))
      expect(() => importData(json), name).toThrow();
    expect(state).toEqual(before);
  });
});
