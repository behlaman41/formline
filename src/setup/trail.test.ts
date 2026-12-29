import { describe, expect, test } from "vitest";
import {
  backTrail,
  currentStop,
  dropForward,
  forwardTrail,
  initTrail,
  pushStop,
  reviewTrail,
  stepTrail,
} from "./trail";

describe("SetupTrail", () => {
  test("advances, steps back preserving forward history, and walks forward again", () => {
    let t = initTrail(false, 0);
    expect(currentStop(t)).toEqual({ kind: "goals", step: 0 });
    expect(t.cursor).toBe(0);

    t = stepTrail(t, 1);
    t = stepTrail(t, 2);
    t = stepTrail(t, 3);
    expect(t.cursor).toBe(3);
    expect(currentStop(t)).toEqual({ kind: "goals", step: 3 });

    // On-screen Back from step 3 -> 2 decrements cursor and keeps step 3 ahead.
    t = stepTrail(t, 2);
    expect(t.cursor).toBe(2);
    expect(currentStop(t)).toEqual({ kind: "goals", step: 2 });
    expect(t.stops).toHaveLength(4);

    // System Forward returns to step 3.
    const fwd = forwardTrail(t, 1);
    expect(fwd).not.toBeNull();
    expect(fwd!.cursor).toBe(3);
    expect(currentStop(fwd!)).toEqual({ kind: "goals", step: 3 });

    // System Back walks 3 -> 2 -> 1 -> 0 and keeps the entire forward trail.
    t = backTrail(fwd!);
    t = backTrail(t);
    t = backTrail(t);
    expect(t.cursor).toBe(0);
    expect(currentStop(t)).toEqual({ kind: "goals", step: 0 });
    expect(forwardTrail(t, 3)?.cursor).toBe(3);
  });

  test("pushes Review on fresh Setup and unwinds to existing Review when editing", () => {
    // Fresh Setup: 0 -> 1 -> 2 -> 3 -> review
    let fresh = initTrail(false, 0);
    fresh = stepTrail(fresh, 1);
    fresh = stepTrail(fresh, 2);
    fresh = stepTrail(fresh, 3);
    fresh = reviewTrail(fresh);
    expect(fresh.cursor).toBe(4);
    expect(currentStop(fresh)).toEqual({ kind: "review" });

    // System Back from Review returns to step 3; Forward returns to Review.
    const back = backTrail(fresh);
    expect(currentStop(back)).toEqual({ kind: "goals", step: 3 });
    expect(currentStop(forwardTrail(back, 1)!)).toEqual({ kind: "review" });

    // Existing plan edit: review -> Edit time (step 2) -> Back to plan -> review at cursor 0.
    let edit = initTrail(true, 0);
    edit = pushStop(edit, { kind: "goals", step: 2 });
    edit = stepTrail(edit, 3);
    expect(edit.cursor).toBe(2);
    edit = reviewTrail(edit, true);
    expect(edit.cursor).toBe(0);
    expect(edit.stops).toEqual([{ kind: "review" }]);
  });

  test("opening a sheet drops stale forward entries", () => {
    let t = initTrail(false, 0);
    t = stepTrail(t, 1);
    t = stepTrail(t, 2);
    t = backTrail(t);
    expect(forwardTrail(t, 1)).not.toBeNull();
    t = dropForward(t);
    expect(forwardTrail(t, 1)).toBeNull();
  });

  test("stepping back from entry step 3 pushes step 2 cleanly", () => {
    let t = initTrail(false, 3);
    t = stepTrail(t, 2);
    expect(t.cursor).toBe(1);
    expect(currentStop(t)).toEqual({ kind: "goals", step: 2 });
    t = backTrail(t);
    expect(t.cursor).toBe(0);
    expect(currentStop(t)).toEqual({ kind: "goals", step: 3 });
  });
});
