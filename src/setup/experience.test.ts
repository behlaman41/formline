import { describe, expect, it } from "vitest";
import type { Profile } from "../model";
import { defaultProfile } from "../planning/dose";
import {
  autoVolume,
  emptyAnswers,
  experienceSummary,
  isExperienceAnswers,
  isFirstTimer,
  overrideExperience,
  personalize,
  suggestedLevel,
  type ExperienceAnswers,
} from "./experience";

const ask = (a: Partial<ExperienceAnswers>): ExperienceAnswers => ({
  ...emptyAnswers,
  ...a,
});
const base = (p: Partial<Profile> = {}): Profile => ({
  ...defaultProfile(),
  ...p,
});
const never = ask({ duration: "never" });

describe("suggestedLevel", () => {
  it("is null until something is answered", () => {
    expect(suggestedLevel(emptyAnswers)).toBeNull();
  });
  it("is null without a duration, whatever the hidden two hold", () => {
    for (const consistency of [
      null,
      "rarely",
      "some",
      "most",
      "unsure",
    ] as const)
      for (const familiarity of [
        null,
        "learning",
        "comfortable",
        "confident",
        "unsure",
      ] as const)
        expect(suggestedLevel(ask({ consistency, familiarity }))).toBeNull();
  });
  it("a duration alone counts, and the other two can lower it", () => {
    expect(suggestedLevel(ask({ duration: "1to3" }))).toBe("intermediate");
    expect(
      suggestedLevel(
        ask({
          duration: "1to3",
          consistency: "rarely",
          familiarity: "comfortable",
        }),
      ),
    ).toBe("beginner");
  });
  it("only Not sure and blanks after a duration is Beginner", () => {
    for (const consistency of [null, "unsure"] as const)
      for (const familiarity of [null, "unsure"] as const)
        expect(
          suggestedLevel(ask({ duration: "unsure", consistency, familiarity })),
        ).toBe("beginner");
  });
  it("never lifted is Beginner, whatever else was said", () => {
    expect(
      suggestedLevel(ask({ duration: "never", consistency: "most" })),
    ).toBe("beginner");
  });
  it("Not sure on everything is Beginner", () => {
    expect(suggestedLevel(ask({ duration: "unsure" }))).toBe("beginner");
    expect(
      suggestedLevel(
        ask({
          duration: "unsure",
          consistency: "unsure",
          familiarity: "unsure",
        }),
      ),
    ).toBe("beginner");
  });
  it("needs years, regular training and familiar lifts for Advanced", () => {
    expect(suggestedLevel(ask({ duration: "3plus" }))).toBe("intermediate");
    expect(
      suggestedLevel(ask({ duration: "3plus", consistency: "most" })),
    ).toBe("intermediate");
    expect(
      suggestedLevel(
        ask({ duration: "3plus", consistency: "most", familiarity: "unsure" }),
      ),
    ).toBe("intermediate");
    expect(
      suggestedLevel(
        ask({
          duration: "3plus",
          consistency: "most",
          familiarity: "comfortable",
        }),
      ),
    ).toBe("advanced");
  });
  it("years but not lately stays below Advanced", () => {
    expect(
      suggestedLevel(
        ask({
          duration: "3plus",
          consistency: "rarely",
          familiarity: "confident",
        }),
      ),
    ).toBe("intermediate");
  });
  it("new and learning is Beginner, a regular middle is Intermediate", () => {
    expect(
      suggestedLevel(
        ask({
          duration: "under1",
          consistency: "some",
          familiarity: "learning",
        }),
      ),
    ).toBe("beginner");
    expect(
      suggestedLevel(
        ask({
          duration: "1to3",
          consistency: "most",
          familiarity: "comfortable",
        }),
      ),
    ).toBe("intermediate");
  });
});

describe("personalize", () => {
  it("leaves an untouched profile exactly as it was", () => {
    const p = base({ experience: "advanced", volume: "high" });
    expect(personalize(p, emptyAnswers, false)).toBe(p);
  });

  it("gives a first timer Beginner, Lean and zeroes for trained muscles only", () => {
    const p = base({ recent: { chest: 6 } });
    const out = personalize(p, never, false);
    expect(out.experience).toBe("beginner");
    expect(out.volume).toBe("lean");
    expect(out.recent.chest).toBe(6);
    expect(out.recent.back).toBe(0);
    expect(out.recent.glutes).toBeUndefined(); // off by default
    expect(p.recent).toEqual({ chest: 6 }); // input untouched
  });

  it("never invents zeroes for Not sure or anyone who trained", () => {
    for (const a of [ask({ duration: "unsure" }), ask({ duration: "under1" })])
      expect(personalize(base(), a, false).recent).toEqual({});
  });

  it("a deliberate volume replaces starter zeroes, but keeps real entries", () => {
    const raw = base({ volume: "standard", recent: { back: 6 } });
    const picked = personalize(raw, never, true);
    expect(picked.volume).toBe("standard");
    expect(picked.recent).toEqual({ back: 6 });
    expect(experienceSummary(never, picked)).not.toContain("Starts light");
  });

  it("a deliberate level replaces starter zeroes too", () => {
    const a = overrideExperience(never, "intermediate");
    const out = personalize(base({ recent: { back: 6 } }), a, false);
    expect(out.experience).toBe("intermediate");
    expect(out.recent).toEqual({ back: 6 });
    expect(experienceSummary(a, out)).toBe(
      `Intermediate, your choice · ${out.volume === "lean" ? "Lean volume to fit your time" : "Standard volume"}`,
    );
  });

  it("drops zeroes when a first timer changes their answer", () => {
    const raw = base();
    personalize(raw, never, false);
    expect(personalize(raw, ask({ duration: "1to3" }), false).recent).toEqual(
      {},
    );
  });

  it("an override wins over the answers and survives new answers", () => {
    const a = overrideExperience(ask({ duration: "under1" }), "advanced");
    expect(personalize(base(), a, false).experience).toBe("advanced");
    const changed = { ...a, familiarity: "learning" as const };
    expect(personalize(base(), changed, false).experience).toBe("advanced");
    expect(overrideExperience(a, null).override).toBeNull();
  });

  it("keeps a chosen volume, High included, and never picks High itself", () => {
    const p = base({ volume: "high", days: 6, minutes: 90 });
    const a = ask({
      duration: "3plus",
      consistency: "most",
      familiarity: "confident",
    });
    expect(personalize(p, a, true).volume).toBe("high");
    expect(personalize(p, a, false).volume).toBe("standard");
  });

  it("chooses Lean when Standard will not fit the days and time", () => {
    const a = ask({ duration: "1to3", consistency: "most" });
    expect(personalize(base({ days: 2, minutes: 45 }), a, false).volume).toBe(
      "lean",
    );
    expect(personalize(base({ days: 5, minutes: 75 }), a, false).volume).toBe(
      "standard",
    );
  });

  it("reads weekday limits when they are set", () => {
    const p = base({
      days: 3,
      schedule: [
        { weekday: 0, minutes: 30 },
        { weekday: 2, minutes: 30 },
        { weekday: 4, minutes: 30 },
      ],
    });
    expect(autoVolume(p)).toBe("lean");
  });

  it("reads days, minutes and weekdays as the planner cleans them", () => {
    const long = base({ days: 5, minutes: 75 });
    expect(autoVolume(long)).toBe("standard");
    // Weekdays left from another day count are not this week's days.
    const stale = base({
      days: 2,
      minutes: 45,
      schedule: [0, 1, 2, 3, 4].map((weekday) => ({ weekday, minutes: 75 })),
    });
    expect(autoVolume(stale)).toBe(autoVolume(base({ days: 2, minutes: 45 })));
    expect(autoVolume(stale)).toBe("lean");
    // Minutes past the planner's 120 count as 120.
    expect(autoVolume(base({ days: 2, minutes: 600 }))).toBe(
      autoVolume(base({ days: 2, minutes: 120 })),
    );
    for (const days of [NaN, 2.5, -1, Infinity])
      expect(() => autoVolume(base({ days }))).not.toThrow();
  });

  it("takes priorities into account", () => {
    const few = base({
      days: 3,
      minutes: 45,
      priorities: {
        ...base().priorities,
        quads: "off",
        hamstrings: "off",
        calves: "off",
        side_delts: "off",
        biceps: "off",
        triceps: "off",
      },
    });
    expect(autoVolume(few)).toBe("standard");
    expect(autoVolume(base({ days: 3, minutes: 45 }))).toBe("lean");
  });
});

describe("experienceSummary", () => {
  const sum = (a: ExperienceAnswers, p = base()) =>
    experienceSummary(a, personalize(p, a, false));
  it("describes each path", () => {
    expect(sum(never)).toBe("Beginner · Lean volume · Starts light");
    expect(sum(ask({ duration: "unsure" }))).toBe(
      "Starting with Beginner · Lean volume",
    );
    expect(sum(ask({ duration: "1to3" }), base({ days: 5, minutes: 75 }))).toBe(
      "Intermediate from your answers · Standard volume",
    );
    expect(sum(ask({ duration: "1to3" }), base({ days: 2, minutes: 45 }))).toBe(
      "Intermediate from your answers · Lean volume to fit your time",
    );
    expect(sum(overrideExperience(emptyAnswers, "advanced"))).toBe(
      "Advanced, your choice · Lean volume to fit your time",
    );
    expect(
      sum(
        overrideExperience(emptyAnswers, "advanced"),
        base({ days: 6, minutes: 60 }),
      ),
    ).toBe("Advanced, your choice · Standard volume");
    expect(sum(emptyAnswers)).toBe("Intermediate · Standard volume");
  });
});

describe("guards", () => {
  it("accepts answers and rejects anything else", () => {
    expect(isExperienceAnswers(emptyAnswers)).toBe(true);
    expect(isExperienceAnswers(overrideExperience(never, "advanced"))).toBe(
      true,
    );
    expect(isExperienceAnswers(null)).toBe(false);
    expect(isExperienceAnswers({})).toBe(false);
    expect(isExperienceAnswers({ ...emptyAnswers, duration: "forever" })).toBe(
      false,
    );
  });
  it("knows a first timer", () => {
    expect(isFirstTimer(never)).toBe(true);
    expect(isFirstTimer(ask({ duration: "unsure" }))).toBe(false);
  });
});
