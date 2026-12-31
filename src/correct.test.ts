import { describe, expect, it } from "vitest";
import { comesBack, correctSet, removeSession, returnsAfter } from "./correct";
import { prescribe } from "./progression";
import { finish, fresh, start } from "./session";
import { handPlan } from "./simulation/driver";
import { exportData, importData } from "./storage";
import type { State } from "./model";

const DAY = 86_400_000;
function trained(workouts: number, loadStart?: number): State {
  let state = fresh(
    handPlan(
      { A: [["back-squat", 2]], B: [["barbell-row", 2]], C: [["push-up", 1]] },
      { buildingPasses: 3 },
    ),
    DAY,
  );
  for (let i = 0; i < workouts; i++) {
    state = start(state, (i + 2) * DAY);
    for (const entry of state.active!.entries)
      entry.sets = entry.sets.map(() => ({ kg: 60, reps: 8, rir: 2 }));
    state = finish(state, (i + 2) * DAY + 3_600_000);
  }
  return loadStart === undefined ? state : { ...state, loadStart };
}
/** What the app would refuse to store, it refuses to export. */
const valid = (state: State) =>
  expect(importData(exportData(state))).toEqual(state);

describe("a workout that is in History", () => {
  it("has one set corrected, and the next target follows", () => {
    const state = trained(3);
    const [session] = state.history;
    const { slot } = session.entries[0];
    const set = { kg: 40, reps: 8, rir: 2 };
    let next = correctSet(state, session.id, slot.id, 0, set);
    next = correctSet(next, session.id, slot.id, 1, set);
    valid(next);
    expect(next.history[0].entries[0].sets).toEqual([set, set]);
    expect(next.history.slice(1)).toEqual(state.history.slice(1));
    expect(prescribe(slot, state).kg).toBe(60);
    expect(prescribe(slot, next).kg).toBe(40);
  });

  it("can have a set marked as skipped, or filled in", () => {
    const state = trained(1);
    const [session] = state.history;
    const { slot } = session.entries[0];
    const skipped = correctSet(state, session.id, slot.id, 1, "skip");
    valid(skipped);
    const back = correctSet(skipped, session.id, slot.id, 1, {
      kg: 60,
      reps: 8,
      rir: 2,
    });
    expect(back).toEqual(state);
  });

  it("changes nothing when the set is gone", () => {
    const state = trained(1);
    expect(correctSet(state, "no", "no", 0, "skip")).toBe(state);
    const { id, entries } = state.history[0];
    expect(correctSet(state, id, entries[0].slot.id, 9, "skip")).toBe(state);
  });

  it("is to do again when it was of this week", () => {
    const state = trained(5);
    const last = state.history.at(-1)!;
    expect(comesBack(state, last)).toBe(true);
    const next = removeSession(state, last.id);
    valid(next);
    expect(next.history).toHaveLength(4);
    expect(next.nextDayId).toBe(state.nextDayId);
    expect(next.doneDayIds).not.toContain(last.dayId);
    // It has its turn after the one that is next.
    const after = finish(start(next, 20 * DAY), 20 * DAY + 1);
    expect(after.nextDayId).toBe(last.dayId);
    expect(after.pass).toBe(state.pass);
  });

  it("says which day it follows in the queue", () => {
    const name = (state: State, i: number) =>
      returnsAfter(state, state.history[i])?.name ?? null;
    // A is done and B is next, so C still comes before A.
    const one = trained(1);
    expect(name(one, 0)).toBe("Day C");
    // A and B are done. Each one comes right after C.
    const two = trained(2);
    expect(name(two, 0)).toBe("Day C");
    expect(name(two, 1)).toBe("Day C");
    // The queue does what was said.
    let next = removeSession(one, one.history[0].id);
    for (const day of ["Day B", "Day C", "Day A"]) {
      next = start(next, 20 * DAY);
      expect(next.active!.name).toBe(day);
      next = finish(next, 20 * DAY + 1);
    }
    // One of an earlier week does not come back.
    expect(name(trained(5), 0)).toBeNull();
  });

  it("leaves the week alone when it was of an earlier one", () => {
    const state = trained(5);
    const [first] = state.history;
    expect(comesBack(state, first)).toBe(false);
    const next = removeSession(state, first.id);
    valid(next);
    expect(next).toEqual({ ...state, history: state.history.slice(1) });
  });

  it("goes while another workout is open, and at the end of a block", () => {
    const open = start(trained(4), 30 * DAY);
    const last = open.history.at(-1)!;
    const next = removeSession(open, last.id);
    valid(next);
    expect(next.active).toEqual(open.active);
    const ended = trained(12);
    expect(ended.blockComplete).toBe(true);
    expect(comesBack(ended, ended.history.at(-1)!)).toBe(false);
    valid(removeSession(ended, ended.history.at(-1)!.id));
  });

  it("keeps where the plan’s own weights start", () => {
    const state = trained(4, 3);
    expect(removeSession(state, state.history[0].id).loadStart).toBe(2);
    const last = removeSession(state, state.history[3].id);
    expect(last.loadStart).toBe(3);
    valid(last);
  });
});
