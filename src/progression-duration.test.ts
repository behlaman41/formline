import { describe, expect, it } from "vitest";
import type { Day, State } from "./model";
import { usualMinutes } from "./duration";
import { dayMinutes } from "./planner";
import { reviewVolume } from "./progression";
import {
  Clock,
  begin,
  handPlan,
  thriving,
  trainPass,
} from "./simulation/driver";

/* Logged workout time can be longer than the plan estimate. An extra set is
   held back only when steady comparable workouts of this block say the day
   would go past its limit with it. */

const trained = (days: Record<string, [string, number][]>) => {
  const clock = new Clock();
  let state = begin(handPlan(days, { minutes: 120 }));
  for (let i = 0; i < 3; i++) state = trainPass(state, clock, thriving);
  return state;
};
const withSet = (day: Day, n = 1) => ({
  ...day,
  slots: day.slots.map((s, i) => (i < n ? { ...s, sets: s.sets + 1 } : s)),
});
/** Every finished workout took `minutes(i)`, and the day allows `limit`. */
const timed = (
  state: State,
  limit: number,
  minutes: (i: number) => number,
): State => ({
  ...state,
  plan: { ...state.plan, profile: { ...state.plan.profile, minutes: limit } },
  history: state.history.map((s, i) =>
    s.finishedAt == null
      ? s
      : { ...s, finishedAt: s.startedAt + minutes(i) * 60_000 },
  ),
});

describe("an extra set and logged workout time", () => {
  const base = trained({ A: [["cable-curl", 3]] });
  const day = base.plan.days[0]!;
  const extra = dayMinutes(withSet(day)) - dayMinutes(day);
  // Room by the estimate, with a little to spare.
  const limit = Math.ceil(dayMinutes(withSet(day))) + 2;

  it("is offered when the estimate fits and there is no other evidence", () => {
    expect(reviewVolume(base).offers).toMatchObject([
      { muscle: "biceps", delta: 1 },
    ]);
  });

  it("is held when steady logged time with the set would pass the limit", () => {
    const slow = timed(base, limit, () => limit - 1);
    const { offers, holds } = reviewVolume(slow);
    expect(offers).toEqual([]);
    // Nothing was reserved, so it says nothing about sets already added.
    expect(holds).toEqual([
      {
        muscle: "biceps",
        reason: `No extra biceps set for now. Your last 3 Day A workouts took about ${limit - 1} minutes, so another set would likely go past your ${limit} minutes for the day. You can still add sets yourself.`,
      },
    ]);
    // Nothing saved changes.
    expect(slow.plan).toEqual(timed(base, limit, () => 1).plan);
  });

  it("states the likely minutes from logged time when there is room", () => {
    const steady = Math.floor(limit - extra) - 1;
    const [offer] = reviewVolume(timed(base, limit, () => steady)).offers;
    expect(offer.reason).toContain(
      `about ${Math.round(steady + extra)} minutes of your ${limit} for the day`,
    );
  });

  it("ignores variable or too few workouts and uses the estimate", () => {
    const n = base.history.length;
    const wild = timed(base, limit, (i) => [20, limit, 45][i % 3]!);
    // Earlier workouts left open overnight say nothing about time.
    const few = timed(base, limit, (i) => (i < n - 2 ? 300 : limit));
    for (const state of [wild, few]) {
      const { offers } = reviewVolume(state);
      expect(offers).toMatchObject([{ muscle: "biceps", delta: 1 }]);
      expect(offers[0]!.reason).toContain(
        `about ${Math.round(dayMinutes(withSet(day)))} minutes of your ${limit}`,
      );
    }
  });

  it("reads logged time from this block only", () => {
    const slow = timed(base, limit, () => limit - 1).history;
    expect(usualMinutes(day, slow, base.blockId)).toMatchObject({
      minutes: limit - 1,
    });
    expect(usualMinutes(day, slow, "another")).toBeNull();
    expect(usualMinutes(day, slow)).toEqual(
      usualMinutes(day, slow, base.blockId),
    );
  });
});

it("counts a set reserved for another offer on the same day", () => {
  const base = trained({
    A: [
      ["cable-curl", 3],
      ["triceps-pushdown", 3],
    ],
  });
  const day = base.plan.days[0]!;
  expect(reviewVolume(base).offers).toHaveLength(2);
  const one = dayMinutes(withSet(day)) - dayMinutes(day);
  const two = dayMinutes(withSet(day, 2)) - dayMinutes(day);
  // Logged time leaves room for exactly one of the two sets.
  const limit = 90;
  const steady = Math.ceil(limit - (one + two) / 2);
  expect(steady + one).toBeLessThanOrEqual(limit);
  expect(steady + two).toBeGreaterThan(limit);
  const { offers, holds } = reviewVolume(timed(base, limit, () => steady));
  expect(offers).toHaveLength(1);
  expect(holds).toHaveLength(1);
  // The usual time alone leaves room: the set reserved first is what does not.
  expect(holds[0]!.reason).toContain(
    `took about ${steady} minutes, so with the sets already added another set would likely go past your 90 minutes`,
  );
});

it("states the minutes of the day with a set reserved before it", () => {
  const base = trained({
    A: [
      ["cable-curl", 3],
      ["triceps-pushdown", 3],
    ],
  });
  const day = base.plan.days[0]!;
  const both = Math.round(dayMinutes(withSet(day, 2)));
  // Without steady logged time, the second offer counts the first one's set.
  const wild = timed(base, 120, (i) => [20, 120, 45][i % 3]!);
  const [, second] = reviewVolume(wild).offers;
  expect(second!.reason).toContain(`about ${both} minutes of your 120`);
});
