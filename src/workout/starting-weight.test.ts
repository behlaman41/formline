import { describe, expect, it } from "vitest";
import type { Entry } from "../model";
import { offersStartingWeight, startingWeight } from "./starting-weight";

const entry = (exerciseId: string, kg: number | null = null) =>
  ({
    slot: { id: "s1", exerciseId },
    target: { kg, reps: 8, rir: 2, sets: 3, reason: "" },
    sets: [null, null, null],
  }) as unknown as Entry;

const base = {
  hasHistory: false,
  deload: false,
  swapped: false,
  caution: false,
};

describe("startingWeight", () => {
  it("rounds a conservative estimate down to the increment", () => {
    // 60 × 5 for 8: lower of the two formulas ≈ 54.4, × 0.9 ≈ 48.9 → 47.5.
    expect(startingWeight(60, 5, 8, 2.5)).toBe(47.5);
    expect(startingWeight(100, 5, 10, 2.5)).toBe(75);
  });

  it("never suggests more than the set entered, even for fewer reps", () => {
    expect(startingWeight(60, 8, 5, 2.5)).toBe(52.5);
    expect(startingWeight(60, 1, 1, 2.5)).toBe(52.5);
  });

  it("floors exact steps without float drift", () => {
    expect(startingWeight(50, 1, 1, 2.5)).toBe(45);
  });

  it("refuses inputs it cannot support", () => {
    expect(startingWeight(0, 5, 8, 2.5)).toBeNull();
    expect(startingWeight(-60, 5, 8, 2.5)).toBeNull();
    expect(startingWeight(Number.NaN, 5, 8, 2.5)).toBeNull();
    expect(startingWeight(Infinity, 5, 8, 2.5)).toBeNull();
    expect(startingWeight(60, 0, 8, 2.5)).toBeNull();
    expect(startingWeight(60, 4.5, 8, 2.5)).toBeNull();
    expect(startingWeight(60, 11, 8, 2.5)).toBeNull();
    expect(startingWeight(60, 5, 21, 2.5)).toBeNull();
    expect(startingWeight(60, 5, 8, 0)).toBeNull();
    // Below one increment there is nothing to suggest.
    expect(startingWeight(2, 5, 8, 2.5)).toBeNull();
  });
});

describe("offersStartingWeight", () => {
  it("offers only on a first, untargeted, exact bench or squat", () => {
    expect(
      offersStartingWeight({ entry: entry("barbell-bench-press"), ...base }),
    ).toBe(true);
    expect(offersStartingWeight({ entry: entry("back-squat"), ...base })).toBe(
      true,
    );
    expect(
      offersStartingWeight({ entry: entry("dumbbell-bench-press"), ...base }),
    ).toBe(false);
    expect(offersStartingWeight({ entry: entry("front-squat"), ...base })).toBe(
      false,
    );
  });

  it("never overrides history, a target, deload, swap or discomfort", () => {
    const bench = entry("barbell-bench-press");
    expect(
      offersStartingWeight({
        entry: entry("barbell-bench-press", 60),
        ...base,
      }),
    ).toBe(false);
    expect(
      offersStartingWeight({ entry: bench, ...base, hasHistory: true }),
    ).toBe(false);
    expect(offersStartingWeight({ entry: bench, ...base, deload: true })).toBe(
      false,
    );
    expect(offersStartingWeight({ entry: bench, ...base, swapped: true })).toBe(
      false,
    );
    expect(offersStartingWeight({ entry: bench, ...base, caution: true })).toBe(
      false,
    );
  });
});
