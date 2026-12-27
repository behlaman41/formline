import { describe, expect, it } from "vitest";
import { exercise, muscles, volumeLevels } from "./model";
import type { Day, Entry, Muscle, Plan, Profile, State } from "./model";
import { pattern } from "./movements";
import {
  dayCap,
  dayMinutes,
  defaultProfile,
  generatePlan,
  keepWorkouts,
  planWarnings,
  targetSets,
  weeklyCeiling,
  withExperience,
} from "./planner";
import { askedSets, ceilingOf } from "./planning/dose";
import { VOLUME, floorSets, planCeiling } from "./planning/levels";
import { recentFromHistory } from "./planning/recent";
import { volumeOption, volumeOptions } from "./planning/volume";
import { canApply, reviewVolume } from "./progression";
import { decide, finish, fresh, nextBlock, revise, start } from "./session";
import { exportData, importData } from "./storage";

const DAY = 86_400_000;
const muscleOf = (id: string) => exercise(id).muscleGroup;
const sets = (days: Day[], m: Muscle) =>
  days
    .flatMap((d) => d.slots)
    .filter((s) => muscleOf(s.exerciseId) === m)
    .reduce((n, s) => n + s.sets, 0);

function profile(focus: Muscle[] = [], changes: Partial<Profile> = {}) {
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
/** A plan as it was stored before volume levels existed. */
function legacy(plan: Plan): Plan {
  const { volume: _, ...old } = plan.profile;
  return { ...plan, profile: old };
}
const owner = (changes: Partial<Profile> = {}) =>
  profile(["side_delts", "biceps"], changes);

describe("volume levels", () => {
  it("applies the experience default only when a plan is generated", () => {
    for (const [experience, volume] of [
      ["beginner", "lean"],
      ["intermediate", "standard"],
      ["advanced", "standard"],
    ] as const) {
      const input = profile([], { experience });
      expect(input).not.toHaveProperty("volume");
      const plan = generatePlan(input);
      expect(plan.profile.volume).toBe(volume);
      expect(plan).toEqual(generatePlan({ ...input, volume }));
    }
    expect(generatePlan(profile([], { volume: "lean" })).profile.volume).toBe(
      "lean",
    );
  });

  it("leaves plans without a level exactly as they were", () => {
    const old = owner();
    expect(
      ["chest", "back", "quads", "hamstrings", "side_delts", "biceps"].map(
        (m) => targetSets(old, m as Muscle),
      ),
    ).toEqual([8, 8, 6, 5, 12, 12]);
    expect(dayCap(old)).toBe(8);

    const saved = legacy(generatePlan(owner({ volume: "lean" })));
    const state = fresh(saved, 1);
    expect(state.plan.profile).not.toHaveProperty("volume");
    expect(importData(exportData(state))).toEqual(state);
    const renamed = structuredClone(saved);
    renamed.days[0].name = "Heavy";
    expect(revise(state, renamed).plan.profile).not.toHaveProperty("volume");
    expect(keepWorkouts(saved, saved.profile).profile).not.toHaveProperty(
      "volume",
    );
    expect(
      nextBlock({ ...state, blockComplete: true }, 2).plan.profile,
    ).not.toHaveProperty("volume");
  });

  it("orders every row and keeps it inside its own range", () => {
    for (const m of muscles) {
      const row = VOLUME[m];
      const grow = volumeLevels.map((volume) =>
        targetSets(
          profile([], { volume, priorities: { [m]: "grow" } as never }),
          m,
        ),
      );
      expect(grow).toEqual([...grow].sort((a, b) => a - b));
      expect(row.standard.focus).toBeGreaterThan(row.standard.grow);
      expect(row.high.focus).toBeGreaterThan(row.high.grow);
      expect(row.high.focus).toBeLessThanOrEqual(planCeiling(m));
      expect(row.ceiling[0]).toBeLessThanOrEqual(row.ceiling[1]);
      for (const experience of ["beginner", "advanced"] as const)
        for (const volume of ["standard", "high"] as const)
          expect(
            targetSets(profile([m], { volume, experience }), m),
          ).toBeLessThanOrEqual(planCeiling(m));
    }
  });

  it("trims other muscles no lower than their minimum", () => {
    for (const volume of volumeLevels)
      for (const experience of [
        "beginner",
        "intermediate",
        "advanced",
      ] as const) {
        const input = owner({ volume, experience });
        const full = { ...input, keepOtherVolume: true };
        for (const m of ["chest", "back", "quads", "triceps"] as Muscle[]) {
          const now = targetSets(input, m);
          expect(now).toBeLessThanOrEqual(targetSets(full, m));
          expect(now).toBeGreaterThanOrEqual(
            Math.min(targetSets(full, m), floorSets(m, experience)),
          );
        }
      }
    expect(targetSets(owner({ volume: "lean" }), "back")).toBe(10);
  });

  it("lets recent sets win over the level", () => {
    for (const volume of volumeLevels) {
      const input = owner({
        volume,
        recent: { chest: 9, biceps: 10, quads: 0 },
      });
      expect(targetSets(input, "chest")).toBe(9);
      expect(targetSets(input, "biceps")).toBe(12);
      expect(targetSets(input, "quads")).toBe(4);
    }
    // The focus bump stops at the upper range. What was logged is kept.
    const near = owner({ volume: "high", recent: { biceps: 18 } });
    expect(targetSets(near, "biceps")).toBe(20);
    const above = owner({ volume: "high", recent: { biceps: 26 } });
    expect(targetSets(above, "biceps")).toBe(26);
  });

  it("does not raise maintenance", () => {
    for (const m of muscles)
      for (const volume of volumeLevels)
        expect(targetSets(profile([], { goal: "maintain", volume }), m)).toBe(
          targetSets(profile([], { goal: "maintain" }), m),
        );
  });

  it("lets an untouched default follow experience, but not a choice", () => {
    const standard = profile([], { volume: "standard" });
    expect(withExperience(standard, "advanced").volume).toBe("standard");
    expect(withExperience(standard, "beginner").volume).toBe("lean");
    const high = profile([], { volume: "high" });
    expect(withExperience(high, "beginner").volume).toBe("high");
    expect(withExperience(profile(), "advanced")).not.toHaveProperty("volume");
  });
});

describe("heavier days", () => {
  it("spreads a full chest day over two presses and a fly", () => {
    const plan = generatePlan(owner({ volume: "high", minutes: 75 }));
    const push = plan.days[0].slots.filter(
      (s) => muscleOf(s.exerciseId) === "chest",
    );
    expect(push.map((s) => [pattern(s.exerciseId), s.sets])).toEqual([
      ["horizontal_push", 4],
      ["horizontal_push", 4],
      ["fly", 4],
    ]);
  });

  it("doubles curls only when six sets on each suitable day are not enough", () => {
    const curls = (plan: Plan) =>
      plan.days.map((d) =>
        d.slots.filter((s) => pattern(s.exerciseId) === "elbow_flexion"),
      );
    // Twenty curl sets do not fit three open days at six each.
    const four = generatePlan(owner({ volume: "high", minutes: 90 }));
    expect(curls(four).some((x) => x.length === 2)).toBe(true);
    for (const day of curls(four).filter((x) => x.length > 1)) {
      expect(day).toHaveLength(2);
      expect(day[0].sets + day[1].sets).toBeGreaterThan(6);
    }
    expect(planWarnings(four).join(" ")).not.toContain("curl exercises");
    // Four pulling or arm days hold them. Legs are not one of those.
    const six = generatePlan(owner({ volume: "high", days: 6, minutes: 75 }));
    expect(sets(six.days, "biceps")).toBe(20);
    expect(curls(six).every((x) => x.length < 2)).toBe(true);
    // A lean week never has a second one.
    for (const minutes of [60, 75, 90])
      expect(
        curls(generatePlan(owner({ minutes, volume: "lean" }))).every(
          (x) => x.length < 2,
        ),
      ).toBe(true);
  });
});

describe("focused weeks above lean", () => {
  const LEGS: Muscle[] = ["quads", "hamstrings", "glutes"];
  const GUESTS: Muscle[] = [
    "biceps",
    "triceps",
    "forearms",
    "side_delts",
    "rear_delts",
    "front_delts",
  ];
  const has = (day: Day, group: Muscle[]) => group.some((m) => sets([day], m));

  it("gives four 60-minute days one job each", () => {
    const plan = generatePlan(owner());
    expect(plan.profile.volume).toBe("standard");
    expect(plan.days.map((d) => d.name)).toEqual([
      "Push",
      "Pull, shoulders + calves",
      "Legs",
      "Pull, shoulders + arms",
    ]);
    expect(volumeOption(owner(), "standard").fits).toBe(true);
  });

  it("keeps arms and shoulders off leg days with four days or more", () => {
    for (const volume of volumeLevels)
      for (const days of [4, 5, 6])
        for (const minutes of [60, 75, 90])
          for (const day of generatePlan(owner({ volume, days, minutes })).days)
            if (has(day, LEGS)) expect(has(day, GUESTS)).toBe(false);
  });

  it("says why when a leg day does take them", () => {
    const plan = generatePlan(owner({ days: 3, volume: "high" }));
    const mixed = plan.days.filter((d) => has(d, LEGS) && has(d, GUESTS));
    expect(mixed.length).toBeGreaterThan(0);
    for (const day of mixed)
      expect(plan.warnings.join(" ")).toMatch(
        new RegExp(
          `${day.name.replace("+", "\\+")} puts .* on a leg day\\. No other day suits that work`,
        ),
      );
    // Moved there by hand, while the pull day is free again.
    const [push, pull, legs, last] = generatePlan(owner()).days;
    const curl = pull.slots.find((s) => muscleOf(s.exerciseId) === "biceps")!;
    const days = [
      push,
      { ...pull, slots: pull.slots.filter((s) => s !== curl) },
      { ...legs, slots: [...legs.slots, curl] },
      last,
    ];
    expect(
      planWarnings({ ...generatePlan(owner()), days }).join(" "),
    ).toContain("if you want legs on their own");
  });

  it("keeps one lateral raise on push and does not crowd out the chest", () => {
    for (const minutes of [60, 75, 90]) {
      const [push] = generatePlan(owner({ volume: "high", minutes })).days;
      expect(
        push.slots.filter((s) => pattern(s.exerciseId) === "lateral_raise"),
      ).toHaveLength(1);
      expect(sets([push], "chest")).toBeGreaterThanOrEqual(11);
    }
  });

  it("keeps the chest on push instead of adding an upper day", () => {
    const plan = generatePlan(profile(["side_delts", "calves"]));
    expect(plan.days.map((d) => d.name)).toEqual([
      "Push",
      "Pull, shoulders + calves",
      "Legs",
      "Pull, shoulders + arms",
    ]);
    expect(sets([plan.days[0]], "chest")).toBe(10);
    expect(plan.warnings.join(" ")).not.toContain("Below your starting sets");
  });

  it("does not add a day for one set above the day cap", () => {
    const plan = generatePlan(owner({ volume: "high", minutes: 90 }));
    expect(targetSets(plan.profile, "chest")).toBe(13);
    expect(askedSets(plan.profile, "chest", 1)).toBe(12);
    expect(plan.days.map((d) => d.name).join()).not.toMatch(/Upper/);
    expect(
      plan.days[0].slots.map((s) => [muscleOf(s.exerciseId), s.sets]),
    ).toEqual([
      ["chest", 4],
      ["chest", 4],
      ["chest", 4],
      ["triceps", 4],
      ["triceps", 4],
      ["triceps", 3],
      ["side_delts", 6],
    ]);
    expect(plan.warnings.join(" ")).not.toContain("Below your starting sets");
    // Two days, a focus or real history still ask for everything.
    expect(askedSets(plan.profile, "chest", 2)).toBe(13);
    expect(askedSets(profile(["chest"], { volume: "high" }), "chest", 1)).toBe(
      22,
    );
    const { profile: known } = generatePlan(
      owner({ volume: "high", recent: { chest: 16 } }),
    );
    expect(askedSets(known, "chest", 1)).toBe(16);
  });

  it("opens a triceps block with a press only when that is sensible", () => {
    const triceps = (plan: Plan) =>
      plan.days.map((d) =>
        d.slots.filter((s) => muscleOf(s.exerciseId) === "triceps"),
      );
    const input = owner({ volume: "high", minutes: 90 });
    const [push] = triceps(generatePlan(input));
    expect(push.map((s) => s.exerciseId)[0]).toBe("close-grip-bench");
    expect(
      push.slice(1).every((s) => pattern(s.exerciseId) === "elbow_extension"),
    ).toBe(true);
    // Chest finishes first, fly included.
    const [day] = generatePlan(input).days;
    expect(day.slots.slice(0, 3).map((s) => muscleOf(s.exerciseId))).toEqual([
      "chest",
      "chest",
      "chest",
    ]);
    const none = (plan: Plan) =>
      triceps(plan)
        .flat()
        .every((s) => pattern(s.exerciseId) === "elbow_extension");
    expect(none(generatePlan(owner({ volume: "lean" })))).toBe(true);
    expect(
      none(generatePlan({ ...input, excluded: ["close-grip-bench", "dip"] })),
    ).toBe(true);
    expect(none(generatePlan({ ...input, experience: "beginner" }))).toBe(true);
    // Never a fourth heavy press.
    for (const focus of [["front_delts"], ["triceps"], ["chest"]] as Muscle[][])
      for (const d of generatePlan(
        profile(focus, { volume: "high", minutes: 120 }),
      ).days) {
        const heavy = d.slots.filter((s) =>
          ["horizontal_push", "vertical_push", "dip"].includes(
            pattern(s.exerciseId),
          ),
        );
        if (d.slots.some((s) => s.exerciseId === "close-grip-bench"))
          expect(heavy.length).toBeLessThanOrEqual(3);
      }
  });
});

describe("a higher level", () => {
  const focuses: Muscle[][] = [[], ["side_delts", "biceps"], ["back", "quads"]];
  const dated = [0, 1, 3, 4, 5].map((weekday, i) => ({
    weekday,
    minutes: [60, 35, 60, 45, 40][i],
  }));
  for (const splitStyle of ["focused", "flexible"] as const)
    it(`never gives a muscle fewer sets on ${splitStyle} weeks`, () => {
      for (const focus of focuses)
        for (const experience of ["intermediate", "advanced"] as const)
          for (const week of [
            { days: 3, minutes: 30 },
            { days: 3, minutes: 45 },
            { days: 4, minutes: 60 },
            { days: 5, schedule: dated },
          ]) {
            const weeks = volumeLevels.map((volume) =>
              generatePlan(
                profile(focus, { splitStyle, experience, volume, ...week }),
              ),
            );
            for (const m of muscles) {
              const [lean, standard, high] = weeks.map((x) => sets(x.days, m));
              expect(standard).toBeGreaterThanOrEqual(lean);
              expect(high).toBeGreaterThanOrEqual(standard);
            }
          }
    }, 30_000);
});

describe("volumeOptions", () => {
  it("compares the levels without touching the profile", () => {
    const input = owner();
    const before = structuredClone(input);
    const options = volumeOptions(input);
    expect(input).toEqual(before);
    expect(options.map((x) => x.level)).toEqual(["lean", "standard", "high"]);
    expect(options.filter((x) => x.isDefault).map((x) => x.level)).toEqual([
      "standard",
    ]);
    const [lean, standard, high] = options;
    expect(lean.sets).toBeLessThan(standard.sets);
    expect(standard.sets).toBeLessThan(high.sets);
    expect(standard).toMatchObject({ fits: true, extraMinutes: 0, short: [] });
    expect(high.fits).toBe(false);
    expect(high.planned).toBeLessThan(high.sets);
    for (const x of options)
      expect(x.longestDay).toBe(Math.max(...x.dayMinutes));
  });

  it("names minutes that really are enough", () => {
    const input = owner();
    const { extraMinutes } = volumeOption(input, "high");
    expect(extraMinutes).toBeGreaterThan(0);
    const at = (extra: number) =>
      volumeOption({ ...input, minutes: input.minutes + extra }, "high").fits;
    expect(at(extraMinutes!)).toBe(true);
    expect(at(extraMinutes! - 5)).toBe(false);
  });

  it("extends every weekday and says when longer workouts cannot help", () => {
    const dated = owner({
      schedule: [0, 1, 3, 4].map((weekday) => ({ weekday, minutes: 60 })),
    });
    expect(volumeOption(dated, "high").extraMinutes).toBeGreaterThan(0);
    const two = volumeOption(owner({ days: 2, minutes: 45 }), "high");
    expect(two).toMatchObject({ fits: false, extraMinutes: null });
  });

  it("says in the plan what falls short and what would fix it", () => {
    const plan = generatePlan(owner({ volume: "high" }));
    const text = plan.warnings.join(" ");
    const { short } = volumeOption(owner(), "high");
    for (const x of short)
      expect(text).toContain(`${x.planned} of ${x.target}`);
    const { extraMinutes } = volumeOption(owner(), "high");
    expect(text).toContain(
      `About ${extraMinutes} more min per workout would fit them all. You can also try another training day or the standard volume level, or keep this plan.`,
    );
    const full = generatePlan(owner({ volume: "high", days: 6, minutes: 45 }));
    expect(full.warnings.join(" ")).not.toContain("another training day");
  });

  it("does not suggest more time when time is not the problem", () => {
    // One loadable quad exercise and one leg day hold six sets, however long.
    const home = owner({ equipment: ["dumbbell"], minutes: 90 });
    const option = volumeOption(home, "standard");
    expect(option.extraMinutes).toBeNull();
    expect(option.short.find((x) => x.muscle === "quads")?.cause).toBe(
      "exercises",
    );
    const text = generatePlan(home).warnings.join(" ");
    expect(text).toContain("than your equipment allows");
    expect(text).not.toMatch(/more min per|Longer workouts/);

    // Thirty quad sets need more leg days than this week has.
    const many = profile(["quads"], {
      volume: "high",
      minutes: 120,
      days: 3,
      recent: { quads: 30 },
    });
    const days = volumeOption(many, "high");
    expect(days.extraMinutes).toBeNull();
    expect(days.short.find((x) => x.muscle === "quads")?.cause).toBe("days");
    expect(generatePlan(many).warnings.join(" ")).toContain(
      "Quads are limited by the days that suit them, not by time.",
    );
  });

  it("says when an edit left sets out that would fit", () => {
    const plan = generatePlan(owner({ minutes: 75 }));
    const [first, ...rest] = plan.days;
    const cut = {
      ...plan,
      days: [{ ...first, slots: first.slots.slice(1) }, ...rest],
    };
    expect(planWarnings(cut).join(" ")).toContain("They fit in your time");
  });

  it("marks muscles that no level changes", () => {
    const recent = { chest: 12, side_delts: 16, calves: 10 };
    const options = volumeOptions(owner({ minutes: 75, recent }));
    for (const x of options)
      expect(x.fixedByRecent).toEqual(["chest", "side_delts", "calves"]);
    expect(volumeOption(owner(), "high").fixedByRecent).toEqual([]);
    const some = generatePlan(owner({ minutes: 75, recent }));
    expect(some.reasons.join(" ")).toContain(
      "except for chest, side delts and calves, which follow your recent training",
    );
    const all = generatePlan(
      owner({
        minutes: 75,
        recent: Object.fromEntries(muscles.map((m) => [m, 10])),
      }),
    );
    expect(all.reasons.join(" ")).toContain(
      "your recent training, so the volume level does not change them",
    );
  });

  it("gives the same answers whatever was asked before", () => {
    const first = volumeOptions(owner({ days: 5, minutes: 45 }));
    const plan = generatePlan(owner({ days: 5, minutes: 45 }));
    // Editing a plan must not reach the remembered week.
    plan.days[0].slots[0].sets = 1;
    plan.days[1].slots.pop();
    volumeOptions(owner({ days: 3, minutes: 90 }));
    expect(volumeOptions(owner({ days: 5, minutes: 45 }))).toEqual(first);
  });
});

/** Train whole weeks as planned, with the same feedback everywhere. */
function train(
  state: State,
  weeks: number,
  log: (entry: Entry, day: string) => Entry["sets"] = (e) =>
    e.sets.map(() => ({ kg: 20, reps: 12, rir: 2 })),
): State {
  const sessions = weeks * state.plan.days.length;
  for (let i = 0; i < sessions; i++) {
    const now = DAY * 2 * (state.history.length + 1);
    state = start(state, now);
    const active = state.active!;
    const trained = new Set(
      active.entries.map((e) => muscleOf(e.slot.exerciseId)),
    );
    state = finish(
      {
        ...state,
        active: {
          ...active,
          entries: active.entries.map((e) => ({
            ...e,
            sets: log(e, active.dayId),
          })),
          feedback: Object.fromEntries(
            [...trained].map((m) => [m, { workload: "easy" }]),
          ),
          recovery: Object.fromEntries([...trained].map((m) => [m, "early"])),
        },
      },
      now + 1,
    );
  }
  return state;
}

describe("weekly ceiling", () => {
  /** Two calf days, so ceiling and caps are easy to see. */
  const block = (each: number, volume?: Profile["volume"]) => {
    const plan = generatePlan(
      profile([], { volume: "high", minutes: 120, buildingPasses: 8 }),
    );
    const day = (id: string, ids: string[]): Day => ({
      id,
      name: id,
      slots: ids.map((exerciseId) => ({
        id: `${id}-${exerciseId}`,
        exerciseId,
        sets: each,
      })),
    });
    const { volume: _, ...rest } = plan.profile;
    return fresh(
      {
        ...plan,
        profile: {
          ...rest,
          days: 2,
          equipment: ["machine", "cable"],
          ...(volume && { volume }),
        },
        days: [
          day("A", ["leg-extension", "seated-leg-curl"]),
          day("B", ["leg-extension", "seated-leg-curl"]),
        ],
      },
      1,
    );
  };
  const about = (state: State) => {
    const { offers, holds } = reviewVolume(train(state, 3));
    return {
      offers: offers.filter((o) => o.delta === 1).map((o) => o.muscle),
      holds,
    };
  };

  it("offers a set below the upper range", () => {
    // Four each, twice a week: 8 for both muscles.
    expect(about(block(4, "high")).offers).toEqual(
      expect.arrayContaining(["quads"]),
    );
  });

  it("holds at the upper range and says why", () => {
    const state = train(block(5, "high"), 3);
    const full = structuredClone(state);
    // Ten sets of leg curls become 14, the top for hamstrings.
    for (const list of [full.plan.days, full.history.flatMap((s) => s)])
      for (const x of list)
        for (const slot of "slots" in x
          ? x.slots
          : x.entries.map((e) => e.slot))
          if (slot.exerciseId === "seated-leg-curl") slot.sets = 7;
    const { offers, holds } = reviewVolume(full);
    expect(offers.some((o) => o.muscle === "hamstrings" && o.delta === 1)).toBe(
      false,
    );
    expect(weeklyCeiling("hamstrings")).toBe(14);
    expect(holds.find((h) => h.muscle === "hamstrings")?.reason).toContain(
      "14 direct sets a week, at or above the top of the range",
    );
  });

  it("never passes the range or the day cap, however many are accepted", () => {
    let state = block(4, "high");
    for (let week = 0; week < 8; week++) {
      state = train(state, 1);
      for (const offer of reviewVolume(state).offers)
        if (canApply(state, offer)) state = decide(state, offer, true);
      for (const m of muscles) {
        expect(sets(state.plan.days, m)).toBeLessThanOrEqual(weeklyCeiling(m));
        for (const day of state.plan.days)
          expect(sets([day], m)).toBeLessThanOrEqual(
            dayCap(state.plan.profile),
          );
      }
    }
  });

  it("allows more back work across three days than two", () => {
    expect([weeklyCeiling("back", 2), weeklyCeiling("back", 3)]).toEqual([
      20, 25,
    ]);
  });

  it("leaves a focus room to grow past the usual range", () => {
    for (const m of muscles) {
      const usual = weeklyCeiling(m, 3);
      expect(weeklyCeiling(m, 3, true)).toBeGreaterThanOrEqual(usual);
      // Even High starts below where its focus stops.
      const start = targetSets(profile([m], { volume: "high" }), m);
      expect(start).toBeLessThan(
        ceilingOf(profile([m], { volume: "high" }), m, 3),
      );
    }
    const input = profile(["quads"], { volume: "high" });
    expect(ceilingOf(input, "quads", 2)).toBe(24);
    // Without room made elsewhere, the usual range applies.
    for (const changes of [{ keepOtherVolume: true }, { cutting: true }])
      expect(ceilingOf({ ...input, ...changes }, "quads", 2)).toBe(18);
    expect(ceilingOf(input, "chest", 2)).toBe(24);
  });
});

describe("recentFromHistory", () => {
  const plan = generatePlan(owner({ buildingPasses: 3 }));
  const begin = () => fresh(plan, 1);

  it("needs two completed weeks", () => {
    expect(recentFromHistory(begin())).toBeNull();
    expect(recentFromHistory(train(begin(), 1))).toBeNull();
    const two = train(begin(), 2);
    const found = recentFromHistory(two)!;
    expect(found.weeks).toBe(2);
    for (const m of muscles)
      expect(found.sets[m] ?? 0).toBe(sets(plan.days, m));
    // A week in progress changes nothing yet.
    const day = { ...two.plan, days: two.plan.days };
    const partly = finish(start({ ...two, plan: day }, DAY * 90), DAY * 90 + 1);
    expect(recentFromHistory(partly)).toEqual(found);
  });

  it("leaves out lighter weeks, skipped sets and single sides", () => {
    const three = train(begin(), 3);
    const deloaded = train(three, 1);
    expect(deloaded.blockComplete).toBe(true);
    expect(recentFromHistory(deloaded)).toEqual(recentFromHistory(three));

    // Two sets short on each lateral raise, and everything else done.
    const partial = recentFromHistory(
      train(begin(), 2, (e) =>
        e.sets.map((_, i) => {
          const raise = muscleOf(e.slot.exerciseId) === "side_delts";
          return raise && i === 0
            ? "skip"
            : {
                kg: 20,
                reps: 10,
                rir: 2,
                ...(raise && i === 1 && { partial: true }),
              };
        }),
      ),
    )!;
    const lifts = plan.days
      .flatMap((d) => d.slots)
      .filter((s) => muscleOf(s.exerciseId) === "side_delts");
    expect(partial.sets.side_delts).toBe(
      lifts.reduce((n, s) => n + s.sets - 2, 0),
    );
  });

  it("ignores weeks with much of the plan left undone", () => {
    const some = (share: number) =>
      recentFromHistory(
        train(begin(), 2, (e) =>
          e.sets.map((_, i) =>
            i < Math.ceil(e.sets.length * share)
              ? { kg: 20, reps: 10, rir: 2 }
              : "skip",
          ),
        ),
      );
    // One set of each lift is not what this person usually does.
    expect(some(0.1)).toBeNull();
    expect(some(0.5)).toBeNull();
    expect(some(1)).not.toBeNull();
  });

  it("ignores a week with a workout skipped outright", () => {
    const [first] = plan.days;
    const skipped = train(begin(), 2, (e, day) =>
      e.sets.map(() =>
        day === first.id ? "skip" : { kg: 20, reps: 10, rir: 2 },
      ),
    );
    expect(recentFromHistory(skipped)).toBeNull();
  });

  it("uses the last four weeks, across blocks, and feeds a new plan", () => {
    const old = train(begin(), 4);
    const again = train(nextBlock(old, DAY * 100), 2);
    const found = recentFromHistory(again)!;
    expect(found.weeks).toBe(4);
    const { recent, ...rest } = { ...plan.profile, recent: found.sets };
    const next = generatePlan({ ...rest, recent });
    expect(targetSets(next.profile, "chest")).toBe(found.sets.chest);
    for (const day of next.days)
      expect(dayMinutes(day)).toBeLessThanOrEqual(60);
  });
});
