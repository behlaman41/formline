import { describe, expect, it } from "vitest";
import { accessories, exercise, muscles } from "./model";
import type { Day, Equipment, Muscle, Plan, Priority, Profile } from "./model";
import { available, isCompound, mustPrecede, pattern } from "./movements";
import { arrange } from "./planning/focused";
import {
  dayCap,
  MAX_SLOT_SETS,
  dayMinutes,
  defaultProfile,
  generatePlan,
  planWarnings,
  targetSets,
} from "./planner";

const MON_TUE_THU_FRI = [0, 1, 3, 4];
const dates = (weekdays: number[], ...minutes: number[]) =>
  weekdays.map((weekday, i) => ({
    weekday,
    minutes: minutes[i] ?? minutes[0] ?? 60,
  }));
function profile(
  emphasized: Muscle[] = [],
  changes: Partial<Profile> = {},
  others?: Priority,
): Profile {
  // These cases check the layout at lean amounts. Other levels: volume.test.ts.
  const base: Profile = { ...defaultProfile(), volume: "lean" };
  const priorities = { ...base.priorities };
  if (others) for (const m of muscles) priorities[m] = others;
  for (const m of emphasized) priorities[m] = "emphasize";
  return {
    ...base,
    accessories: [...accessories],
    goal: emphasized.length ? "specialize" : "balanced",
    splitStyle: "focused",
    priorities,
    ...changes,
    ...(changes.schedule && { days: changes.schedule.length }),
  };
}
const muscleOf = (id: string) => exercise(id).muscleGroup;
const ids = (day: Day) => day.slots.map((s) => s.exerciseId);
const trained = (day: Day) => new Set(ids(day).map(muscleOf));
const sets = (days: Day[], m: Muscle) =>
  days
    .flatMap((d) => d.slots)
    .filter((s) => muscleOf(s.exerciseId) === m)
    .reduce((n, s) => n + s.sets, 0);
const count = (day: Day, kind: string) =>
  ids(day).filter((id) => pattern(id) === kind).length;

/** Rules that hold for every focused week, however tight. */
function expectSound(plan: Plan, input: Profile) {
  plan.days.forEach((day, i) => {
    const limit = plan.profile.schedule?.[i]?.minutes ?? plan.profile.minutes;
    expect(dayMinutes(day)).toBeLessThanOrEqual(limit);
    expect(day.slots.length).toBeGreaterThan(0);
    expect(new Set(ids(day)).size).toBe(day.slots.length);
    for (const kind of ["lateral_raise", "elbow_flexion", "calf_raise"])
      expect(count(day, kind)).toBeLessThanOrEqual(1);
    for (const slot of day.slots) {
      expect(available(input, slot.exerciseId)).toBe(true);
      expect(slot.sets).toBeGreaterThan(0);
      expect(slot.sets).toBeLessThanOrEqual(MAX_SLOT_SETS);
    }
    for (const m of muscles)
      expect(sets([day], m)).toBeLessThanOrEqual(dayCap(plan.profile));
    ids(day).forEach((id, at) => {
      for (const later of ids(day).slice(at + 1))
        expect(mustPrecede(later, id)).toBe(false);
    });
    if (ids(day).some(isCompound)) expect(isCompound(ids(day)[0])).toBe(true);
  });
  for (const m of muscles)
    expect(sets(plan.days, m)).toBeLessThanOrEqual(targetSets(input, m));
  const short = muscles.filter(
    (m) => sets(plan.days, m) < targetSets(input, m),
  );
  if (short.length)
    expect(plan.warnings.join()).toMatch(
      /Below your starting sets|No available exercise/,
    );
  expect(plan.warnings).toEqual(planWarnings(plan));
}

describe("the requested four-day week", () => {
  for (const focus of [
    ["side_delts", "calves"],
    ["side_delts", "calves", "biceps"],
  ] as Muscle[][])
    it(`keeps each day to one job for ${focus.join(", ")}`, () => {
      const input = profile(focus, { schedule: dates(MON_TUE_THU_FRI) });
      const plan = generatePlan(input);
      expectSound(plan, input);
      expect(plan.days).toHaveLength(4);

      const monday = plan.days[0];
      expect(monday.name).toBe("Push");
      expect(ids(monday).map(muscleOf)).toEqual([
        "chest",
        "chest",
        "chest",
        "triceps",
        "triceps",
        "side_delts",
      ]);
      expect(ids(monday)[0]).toMatch(/^incline/);
      expect(ids(monday).slice(0, 3).map(pattern)).toEqual([
        "horizontal_push",
        "horizontal_push",
        "fly",
      ]);

      const pull = plan.days.find((d) => trained(d).has("back"))!;
      expect(trained(pull).has("biceps")).toBe(true);
      expect(trained(pull).has("chest")).toBe(false);
      expect(trained(pull).has("triceps")).toBe(false);
      expect(ids(pull).slice(0, 2).map(pattern)).toEqual([
        "vertical_pull",
        "row",
      ]);
      const legs = plan.days.find((d) => trained(d).has("quads"))!;
      expect(legs.name).toBe("Legs");
      expect([...trained(legs)]).toEqual(["quads", "hamstrings", "calves"]);

      for (const m of muscles)
        expect(sets(plan.days, m)).toBe(targetSets(input, m));
      for (const m of focus)
        expect(
          plan.days.filter((d) => trained(d).has(m)).length,
        ).toBeGreaterThan(1);
      for (const day of plan.days)
        expect(trained(day).size).toBeLessThanOrEqual(4);
      // Back keeps ten sets, so the extra day is a second pull with focus work.
      const pulls = plan.days.filter((d) => trained(d).has("back"));
      expect(pulls.map((d) => sets([d], "back"))).toEqual([5, 5]);
      for (const day of pulls)
        expect(focus.some((m) => trained(day).has(m))).toBe(true);
    });

  it("puts the extra day after the main ones when dates allow", () => {
    const plan = generatePlan(
      profile(["side_delts", "calves"], { schedule: dates(MON_TUE_THU_FRI) }),
    );
    expect(plan.days.map((d) => d.name)).toEqual([
      "Push",
      "Pull + calves",
      "Legs",
      "Pull + shoulders",
    ]);
  });

  it("gives reasons that match the days", () => {
    const plan = generatePlan(
      profile(["side_delts", "calves"], { schedule: dates(MON_TUE_THU_FRI) }),
    );
    const text = plan.reasons.join(" ");
    expect(text).toContain("Mon Push");
    expect(text).toContain("Side delts and calves get 24 of 67 sets.");
    expect(text).toContain("Side delts sets by day: 6 on Mon and 6 on Fri.");
    expect(text).toContain("Every day opens with a main lift");
    expect(text).not.toMatch(/upper\/lower|full body|mixed week/i);
  });
});

describe("focused weeks", () => {
  it("uses push, pull and legs for three days", () => {
    const plan = generatePlan(profile(["side_delts"], { days: 3 }));
    expect(plan.days.map((d) => d.name).sort()).toEqual([
      "Legs",
      "Pull + shoulders",
      "Push",
    ]);
  });

  it("keeps all balanced volume in four to six days", () => {
    for (const days of [4, 5, 6]) {
      const input = profile([], { days });
      const plan = generatePlan(input);
      expectSound(plan, input);
      for (const m of muscles)
        expect(sets(plan.days, m)).toBe(targetSets(input, m));
      expect(plan.days).toHaveLength(days);
    }
  });

  it("gives maintenance its spare days back", () => {
    const plan = generatePlan(
      profile([], { goal: "maintain", schedule: dates([0, 1, 2, 3, 4]) }),
    );
    expect(plan.days.map((d) => d.name).sort()).toEqual([
      "Legs",
      "Pull",
      "Push",
    ]);
    expect(plan.profile.schedule).toHaveLength(3);
    expect(plan.reasons.join(" ")).toContain("can stay free");
  });

  it("says what a two-day week gives up", () => {
    const input = profile(["side_delts", "calves"], { days: 2 });
    const plan = generatePlan(input);
    expectSound(plan, input);
    expect(plan.warnings.join(" ")).toContain("Two days can’t give");
    expect(plan.warnings.join(" ")).toContain("Below your starting sets");
  });

  it("does not drop a main muscle from a short week without need", () => {
    const input = profile(["side_delts", "calves"], { days: 3, minutes: 30 });
    const plan = generatePlan(input);
    expectSound(plan, input);
    for (const m of ["chest", "back", "quads"] as Muscle[])
      expect(sets(plan.days, m)).toBeGreaterThan(0);
  });

  it("handles a single priority with nothing else", () => {
    for (const m of muscles) {
      const input = profile([m], {}, "off");
      const plan = generatePlan(input);
      expectSound(plan, input);
      expect(sets(plan.days, m)).toBe(targetSets(input, m));
      for (const day of plan.days) expect([...trained(day)]).toEqual([m]);
    }
  });

  it("only presses overhead when front delts are wanted", () => {
    const overhead = (plan: Plan) =>
      plan.days.some((d) => count(d, "vertical_push"));
    expect(overhead(generatePlan(profile(["side_delts"])))).toBe(false);
    expect(overhead(generatePlan(profile(["front_delts"])))).toBe(true);
  });

  it("explains an unavailable priority", () => {
    const input = profile(["calves"], {
      equipment: ["cable"],
      accessories: [],
    });
    const plan = generatePlan(input);
    expectSound(plan, input);
    expect(plan.reasons.join(" ")).toContain("does not meet that focus");
    expect(plan.warnings.join(" ")).toContain("No available exercise for");
  });

  it("returns an empty week when no muscle is chosen", () => {
    const plan = generatePlan(profile([], {}, "off"));
    expect(plan.days).toEqual([]);
    expect(plan.warnings.join(" ")).toContain("Pick at least one");
  });

  it("points out repeated work added by hand", () => {
    const plan = generatePlan(profile(["side_delts", "calves"]));
    const day = plan.days.find((d) => count(d, "lateral_raise"))!;
    const other = ["db-lateral-raise", "machine-lateral-raise"].find(
      (id) => !ids(day).includes(id),
    )!;
    day.slots.push({ id: "added", exerciseId: other, sets: 2 });
    expect(planWarnings(plan).join(" ")).toContain("2 lateral raise exercises");
    expect(
      planWarnings({
        ...plan,
        profile: { ...plan.profile, splitStyle: "flexible" },
      }).join(" "),
    ).not.toContain("lateral raise exercises");
  });

  describe("stays sound across goals, equipment, dates and limits", () => {
    const focuses: Muscle[][] = [
      [],
      ["chest"],
      ["back", "quads"],
      ["side_delts", "calves", "biceps"],
      ["forearms", "biceps"],
      ["triceps", "glutes", "abs"],
    ];
    const gyms: Partial<Profile>[] = [
      {},
      { equipment: ["dumbbell", "bodyweight"] as Equipment[], accessories: [] },
      { equipment: ["barbell"] as Equipment[], accessories: ["bench", "rack"] },
      { experience: "beginner", excluded: ["incline-dumbbell-press"] },
      { cutting: true, recent: { chest: 14, biceps: 3, calves: 0 } },
    ];
    const weeks: Partial<Profile>[] = [
      { days: 2, minutes: 20 },
      { days: 3, minutes: 45 },
      { days: 4, minutes: 60 },
      { schedule: dates([0, 1, 2, 4, 5], 60, 35, 60, 45, 40) },
      { schedule: dates([0, 1, 2, 3, 5, 6], 30, 75, 45, 60, 20, 90) },
    ];
    for (const focus of focuses)
      it(`with a focus on ${focus.join(", ") || "nothing"}`, () => {
        for (const gym of gyms)
          for (const week of weeks)
            for (const others of [undefined, "grow"] as const) {
              const input = profile(focus, { ...gym, ...week }, others);
              const before = JSON.stringify(input);
              const plan = generatePlan(input);
              expectSound(plan, input);
              expect(JSON.stringify(input)).toBe(before);
              expect(generatePlan(input)).toEqual(plan);
            }
      }, 60_000);
  });
});

describe("tidier focused weeks", () => {
  const slot = (id: string, sets = 3) => ({ id, exerciseId: id, sets });
  const curls = (day: Day) => count(day, "elbow_flexion");

  it("keeps to loaded lifts while they can hold the sets", () => {
    const home = {
      equipment: ["dumbbell", "bodyweight"] as Equipment[],
      schedule: dates(MON_TUE_THU_FRI),
    };
    const input = profile(["side_delts", "calves"], home);
    const plan = generatePlan(input);
    expectSound(plan, input);
    const quads = plan.days
      .flatMap((d) => d.slots)
      .filter((s) => muscleOf(s.exerciseId) === "quads");
    expect(quads.map((s) => [s.exerciseId, s.sets])).toEqual([
      ["goblet-squat", 6],
    ]);
    // Eight sets need a second lift, but the loaded one still does the most.
    const three = generatePlan(
      profile([], { ...home, schedule: dates([0, 2, 4]) }),
    );
    expect(
      three.days
        .flatMap((d) => d.slots)
        .filter((s) => muscleOf(s.exerciseId) === "quads")
        .map((s) => [s.exerciseId, s.sets]),
    ).toEqual([
      ["goblet-squat", 6],
      ["bodyweight-squat", 2],
    ]);
  });

  it("varies glute work and keeps it behind the squat", () => {
    const input = profile(["side_delts", "calves", "glutes"], {
      schedule: dates(MON_TUE_THU_FRI),
    });
    const plan = generatePlan(input);
    expectSound(plan, input);
    expect(
      plan.days.filter((d) => count(d, "split_squat")).length,
    ).toBeLessThanOrEqual(1);
    expect(plan.days.filter((d) => trained(d).has("glutes"))).toHaveLength(2);
    for (const day of plan.days) {
      const squat = ids(day).findIndex((id) => pattern(id) === "squat");
      const glutes = ids(day).findIndex((id) => muscleOf(id) === "glutes");
      if (squat >= 0 && glutes >= 0) expect(squat).toBeLessThan(glutes);
    }
  });

  it("shares a shortfall between chest and back", () => {
    for (const changes of [
      { schedule: dates(MON_TUE_THU_FRI) },
      { schedule: dates([0, 2, 4]) },
    ]) {
      const input = profile(["side_delts", "calves"], {
        ...changes,
        recent: { chest: 14, back: 16 },
      });
      const plan = generatePlan(input);
      expectSound(plan, input);
      const short = (m: Muscle) => targetSets(input, m) - sets(plan.days, m);
      expect(Math.abs(short("chest") - short("back"))).toBeLessThanOrEqual(2);
    }
  });

  it("keeps every set on uneven dates that have room", () => {
    const input = profile(["side_delts", "calves"], {
      schedule: dates([0, 1, 2, 4, 5], 30, 60, 45, 90, 45),
    });
    const plan = generatePlan(input);
    expectSound(plan, input);
    for (const m of muscles)
      expect(sets(plan.days, m)).toBe(targetSets(input, m));
    for (const day of plan.days)
      expect(trained(day).size).toBeLessThanOrEqual(4);
  });

  it("keeps curls beside back work and off consecutive dates", () => {
    const four = generatePlan(
      profile(["side_delts", "calves"], { schedule: dates(MON_TUE_THU_FRI) }),
    );
    expect(four.days.map(curls)).toEqual([0, 1, 0, 1]);
    expect(sets(four.days, "biceps")).toBe(8);
    for (const day of four.days)
      expect(curls(day)).toBe(trained(day).has("back") ? 1 : 0);
    for (const focus of [[], ["side_delts", "calves"]] as Muscle[][]) {
      const input = profile(focus, { days: 3 });
      const three = generatePlan(input);
      expectSound(three, input);
      for (const day of three.days)
        if (trained(day).has("quads") && curls(day)) {
          // Only a focus trims biceps to its minimum of eight. Curls join legs
          // only when a whole leg day would cost more than two of those sets.
          expect(focus).not.toEqual([]);
          expect(sets([day], "biceps")).toBeGreaterThan(2);
        }
      // The cost of a whole leg day is at most two curl sets.
      expect(
        targetSets(input, "biceps") - sets(three.days, "biceps"),
      ).toBeLessThanOrEqual(2);
    }
  });

  it("opens with a compound even without a large one", () => {
    const day = {
      id: "d",
      name: "",
      slots: [slot("pec-deck"), slot("db-lateral-raise"), slot("dip")],
    };
    expect(ids(arrange(day, profile(["side_delts"])))[0]).toBe("dip");
  });
});

describe("the flexible path", () => {
  it("is the same with no style chosen", () => {
    for (const focus of [[], ["side_delts", "calves"]] as Muscle[][]) {
      const { splitStyle: _, ...none } = profile(focus);
      const flexible = generatePlan({ ...none, splitStyle: "flexible" });
      const legacy = generatePlan(none);
      expect(flexible.days).toEqual(legacy.days);
      expect(flexible.reasons).toEqual(legacy.reasons);
      expect(flexible.warnings).toEqual(legacy.warnings);
    }
  });
});
