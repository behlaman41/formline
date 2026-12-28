import { describe, expect, it } from "vitest";
import type { Muscle, Profile } from "../model";
import { defaultProfile, generatePlan } from "../planner";
import { volumeOption } from "../planning/volume";
import {
  applyExtraMinutes,
  bestFittingLevel,
  cachedVolumeOptions,
  cautionNotes,
  cleanedProfile,
  hasActiveRecent,
  minutesRange,
  noExtraSetsLabel,
  orderedShort,
  planShortfall,
  raiseMinutesLabel,
  volumeAriaLabel,
  volumeCacheKey,
  volumeSummary,
} from "./volume";

function makeProfile(
  focus: Muscle[] = [],
  changes: Partial<Profile> = {},
): Profile {
  const base = defaultProfile();
  const next: Profile = {
    ...base,
    goal: focus.length ? "specialize" : "balanced",
    splitStyle: "focused",
    ...changes,
    priorities: { ...base.priorities, ...changes.priorities },
  };
  for (const m of focus) next.priorities[m] = "emphasize";
  return next;
}

describe("setup volume helpers", () => {
  it("ignores rir, buildingPasses and volume in the cache key", () => {
    const a = makeProfile(["side_delts", "biceps"]);
    const b: Profile = {
      ...a,
      volume: "high",
      rir: 1,
      buildingPasses: 6,
      allowCutAdditions: true,
    };
    expect(volumeCacheKey(a)).toBe(volumeCacheKey(b));
    expect(cachedVolumeOptions(a)).toBe(cachedVolumeOptions(b));
  });

  it("raises session minutes and per-weekday limits to fit without exceeding 120", () => {
    const plain = makeProfile(["side_delts", "biceps"], { minutes: 60 });
    const high = volumeOption(plain, "high");
    expect(high.fits).toBe(false);
    expect(high.extraMinutes).toBeGreaterThan(0);

    const raised = applyExtraMinutes(plain, high.extraMinutes!);
    expect(raised.minutes).toBe(60 + high.extraMinutes!);
    expect(volumeOption(raised, "high").fits).toBe(true);
    expect(raiseMinutesLabel(plain, high.extraMinutes!)).toBe(
      `Add ${high.extraMinutes} min per workout`,
    );

    const scheduled = makeProfile(["side_delts", "biceps"], {
      schedule: [
        { weekday: 0, minutes: 50 },
        { weekday: 1, minutes: 60 },
        { weekday: 3, minutes: 60 },
        { weekday: 4, minutes: 110 },
      ],
    });
    const highScheduled = volumeOption(scheduled, "high");
    expect(highScheduled.extraMinutes).toBeGreaterThan(0);
    const raisedScheduled = applyExtraMinutes(
      scheduled,
      highScheduled.extraMinutes!,
    );
    expect(raisedScheduled.schedule?.map((d) => d.minutes)).toEqual([
      Math.min(120, 50 + highScheduled.extraMinutes!),
      Math.min(120, 60 + highScheduled.extraMinutes!),
      Math.min(120, 60 + highScheduled.extraMinutes!),
      120,
    ]);
    expect(volumeOption(raisedScheduled, "high").fits).toBe(true);
    expect(raiseMinutesLabel(scheduled, highScheduled.extraMinutes!)).toMatch(
      /Add \d+ min to each weekday/,
    );
  });

  it("picks the highest fitting level, puts focus muscles first, and builds non-repetitive caution notes", () => {
    const p = makeProfile(["side_delts", "biceps"], { minutes: 60 });
    const opts = cachedVolumeOptions(p);
    expect(bestFittingLevel(opts)?.level).toBe("standard");

    const high = opts.find((o) => o.level === "high")!;
    const ordered = orderedShort(high, p);
    expect(ordered.length).toBeGreaterThan(0);
    // Focus muscles sort ahead of non-focus muscles when short.
    const focusIdx = ordered.map((s) => s.focus);
    expect(focusIdx.indexOf(false)).toBeGreaterThanOrEqual(
      focusIdx.lastIndexOf(true),
    );
    const notes = cautionNotes(high, "High volume", p);
    // When a time fix exists and no focus muscle is short, no duplicate prose repeats the card.
    if (ordered.some((s) => s.focus)) {
      expect(notes[0]).toContain("Focus affected:");
    } else {
      expect(notes).toEqual([]);
    }

    const twoDays = volumeOption(
      makeProfile(["side_delts", "biceps"], { days: 2, minutes: 45 }),
      "high",
    );
    expect(twoDays.extraMinutes).toBeNull();
    expect(cautionNotes(twoDays, "High volume")[0]).toContain(
      "More training days are needed",
    );
  });

  it("reports unresolved plan shortfalls for Review and clears when every set fits", () => {
    const tight = generatePlan(makeProfile([], { minutes: 60 }));
    const gap = planShortfall(tight);
    expect(gap).not.toBeNull();
    expect(gap!.planned).toBeLessThan(gap!.requested);

    const roomy = generatePlan(makeProfile([], { minutes: 90 }));
    expect(planShortfall(roomy)).toBeNull();

    const legacy = structuredClone(tight);
    delete legacy.profile.volume;
    expect(planShortfall(legacy)).toBeNull();

    const maintain = generatePlan(makeProfile([], { goal: "maintain" }));
    expect(planShortfall(maintain)).toBeNull();
  });

  it("formats readable labels and omits volume summary on legacy or maintenance plans", () => {
    const std = generatePlan(makeProfile());
    expect(volumeSummary(std)).toMatch(/^Standard · \d+ sets\/week$/);

    const legacy = structuredClone(std);
    delete legacy.profile.volume;
    expect(volumeSummary(legacy)).toBeNull();

    const maintain = generatePlan(makeProfile([], { goal: "maintain" }));
    expect(volumeSummary(maintain)).toBeNull();

    const recentAll = generatePlan(
      makeProfile([], {
        recent: {
          chest: 12,
          back: 12,
          side_delts: 10,
          biceps: 10,
          triceps: 10,
          quads: 10,
          hamstrings: 8,
          calves: 8,
        },
      }),
    );
    expect(volumeSummary(recentAll)).toMatch(
      /^Recent volume · \d+ sets\/week$/,
    );

    const opts = cachedVolumeOptions(makeProfile());
    expect(minutesRange(opts[1])).toMatch(/^\d+(–\d+)?$/);
    expect(volumeAriaLabel(opts[1], "intermediate")).toContain(
      "suggested for intermediate",
    );
    expect(volumeAriaLabel(opts[1], "intermediate")).toMatch(
      /sets a week|sets fit/,
    );
  });

  it("detects whether logged sets match active muscles", () => {
    const p = makeProfile();
    expect(hasActiveRecent(p, { chest: 12 })).toBe(true);
    expect(hasActiveRecent(p, { abs: 8 })).toBe(false);
    expect(hasActiveRecent(p, {})).toBe(false);
  });

  it("tells the truth when a higher level fits no more sets than the lower level", () => {
    const p60 = defaultProfile();
    const opts60 = cachedVolumeOptions(p60);
    const high60 = opts60.find((o) => o.level === "high")!;
    const std60 = opts60.find((o) => o.level === "standard")!;
    expect(high60.planned).toBeLessThanOrEqual(std60.planned);
    expect(noExtraSetsLabel(high60, opts60, p60)).toBe(
      "No extra sets at 60 min",
    );
    expect(
      volumeAriaLabel(
        high60,
        p60.experience,
        noExtraSetsLabel(high60, opts60, p60),
      ),
    ).toContain("No extra sets at 60 min.");

    const pMixed: Profile = {
      ...p60,
      schedule: [
        { weekday: 0, minutes: 45 },
        { weekday: 1, minutes: 60 },
        { weekday: 3, minutes: 45 },
        { weekday: 4, minutes: 60 },
      ],
    };
    expect(noExtraSetsLabel(high60, opts60, pMixed)).toBe(
      "No extra sets at 45–60 min",
    );

    const p90 = { ...p60, minutes: 90 };
    const opts90 = cachedVolumeOptions(p90);
    const high90 = opts90.find((o) => o.level === "high")!;
    expect(noExtraSetsLabel(high90, opts90, p90)).toBeNull();
  });

  it("strips explicit keepOtherVolume: false so cleaned profiles match absent", () => {
    const absent = cleanedProfile(makeProfile());
    const explicitFalse = cleanedProfile(
      makeProfile([], { keepOtherVolume: false }),
    );
    expect("keepOtherVolume" in explicitFalse).toBe(false);
    expect(explicitFalse).toEqual(absent);
  });
});
