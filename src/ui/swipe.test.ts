import { describe, expect, it } from "vitest";
import { glide, isSideways, landing, resist, speedOf } from "./swipe";

describe("which way a finger goes", () => {
  const go = (degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    return isSideways(100 * Math.cos(angle), 100 * Math.sin(angle));
  };
  it("is sideways only if it is clearly so", () => {
    expect([0, 20, 35, 150, 180, 200].map(go)).not.toContain(false);
    // A thumb that scrolls draws an arc.
    expect([45, 60, 90, 120, 135, 270].map(go)).not.toContain(true);
  });
});

describe("where a drag ends", () => {
  it("goes to the neighbour from two fifths of the way", () => {
    expect(landing(-157, 0, 390)).toBe(1);
    expect(landing(157, 0, 390)).toBe(-1);
    expect(landing(-150, 0, 390)).toBe(0);
    expect(landing(0, 0, 390)).toBe(0);
  });
  it("follows a flick, both ways", () => {
    expect(landing(-30, -0.6, 390)).toBe(1);
    expect(landing(30, 0.6, 390)).toBe(-1);
    // Pushed back at the last moment.
    expect(landing(-300, 0.6, 390)).toBe(0);
    expect(landing(300, -0.6, 390)).toBe(0);
  });
  it("goes one further when it is flicked again on its way", () => {
    expect(landing(200, -0.6, 390, -60)).toBe(1);
    expect(landing(200, 0.6, 390, 60)).toBe(-1);
    // Caught and held, only its place counts.
    expect(landing(200, 0, 390, -60)).toBe(-1);
    expect(landing(100, 0, 390, -160)).toBe(0);
  });
  it("takes a slip for nothing", () => {
    expect(landing(-6, -1, 390)).toBe(0);
  });
});

describe("how fast a finger lets go", () => {
  const trail = (...xs: number[]) => xs.map((x, i) => ({ x, time: i * 16 }));
  it("is what it did last", () => {
    expect(speedOf(trail(0, 16, 32, 48), 50)).toBeCloseTo(1);
    expect(speedOf(trail(0, -16, -32, -48), 50)).toBeCloseTo(-1);
  });
  it("is nothing once it was held still", () => {
    expect(speedOf(trail(0, 16, 32, 48), 200)).toBe(0);
    expect(speedOf([], 0)).toBe(0);
  });
  it("counts from where it turned back", () => {
    expect(speedOf(trail(0, 60, 120, 100, 80), 66)).toBeCloseTo(-1.25);
    // Every finger slips a little as it lifts.
    expect(speedOf(trail(0, 30, 60, 90, 88), 66)).toBeGreaterThan(1);
  });
});

it("gives less and less where there is no neighbour", () => {
  const given = [20, 100, 200, 390].map((x) => resist(x, 390));
  expect(given[0]).toBeLessThan(10);
  expect(given[3]).toBeLessThan(120);
  expect(given.every((x, i) => !i || x > given[i - 1])).toBe(true);
  expect(resist(-100, 390)).toBe(-given[1]);
});

describe("the rest of the way", () => {
  it("is quick after a flick, and never long", () => {
    expect(glide(360, 4, 390).time).toBeLessThan(230);
    expect(glide(390, 0, 390).time).toBeLessThanOrEqual(280);
    expect(glide(4, 9, 390).time).toBe(120);
  });
  it("starts as fast as the finger was", () => {
    const { time, curve } = glide(300, 1.5, 390);
    const [x, y] = curve.match(/[\d.]+/g)!.map(Number);
    // Pixels per millisecond in the first moment of the curve.
    expect(((y / x) * 300) / time).toBeCloseTo(1.5, 1);
  });
  it("starts from rest when the finger went the other way", () => {
    expect(glide(200, -2, 390).curve).toMatch(/^cubic-bezier\(0\.2, 0, /);
  });
});
