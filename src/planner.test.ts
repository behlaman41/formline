import { describe, expect, it } from "vitest";
import {
  dayCap,
  MAX_SLOT_SETS,
  dayMinutes,
  defaultProfile,
  eligibleExercises,
  generatePlan,
  planWarnings,
  targetSets,
} from "./planner";
import { dayLimit, equipment, exercise, exercises, muscles } from "./model";
import { available, isCompound, mustPrecede } from "./movements";
import type { Day, Muscle, Plan, Priority, Profile } from "./model";

type Options = Partial<Omit<Profile, "priorities">> & {
  priorities?: Partial<Record<Muscle, Priority>>;
};
function profile({ priorities, ...rest }: Options = {}): Profile {
  // These cases check the layout at lean amounts. Other levels: volume.test.ts.
  const base: Profile = { ...defaultProfile(), volume: "lean" };
  return {
    ...base,
    ...rest,
    priorities: { ...base.priorities, ...priorities },
  };
}
const every = (value: Priority) =>
  Object.fromEntries(muscles.map((m) => [m, value])) as Record<
    Muscle,
    Priority
  >;
const sets = (plan: Plan, muscle?: Muscle) =>
  plan.days
    .flatMap((d) => d.slots)
    .filter((s) => !muscle || exercise(s.exerciseId).muscleGroup === muscle)
    .reduce((n, s) => n + s.sets, 0);
const exposures = (plan: Plan, muscle: Muscle) =>
  plan.days.filter((d) =>
    d.slots.some((s) => exercise(s.exerciseId).muscleGroup === muscle),
  ).length;
const week = (plan: Plan) => plan.days.reduce((n, d) => n + dayMinutes(d), 0);
const day = (...slots: [string, number][]): Day => ({
  id: "d",
  name: "Test",
  slots: slots.map(([exerciseId, n], i) => ({
    id: `s${i}`,
    exerciseId,
    sets: n,
  })),
});

/** Rules every generated plan must obey, whatever the input. */
function sound(plan: Plan) {
  const { profile: p } = plan;
  const ids = plan.days.flatMap((d) => [d.id, ...d.slots.map((s) => s.id)]);
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(plan.days.map((d) => d.name)).size).toBe(plan.days.length);
  expect(plan.days.length).toBeLessThanOrEqual(p.days);
  for (const d of plan.days) {
    expect(d.slots.length).toBeGreaterThan(0);
    expect(dayMinutes(d)).toBeLessThanOrEqual(dayLimit(plan, d));
    const lifts = d.slots.map((s) => s.exerciseId);
    // A main lift opens whenever the day has one, and nothing tires it first.
    if (lifts.some(isCompound)) expect(isCompound(lifts[0])).toBe(true);
    lifts.forEach((early, i) =>
      expect(lifts.slice(i).some((late) => mustPrecede(late, early))).toBe(
        false,
      ),
    );
    expect(new Set(d.slots.map((s) => s.exerciseId)).size).toBe(d.slots.length);
    for (const s of d.slots) {
      const item = exercise(s.exerciseId);
      expect(Number.isInteger(s.sets) && s.sets > 0).toBe(true);
      expect(s.sets).toBeLessThanOrEqual(MAX_SLOT_SETS);
      expect(available(p, item.id)).toBe(true);
      expect(p.priorities[item.muscleGroup]).not.toBe("off");
    }
  }
  for (const m of muscles) {
    const planned = sets(plan, m);
    const target = targetSets(p, m);
    expect(planned).toBeLessThanOrEqual(target);
    if (planned < target)
      expect(plan.warnings.join(" ")).toContain(m.replaceAll("_", " "));
    for (const d of plan.days)
      expect(sets({ ...plan, days: [d] }, m)).toBeLessThanOrEqual(
        dayCap(plan.profile),
      );
  }
  // Focus muscles may repeat anywhere, but a named split keeps the rest apart.
  const split = plan.reasons[0]?.match(/^(Upper\/lower|Push\/pull\/legs) /);
  if (split) {
    const mixed = plan.days.filter((d) => {
      const trains = (group: Muscle[]) =>
        d.slots.some((s) => {
          const m = exercise(s.exerciseId).muscleGroup;
          return group.includes(m) && p.priorities[m] !== "emphasize";
        });
      return (
        trains(["chest", "back"]) && trains(["quads", "hamstrings", "glutes"])
      );
    });
    expect(mixed.length).toBeLessThanOrEqual(
      split[1] === "Upper/lower" ? plan.days.length % 2 : 0,
    );
  }
  expect(plan.warnings).toEqual(planWarnings(plan));
  expect([...plan.reasons, ...plan.warnings].join(" ")).not.toMatch(
    /undefined|NaN|_|Infinity/,
  );
}

const SPECIAL = profile({
  goal: "specialize",
  priorities: {
    side_delts: "emphasize",
    biceps: "emphasize",
    chest: "maintain",
    back: "maintain",
    quads: "maintain",
    hamstrings: "maintain",
    calves: "maintain",
  },
});

describe("defaults", () => {
  it("is balanced, 4 × 60, with everything defined", () => {
    const p = defaultProfile();
    expect(p).toMatchObject({
      goal: "balanced",
      cutting: false,
      experience: "intermediate",
      days: 4,
      minutes: 60,
      rir: 2,
      buildingPasses: 4,
      excluded: [],
      recent: {},
    });
    expect([...p.equipment].sort()).toEqual([...equipment].sort());
    expect(Object.keys(p.priorities).sort()).toEqual([...muscles].sort());
  });
  it("returns independent copies", () => {
    defaultProfile().equipment.pop();
    defaultProfile().priorities.chest = "off";
    expect(defaultProfile().equipment).toHaveLength(equipment.length);
    expect(defaultProfile().priorities.chest).toBe("grow");
  });
});

describe("time", () => {
  it("counts warm-up, changeovers, rest and both sides", () => {
    expect(dayMinutes(day(["barbell-bench-press", 3]))).toBe(5 + 1 + 9);
    expect(dayMinutes(day(["cable-curl", 3]))).toBe(5 + 1 + 6);
    expect(dayMinutes(day(["dumbbell-row", 3]))).toBe(5 + 1 + 12);
    expect(dayMinutes(day(["cable-lateral-raise", 3]))).toBe(5 + 1 + 9);
  });
  it("gives no time to empty or invalid work", () => {
    expect(dayMinutes(day())).toBe(0);
    expect(dayMinutes(day(["cable-curl", 0], ["cable-curl", NaN]))).toBe(0);
    expect(dayMinutes(day(["gone", 2]))).toBe(10);
  });
});

describe("contrasting goals at 4 × 60", () => {
  const balanced = generatePlan(profile());
  const special = generatePlan(SPECIAL);
  const maintain = generatePlan(profile({ goal: "maintain" }));
  const cut = generatePlan(profile({ cutting: true }));

  it("fits full balanced work, twice per muscle", () => {
    sound(balanced);
    expect(balanced.days).toHaveLength(4);
    expect(balanced.warnings).toEqual([]);
    expect(sets(balanced)).toBe(66);
    expect(week(balanced)).toBeLessThanOrEqual(240);
    for (const m of muscles.filter(
      (x) => balanced.profile.priorities[x] === "grow",
    ))
      expect(exposures(balanced, m)).toBe(2);
    for (const d of balanced.days)
      expect(60 - dayMinutes(d)).toBeGreaterThanOrEqual(5);
  });
  it("shifts work to focus muscles behind a main lift", () => {
    sound(special);
    expect(special.warnings).toEqual([]);
    for (const m of ["side_delts", "biceps"] as Muscle[]) {
      expect(sets(special, m)).toBeGreaterThan(sets(balanced, m));
      expect(exposures(special, m)).toBeGreaterThan(exposures(balanced, m));
    }
    expect(sets(special, "chest")).toBeLessThan(sets(balanced, "chest"));
    for (const d of special.days) {
      expect(isCompound(d.slots[0].exerciseId)).toBe(true);
      // At least one focus lift comes straight after the opener.
      expect(["side_delts", "biceps"]).toContain(
        exercise(d.slots[1].exerciseId).muscleGroup,
      );
    }
    expect(special.reasons.join(" ")).not.toContain("first in the workout");
    expect(special.name).toBe("Side delts + biceps focus");
    expect(special.reasons.join(" ")).toContain("Side delts and biceps get");
  });
  it("maintains with less work and leaves days free", () => {
    sound(maintain);
    expect(maintain.warnings.join(" ")).not.toMatch(/Below|No /);
    expect(week(maintain)).toBeLessThan(week(balanced));
    expect(maintain.days.length).toBeLessThan(4);
    expect(maintain.reasons.join(" ")).toMatch(/can stay free/);
  });
  it("starts a cut like a balanced week and explains steady sets", () => {
    expect(cut.days).toEqual(balanced.days);
    expect(cut.reasons.join(" ")).toContain("Sets hold steady during your cut");
    expect(cut.name).toMatch(/cut/);
  });
  it("uses a bigger share for a focus when goal is specialize", () => {
    const priorities = { chest: "emphasize" } as const;
    const mild = generatePlan(profile({ priorities }));
    const strong = generatePlan(profile({ priorities, goal: "specialize" }));
    expect(sets(mild, "chest")).toBeGreaterThan(sets(balanced, "chest"));
    expect(sets(strong, "chest")).toBeGreaterThan(sets(mild, "chest"));
    expect(sets(strong, "quads")).toBeLessThan(sets(mild, "quads"));
    // Back is already at its minimum of 10, so a focus takes nothing from it.
    expect(sets(strong, "back")).toBe(sets(mild, "back"));
  });
});

describe("starting sets", () => {
  it("prefers recent work and never adds to it in a cut", () => {
    const recent = { chest: 7, back: 14 };
    expect(targetSets(profile({ recent }), "chest")).toBe(7);
    expect(targetSets(profile({ recent }), "back")).toBe(14);
    const priorities = { chest: "emphasize" } as const;
    expect(targetSets(profile({ recent, priorities }), "chest")).toBe(9);
    expect(
      targetSets(profile({ recent, priorities, cutting: true }), "chest"),
    ).toBe(7);
    const plan = generatePlan(profile({ recent }));
    sound(plan);
    expect(sets(plan, "chest")).toBe(7);
  });
  it("eases into a muscle with no recent work", () => {
    expect(targetSets(profile({ recent: { chest: 0 } }), "chest")).toBe(5);
  });
  it("ignores impossible recent values", () => {
    for (const chest of [NaN, -3, Infinity])
      expect(targetSets(profile({ recent: { chest } }), "chest")).toBe(10);
  });
  it("maintains no more than recent work, and off is always zero", () => {
    const recent = { chest: 2, back: 20 };
    const p = profile({ recent, goal: "maintain" });
    expect(targetSets(p, "chest")).toBe(2);
    expect(targetSets(p, "back")).toBe(5);
    expect(targetSets(profile({ recent: { abs: 9 } }), "abs")).toBe(0);
  });
  it("scales with experience", () => {
    const total = (experience: Profile["experience"]) =>
      sets(generatePlan(profile({ experience })));
    expect(total("beginner")).toBeLessThan(total("intermediate"));
    expect(total("advanced")).toBeGreaterThan(total("intermediate"));
  });
});

describe("exercise choice", () => {
  it("filters by equipment, exclusions and muscle", () => {
    const p = profile({ equipment: ["dumbbell"], excluded: ["dumbbell-row"] });
    expect(eligibleExercises(p, "back").map((x) => x.id)).toEqual([
      "dumbbell-pullover",
    ]);
    expect(eligibleExercises(p, "quads").map((x) => x.id)).toEqual([
      "goblet-squat",
    ]);
    expect(eligibleExercises(profile())).toHaveLength(exercises.length);
  });
  it("starts beginners on stable movements without hiding others", () => {
    const p = profile({ experience: "beginner" });
    const quads = eligibleExercises(p, "quads").map((x) => x.id);
    expect(quads[0]).toBe("leg-press");
    expect(quads).toContain("back-squat");
  });
  it("suggests one-sided work later when sessions are short", () => {
    const list = eligibleExercises(profile({ minutes: 30 }), "side_delts");
    expect(list.at(-1)?.id).toBe("cable-lateral-raise");
  });
  it("prescribes nothing without compatible movements", () => {
    const none = generatePlan(profile({ equipment: [] }));
    expect(none.days).toEqual([]);
    expect(none.reasons).toEqual([]);
    expect(none.warnings.join(" ")).toContain(
      "No available exercise for chest",
    );
    const bodyweight = generatePlan(profile({ equipment: ["bodyweight"] }));
    sound(bodyweight);
    expect(sets(bodyweight, "biceps")).toBe(0);
    expect(sets(bodyweight, "back")).toBeGreaterThan(0);
  });
  it("prescribes nothing when every muscle is off", () => {
    const plan = generatePlan(profile({ priorities: every("off") }));
    expect(plan.days).toEqual([]);
    expect(plan.warnings.join(" ")).toContain("Pick at least one");
  });
});

describe("limits and trade-offs", () => {
  it("names every shortfall when time is far too short", () => {
    const plan = generatePlan(profile({ days: 2, minutes: 20 }));
    sound(plan);
    expect(plan.warnings.join(" ")).toMatch(
      /chest \d of 10.*About \d+ more min per workout would fit them all.*another training day/,
    );
  });
  it("protects the focus first when time is short", () => {
    const priorities = { biceps: "emphasize" } as const;
    const plan = generatePlan(profile({ days: 2, minutes: 40, priorities }));
    sound(plan);
    expect(sets(plan, "biceps")).toBe(targetSets(plan.profile, "biceps"));
  });
  it("uses every day before asking for another one", () => {
    const plan = generatePlan(
      profile({
        experience: "advanced",
        days: 4,
        minutes: 20,
        priorities: {
          ...every("grow"),
          side_delts: "off",
          front_delts: "off",
          hamstrings: "off",
          abs: "off",
          triceps: "maintain",
          glutes: "maintain",
          calves: "maintain",
          traps: "maintain",
        },
        recent: {
          back: 17,
          rear_delts: 5,
          biceps: 9,
          triceps: 7,
          glutes: 7,
          calves: 13,
          traps: 10,
          forearms: 11,
        },
      }),
    );
    sound(plan);
    expect(plan.warnings.join(" ")).toContain("another training day");
    expect(plan.days).toHaveLength(4);
    expect(plan.reasons.join(" ")).not.toContain("can stay free");
  });
  it("fills spare time on any day before reporting a shortfall", () => {
    const plan = generatePlan(
      profile({
        days: 2,
        minutes: 45,
        equipment: ["barbell", "machine"],
        priorities: {
          ...every("grow"),
          chest: "maintain",
          back: "maintain",
          glutes: "maintain",
          abs: "maintain",
          quads: "off",
          hamstrings: "off",
        },
      }),
    );
    sound(plan);
    expect(sets(plan, "biceps")).toBeLessThan(
      targetSets(plan.profile, "biceps"),
    );
    // Two more isolation sets take five minutes with the changeover.
    for (const d of plan.days) expect(dayMinutes(d)).toBeGreaterThan(40);
  });
  it("does not stretch one muscle over empty days", () => {
    const plan = generatePlan(
      profile({ days: 6, priorities: { ...every("off"), biceps: "grow" } }),
    );
    sound(plan);
    expect(plan.days).toHaveLength(2);
    expect(plan.reasons.join(" ")).toContain("4 days can stay free");
  });
  it("caps extreme recent work and says so", () => {
    const plan = generatePlan(profile({ recent: { chest: 500 } }));
    sound(plan);
    expect(plan.warnings.join(" ")).toMatch(/chest \d+ of 500/);
  });
  it("clamps unsupported availability and explains it", () => {
    const plan = generatePlan(profile({ days: 9, minutes: 5 }));
    sound(plan);
    expect(plan.profile).toMatchObject({ days: 6, minutes: 20 });
    expect(plan.reasons[0]).toContain("supports 2–6 days");
    expect(generatePlan(profile({ days: NaN })).profile.days).toBe(4);
  });
  it("flags unfocused, overfocused and early specialization", () => {
    const text = (o: Options) => generatePlan(profile(o)).warnings.join(" ");
    expect(text({ goal: "specialize" })).toContain("Choose one to three");
    expect(text({ priorities: every("emphasize") })).toContain(
      "none gets much",
    );
    expect(
      text({
        experience: "beginner",
        priorities: { chest: "emphasize", back: "emphasize" },
      }),
    ).toContain("first plan");
  });
});

describe("warnings after edits", () => {
  const plan = generatePlan(profile());
  const edit = (days: Day[]) => planWarnings({ ...plan, days }).join(" ");
  it("reports time, missing work and crowding", () => {
    const [first, ...rest] = plan.days;
    const big = first.slots.map((s, i) => (i ? s : { ...s, sets: 12 }));
    const text = edit([{ ...first, slots: big }, ...rest]);
    expect(text).toMatch(/Upper A takes about \d+ min, \d+ over/);
    expect(text).toContain("Consider a second exercise");
    expect(text).toContain("chest sets");
    expect(edit(plan.days.slice(1))).toMatch(/chest 5 of 10/);
    expect(
      edit([...plan.days, { id: "x", name: "Extra", slots: [] }]),
    ).toContain("Extra has no exercises yet");
  });
  it("respects but flags off-plan, unavailable and invalid slots", () => {
    const add = (id: string, n = 2) => [...plan.days, day([id, n])];
    expect(edit(add("barbell-shrug"))).toContain("direct work for traps");
    expect(edit(add("gone"))).toContain("unknown exercise");
    expect(edit(add("cable-curl", 0))).toContain("at least one whole set");
    const limited = {
      ...plan,
      profile: profile({ equipment: ["machine"], excluded: ["leg-press"] }),
    };
    const text = planWarnings(limited).join(" ");
    expect(text).toContain("Barbell Bench Press needs barbell equipment");
    expect(text).toContain("Leg Press is on your avoid list");
  });
});

describe("all supported availability", () => {
  const goals: Record<string, Options> = {
    balanced: {},
    special: SPECIAL,
    maintain: { goal: "maintain" },
    cut: { cutting: true, recent: { chest: 12, quads: 4 } },
    everything: { priorities: every("grow") },
  };
  for (const [name, options] of Object.entries(goals))
    it(`stays sound for ${name}`, () => {
      for (const days of [2, 3, 4, 5, 6])
        for (const minutes of [20, 45, 60, 90, 120])
          sound(generatePlan(profile({ ...options, days, minutes })));
    });

  it("stays sound, deterministic and pure for varied inputs", () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const pick = <T>(items: readonly T[]) => items[random(items.length)];
    for (let i = 0; i < 250; i++) {
      const input = profile({
        goal: pick(["balanced", "specialize", "maintain"]),
        cutting: random(2) === 0,
        experience: pick(["beginner", "intermediate", "advanced"]),
        days: 2 + random(5),
        minutes: 20 + random(101),
        equipment: equipment.filter(() => random(3) > 0),
        excluded: exercises.filter(() => random(5) === 0).map((x) => x.id),
        priorities: Object.fromEntries(
          muscles.map((m) => [
            m,
            pick(["emphasize", "grow", "maintain", "off"]),
          ]),
        ),
        recent: Object.fromEntries(
          muscles.filter(() => random(3) === 0).map((m) => [m, random(30)]),
        ),
      });
      const before = structuredClone(input);
      const plan = generatePlan(input);
      sound(plan);
      expect(input).toEqual(before);
      expect(generatePlan(input)).toEqual(plan);
    }
  }, 60_000);
});

describe("limited equipment", () => {
  const ids = (plan: Plan) =>
    plan.days.flatMap((d) => d.slots.map((s) => s.exerciseId));

  it("trains legs with dumbbells only in 2 × 30, with an exclusion", () => {
    const plan = generatePlan(
      profile({
        days: 2,
        minutes: 30,
        equipment: ["dumbbell"],
        excluded: ["dumbbell-bench-press"],
      }),
    );
    sound(plan);
    expect(ids(plan)).toContain("goblet-squat");
    expect(ids(plan)).toContain("db-romanian-deadlift");
    expect(ids(plan)).not.toContain("dumbbell-bench-press");
    expect(plan.warnings.join(" ")).not.toContain("No available exercise");
    expect(plan.days.map((d) => d.name)).toEqual([
      "Full body A",
      "Full body B",
    ]);
  });
  it("fits the whole balanced week with dumbbells only at 4 × 60", () => {
    const plan = generatePlan(profile({ equipment: ["dumbbell"] }));
    sound(plan);
    expect(sets(plan)).toBe(66);
    expect(plan.warnings).toEqual([]);
  });
  it("covers major groups without equipment and names what it cannot", () => {
    const plan = generatePlan(
      profile({
        equipment: ["bodyweight"],
        excluded: ["pull-up", "dip"],
        priorities: { glutes: "grow" },
      }),
    );
    sound(plan);
    for (const m of [
      "chest",
      "quads",
      "hamstrings",
      "glutes",
      "calves",
    ] as const)
      expect(sets(plan, m)).toBe(targetSets(plan.profile, m));
    expect(plan.warnings.join(" ")).toContain(
      "No available exercise for back, side delts, biceps and triceps",
    );
    expect(plan.reasons[0]).toMatch(/^Upper\/lower over/);
    expect(plan.reasons.join(" ")).toContain("5 of your 9 growth muscles");
  });
  it("prefers loadable leg work, then falls back when it is excluded", () => {
    const equipment: Profile["equipment"] = ["dumbbell", "bodyweight"];
    const loaded = ids(generatePlan(profile({ equipment })));
    expect(loaded).toContain("goblet-squat");
    expect(loaded).not.toContain("bodyweight-squat");
    expect(loaded).not.toContain("bodyweight-calf-raise");
    const fallback = generatePlan(
      profile({ equipment, excluded: ["goblet-squat"] }),
    );
    sound(fallback);
    expect(ids(fallback)).toContain("bodyweight-squat");
  });
  it("never calls arm, shoulder and calf work a lower day", () => {
    const plan = generatePlan(
      profile({
        equipment: ["dumbbell"],
        excluded: ["goblet-squat", "db-romanian-deadlift"],
      }),
    );
    sound(plan);
    expect(plan.warnings.join(" ")).toContain(
      "No available exercise for quads and hamstrings",
    );
    expect(plan.days.map((d) => d.name).join(" ")).not.toMatch(/Lower|Full/);
    expect(plan.days.map((d) => d.name).join(" ")).toContain("calves");
    expect(plan.reasons.join(" ")).not.toMatch(/lower|full body/i);
  });
  it("names very sparse days by their muscles", () => {
    const tiny = generatePlan(profile({ days: 2, minutes: 20 }));
    expect(tiny.days.map((d) => d.name)).toEqual([
      "Chest + quads",
      "Back + hamstrings",
    ]);
    expect(tiny.reasons.join(" ")).toContain("4 of your 8 growth muscles");
    expect(tiny.reasons[0]).toMatch(/^A mixed week over 2 days/);
  });
  it("times the added movements", () => {
    expect(dayMinutes(day(["goblet-squat", 3]))).toBe(15);
    expect(dayMinutes(day(["push-up", 3]))).toBe(15);
    expect(dayMinutes(day(["bodyweight-calf-raise", 3]))).toBe(12);
  });
  it("keeps additions out of the default full-gym week", () => {
    const plan = generatePlan(profile());
    const added = exercises.slice(68).map((x) => x.id as string);
    expect(added).toHaveLength(8);
    expect(ids(plan).filter((id) => added.includes(id))).toEqual([]);
    expect(plan.days.map((d) => d.name)).toEqual([
      "Upper A",
      "Lower + arms A",
      "Upper B",
      "Lower + arms B",
    ]);
  });
});

describe("cut explanation", () => {
  const text = (o: Options) => generatePlan(profile(o)).reasons.join(" ");
  it("mentions extra sets only when they are allowed", () => {
    const allowed = text({ cutting: true, allowCutAdditions: true });
    expect(allowed).toContain("you approve each one");
    expect(allowed).not.toContain("Sets hold steady");
    for (const o of [
      { cutting: true },
      { cutting: true, allowCutAdditions: false },
      { cutting: true, allowCutAdditions: true, goal: "maintain" },
    ] as Options[])
      expect(text(o)).toContain("Sets hold steady during your cut");
    expect(text({ allowCutAdditions: true })).not.toContain("your cut");
  });
});
