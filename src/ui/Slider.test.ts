import { describe, expect, it } from "vitest";
import { clampFraction, fractionToSnapped, valueToFraction } from "./Slider";

describe("Slider math helpers", () => {
  it("clamps fractions to [0, 1] and handles non-finite inputs", () => {
    expect(clampFraction(-0.5)).toBe(0);
    expect(clampFraction(0)).toBe(0);
    expect(clampFraction(0.42)).toBe(0.42);
    expect(clampFraction(1)).toBe(1);
    expect(clampFraction(1.8)).toBe(1);
    expect(clampFraction(Number.NaN)).toBe(0);
    expect(clampFraction(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("maps values to normalized fractions within [min, max]", () => {
    expect(valueToFraction(20, 20, 120)).toBe(0);
    expect(valueToFraction(60, 20, 120)).toBe(0.4);
    expect(valueToFraction(70, 20, 120)).toBe(0.5);
    expect(valueToFraction(120, 20, 120)).toBe(1);
    expect(valueToFraction(5, 20, 120)).toBe(0);
    expect(valueToFraction(200, 20, 120)).toBe(1);
    expect(valueToFraction(50, 50, 50)).toBe(0);
  });

  it("hits 20 and 120 exactly and always snaps to multiples of 5", () => {
    expect(fractionToSnapped(0, 20, 120, 5)).toBe(20);
    expect(fractionToSnapped(-0.25, 20, 120, 5)).toBe(20);
    expect(fractionToSnapped(1, 20, 120, 5)).toBe(120);
    expect(fractionToSnapped(1.3, 20, 120, 5)).toBe(120);

    for (let i = 0; i <= 200; i++) {
      const f = i / 200;
      const v = fractionToSnapped(f, 20, 120, 5);
      expect(v).toBeGreaterThanOrEqual(20);
      expect(v).toBeLessThanOrEqual(120);
      expect((v - 20) % 5).toBe(0);
    }

    // Midpoint between 60 (0.40) and 65 (0.45) is 0.425 -> rounds to 65.
    expect(fractionToSnapped(0.424, 20, 120, 5)).toBe(60);
    expect(fractionToSnapped(0.426, 20, 120, 5)).toBe(65);
  });
});
