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
      `Raise session time to ${raised.minutes} min`,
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

  it("picks the highest fitting level and builds caution notes", () => {
    const p = makeProfile(["side_delts", "biceps"], { minutes: 60 });
    const opts = cachedVolumeOptions(p);
    expect(bestFittingLevel(opts)?.level).toBe("standard");

    const high = opts.find((o) => o.level === "high")!;
    const notes = cautionNotes(high, "High volume");
    expect(notes[0]).toContain(`Needs about ${high.extraMinutes} more minutes`);
    expect(notes[1]).toContain("Would fall short:");

    const twoDays = volumeOption(
      makeProfile(["side_delts", "biceps"], { days: 2, minutes: 45 }),
      "high",
    );
    expect(twoDays.extraMinutes).toBeNull();
    expect(cautionNotes(twoDays, "High volume")[0]).toContain(
      "More training days are needed",
    );
  });

  it("formats readable labels and omits volume summary on legacy or maintenance plans", () => {
    const std = generatePlan(makeProfile());
    expect(volumeSummary(std)).toMatch(/^Standard volume, \d+ sets a week$/);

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
      /^Recent training volume, \d+ sets a week$/,
    );

    const opts = cachedVolumeOptions(makeProfile());
    expect(minutesRange(opts[1])).toMatch(/^\d+(–\d+)?$/);
    expect(volumeAriaLabel(opts[1], "intermediate")).toContain(
      "suggested for intermediate",
    );
    expect(volumeAriaLabel(opts[1], "intermediate")).toContain("sets a week");
  });

  it("detects whether logged sets match active muscles", () => {
    const p = makeProfile();
    expect(hasActiveRecent(p, { chest: 12 })).toBe(true);
    expect(hasActiveRecent(p, { abs: 8 })).toBe(false);
    expect(hasActiveRecent(p, {})).toBe(false);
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
