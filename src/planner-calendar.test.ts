import { describe, expect, it } from "vitest";
import { dayLimit, equipment, exercise, exercises, muscles } from "./model";
import type { Muscle, Plan, Profile } from "./model";
import { available, isCompound, mustPrecede, overlaps } from "./movements";
import {
  dayCap,
  dayMinutes,
  defaultProfile,
  generatePlan,
  keepWorkouts,
  planWarnings,
  targetSets,
} from "./planner";
import { daySets, neighbours } from "./planning/calendar";
import { fresh } from "./session";
import { exportData, importData } from "./storage";

const [MON, TUE, WED, THU, FRI, SAT, SUN] = [0, 1, 2, 3, 4, 5, 6];
const on = (weekdays: number[], minutes: number | number[] = 60) => ({
  days: weekdays.length,
  schedule: weekdays.map((weekday, i) => ({
    weekday,
    minutes: Array.isArray(minutes) ? minutes[i] : minutes,
  })),
});
function profile(focus: Muscle[], rest: Partial<Profile> = {}): Profile {
  // These cases check the layout at lean amounts. Other levels: volume.test.ts.
  const base: Profile = { ...defaultProfile(), volume: "lean", ...rest };
  return focus.length
    ? {
        ...base,
        goal: "specialize",
        priorities: {
          ...base.priorities,
          ...Object.fromEntries(focus.map((m) => [m, "emphasize"])),
        },
      }
    : base;
}
const sets = (plan: Plan, m?: Muscle) =>
  plan.days
    .flatMap((d) => d.slots)
    .filter((s) => !m || exercise(s.exerciseId).muscleGroup === m)
    .reduce((n, s) => n + s.sets, 0);
const minutes = (plan: Plan) =>
  plan.days.reduce((n, d) => n + dayMinutes(d), 0);
const ids = (plan: Plan) =>
  plan.days.flatMap((d) => d.slots.map((s) => s.exerciseId));
const text = (plan: Plan) => [...plan.reasons, ...plan.warnings].join(" ");
/** Weekdays with direct work for a muscle. */
const daysFor = (plan: Plan, m: Muscle) =>
  plan.days.flatMap((d, i) =>
    d.slots.some((s) => exercise(s.exerciseId).muscleGroup === m)
      ? [plan.profile.schedule![i].weekday]
      : [],
  );
const consecutive = (weekdays: number[]) =>
  weekdays.filter((d) => weekdays.includes((d + 1) % 7));
/** Weekdays with a compound that also uses the muscle. */
const helping = (plan: Plan, m: Muscle) =>
  plan.days.flatMap((d, i) =>
    d.slots.some(
      (s) => isCompound(s.exerciseId) && overlaps(s.exerciseId).includes(m),
    )
      ? [plan.profile.schedule![i].weekday]
      : [],
  );

function sound(plan: Plan) {
  const { schedule } = plan.profile;
  expect(schedule!.length).toBe(plan.profile.days);
  expect(plan.days.length).toBeLessThanOrEqual(schedule!.length);
  plan.days.forEach((d, i) => {
    expect(dayLimit(plan, d)).toBe(schedule![i].minutes);
    expect(dayMinutes(d)).toBeLessThanOrEqual(schedule![i].minutes);
    const lifts = d.slots.map((s) => s.exerciseId);
    if (lifts.some(isCompound)) expect(isCompound(lifts[0])).toBe(true);
    lifts.forEach((early, at) => {
      expect(available(plan.profile, early)).toBe(true);
      expect(lifts.slice(at).some((late) => mustPrecede(late, early))).toBe(
        false,
      );
    });
    for (const m of muscles)
      expect(sets({ ...plan, days: [d] }, m)).toBeLessThanOrEqual(
        dayCap(plan.profile),
      );
  });
  for (const m of muscles) {
    expect(sets(plan, m)).toBeLessThanOrEqual(targetSets(plan.profile, m));
    if (sets(plan, m) < targetSets(plan.profile, m))
      expect(plan.warnings.join(" ")).toContain(m.replaceAll("_", " "));
  }
  expect(plan.warnings).toEqual(planWarnings(plan));
  expect(text(plan)).not.toMatch(/undefined|NaN|_|Infinity/);
}

describe("calendar", () => {
  it("counts neighbours across the end of the week", () => {
    const { schedule } = on([MON, WED, FRI, SUN]);
    expect(neighbours(schedule, [0, 1, 2, 3])).toEqual([[3, 0]]);
    expect(neighbours(schedule, [0, 1, 2])).toEqual([]);
    expect(neighbours(undefined, [0, 1])).toEqual([]);
    expect(neighbours(on([SUN, MON]).schedule, [0, 1])).toEqual([[0, 1]]);
  });
  it("spreads a smaller week over the offered days", () => {
    expect(daySets(on([MON, TUE, THU, FRI]).schedule, 2)[0]).toEqual([0, 2]);
  });
});

describe("weekday placement", () => {
  const spaced = generatePlan(profile(["biceps"], on([MON, TUE, THU, FRI])));
  const compressed = generatePlan(
    profile(["biceps"], on([MON, TUE, WED, THU])),
  );
  it("keeps the same dose and moves focus work with the calendar", () => {
    for (const plan of [spaced, compressed]) {
      sound(plan);
      expect(sets(plan)).toBe(59);
      expect(sets(plan, "biceps")).toBe(12);
      expect(consecutive(daysFor(plan, "biceps"))).toEqual([]);
    }
    for (const m of muscles) expect(sets(spaced, m)).toBe(sets(compressed, m));
    expect(daysFor(compressed, "biceps")).not.toEqual(
      daysFor(spaced, "biceps"),
    );
  });
  it("avoids curls the day before pulling when it can", () => {
    for (const plan of [spaced, compressed]) {
      const pulls = helping(plan, "biceps");
      for (const d of daysFor(plan, "biceps"))
        expect(pulls).not.toContain((d + 1) % 7);
    }
  });
  it("sees Sunday and Monday as neighbours", () => {
    const plan = generatePlan(profile(["biceps"], on([MON, WED, FRI, SUN])));
    sound(plan);
    expect(consecutive(daysFor(plan, "biceps"))).toEqual([]);
    if (daysFor(plan, "biceps").includes(SUN))
      expect(helping(plan, "biceps")).not.toContain(MON);
  });
  it("discloses repeats it cannot avoid, including over the weekend", () => {
    const plan = generatePlan(profile([], on([MON, SUN])));
    sound(plan);
    expect(text(plan)).toMatch(/on Sun and Mon.*back-to-back days/);
  });
  it("says spacing is unknown without weekdays", () => {
    const plan = generatePlan(profile(["biceps"]));
    expect(plan.profile).not.toHaveProperty("schedule");
    expect(sets(plan)).toBe(59);
    expect(text(plan)).toContain("Spacing between workouts is unknown");
    expect(text(plan)).not.toContain("back-to-back");
  });
  it("shares emphasis between two focus muscles at the usual dose", () => {
    const plan = generatePlan(
      profile(["biceps", "triceps"], on([MON, TUE, THU, FRI])),
    );
    sound(plan);
    expect([sets(plan), sets(plan, "biceps"), sets(plan, "triceps")]).toEqual([
      65, 12, 12,
    ]);
  });
});

describe("time limits per day", () => {
  it("fits each day on its own and keeps the focus", () => {
    const limits = [60, 35, 60, 45, 40];
    const plan = generatePlan(
      profile(["side_delts", "biceps"], {
        experience: "advanced",
        ...on([MON, TUE, THU, FRI, SAT], limits),
      }),
    );
    sound(plan);
    expect(plan.days).toHaveLength(5);
    expect(sets(plan)).toBe(74);
    expect(sets(plan, "side_delts")).toBe(14);
    expect(sets(plan, "biceps")).toBe(14);
    expect(consecutive(daysFor(plan, "biceps"))).toEqual([]);
    expect(text(plan)).toContain("of 35");
  });
  it("uses the day's own limit in warnings after an edit", () => {
    const plan = generatePlan(profile([], on([MON, THU], [30, 90])));
    const [a, b] = plan.days;
    const swapped = { ...plan, days: [b, a] };
    expect(planWarnings(swapped).join(" ")).toMatch(/over your limit/);
  });
  it("marks tight days without changing the work", () => {
    const plan = generatePlan(
      profile(["chest"], {
        cutting: true,
        recent: { chest: 8 },
        excluded: ["barbell-bench-press"],
        ...on([MON, WED, FRI], 45),
      }),
    );
    sound(plan);
    expect(sets(plan)).toBe(44);
    expect(sets(plan, "chest")).toBe(8);
    expect(ids(plan)).toContain("romanian-deadlift");
    expect(ids(plan)).not.toContain("barbell-bench-press");
    expect(text(plan)).toContain("Barbell Bench Press is left out");
    expect(text(plan)).toMatch(/Little time to spare.*Leaving out/);
  });
  it("never loses sets when every day gets longer", () => {
    for (const days of [
      [MON, THU],
      [MON, TUE, WED, THU],
    ]) {
      let last = 0;
      for (let time = 20; time <= 90; time += 10) {
        const now = sets(generatePlan(profile(["biceps"], on(days, time))));
        expect(now).toBeGreaterThanOrEqual(last);
        last = now;
      }
    }
  });
});

describe("unused days and invalid calendars", () => {
  it("keeps dates matched to workouts when some days stay free", () => {
    const base = profile([], on([MON, TUE, THU, FRI], [60, 30, 50, 60]));
    const off = Object.fromEntries(muscles.map((m) => [m, "off"]));
    for (const input of [
      { ...base, goal: "maintain" as const },
      { ...base, priorities: { ...off, biceps: "grow" } },
      { ...base, priorities: { ...off, abs: "maintain" } },
    ] as Profile[]) {
      const plan = generatePlan(input);
      sound(plan);
      expect(plan.days.length).toBeLessThan(4);
      expect(plan.reasons.join(" ")).toContain("can stay free");
      expect(() => importData(exportData(fresh(plan, 0)))).not.toThrow();
    }
  });
  it("saves a single maintenance workout on the only day long enough", () => {
    const p = profile([], on([MON, SUN], [20, 90]));
    for (const m of muscles)
      p.priorities[m] = m === "chest" ? "maintain" : "off";
    p.goal = "maintain";
    const plan = generatePlan(p);
    sound(plan);
    expect(plan.days).toHaveLength(1);
    expect(plan.profile.schedule).toEqual([{ weekday: SUN, minutes: 90 }]);
    const saved = fresh(plan, 0);
    expect(importData(exportData(saved))).toEqual(saved);
    const next = generatePlan(plan.profile);
    sound(next);
    expect(next.profile.schedule).toEqual(plan.profile.schedule);
    expect(next.days).toEqual(plan.days);
  });
  it("ignores a calendar that does not match and says so", () => {
    const { schedule } = on([MON, WED, FRI]);
    const plan = generatePlan(profile([], { days: 4, schedule }));
    expect(plan.profile).not.toHaveProperty("schedule");
    expect(plan.reasons[0]).toContain("don’t match 4 training days");
  });
});

describe("volume choice", () => {
  const usual = profile(["biceps"], on([MON, TUE, THU, FRI]));
  const kept = generatePlan({ ...usual, keepOtherVolume: true });
  it("adds other work only when asked and shows the real cost", () => {
    const base = generatePlan(usual);
    sound(kept);
    expect(sets(base)).toBe(59);
    expect(sets(kept, "biceps")).toBe(sets(base, "biceps"));
    const more = sets(kept) - sets(base);
    const longer = minutes(kept) - minutes(base);
    expect(more).toBeGreaterThan(0);
    expect(text(kept)).toContain(
      `${more} more sets and takes ${longer} more minutes`,
    );
    expect(text(base)).toContain("fewer sets than usual");
  });
  it("changes nothing without a focus", () => {
    const plain = generatePlan(profile([]));
    const asked = generatePlan(profile([], { keepOtherVolume: true }));
    expect(asked.days).toEqual(plain.days);
    expect(asked.reasons).toEqual(plain.reasons);
  });
});

describe("honest limits", () => {
  it("uses no apparatus that was not confirmed", () => {
    const home: Partial<Profile> = {
      experience: "beginner",
      equipment: ["dumbbell", "bodyweight"],
      accessories: [],
      ...on([TUE, SAT], 35),
    };
    const plan = generatePlan(profile([], home));
    sound(plan);
    expect(sets(plan, "back")).toBe(0);
    expect(text(plan)).toContain("No available exercise for back");
    expect(text(plan)).toContain("would allow One-Arm Dumbbell Row");
    expect(plan.name).toBe("Partial growth plan");
    const supported = generatePlan(
      profile([], { ...home, accessories: ["support"] }),
    );
    sound(supported);
    expect(ids(supported)).toContain("dumbbell-row");
    expect(
      planWarnings({ ...supported, profile: plan.profile }).join(" "),
    ).toContain("Dumbbell Row needs a stable support");
  });
  it("never names a focus it cannot train", () => {
    const cable: Partial<Profile> = {
      equipment: ["cable"],
      accessories: ["pulldown_station", "row_station"],
      ...on([MON, THU], 20),
    };
    const one = generatePlan(profile(["chest", "quads"], cable));
    sound(one);
    expect(one.name).not.toMatch(/quads|chest/i);
    expect(ids(one)).not.toContain("cable-fly");
    expect(text(one)).toContain("no direct work for chest or quads");
    // A second back movement is not worth dropping another muscle for.
    expect(sets(one, "biceps")).toBeGreaterThan(0);
    expect(sets(one, "triceps")).toBeGreaterThan(0);
    const two = generatePlan(
      profile(["chest", "quads"], {
        ...cable,
        accessories: [...cable.accessories!, "two_pulleys"],
      }),
    );
    expect(two.name).toBe("Chest focus");
    expect(text(two)).toContain("no direct work for quads");
    expect(text(two)).toContain("No main compound lift");
  });
  it("keeps a main movement at the same dose, or names the gap", () => {
    const plan = generatePlan(
      profile([], { goal: "maintain", days: 2, minutes: 60 }),
    );
    expect(ids(plan)).toContain("romanian-deadlift");
    const curls = {
      ...plan,
      days: plan.days.map((d) => ({
        ...d,
        slots: d.slots.map((s) =>
          s.exerciseId === "romanian-deadlift"
            ? { ...s, exerciseId: "seated-leg-curl" }
            : s,
        ),
      })),
    };
    expect(planWarnings(curls).join(" ")).toContain("No hip hinge this week");
  });
  it("keeps contributing work apart from direct sets", () => {
    expect(text(generatePlan(profile(["biceps"])))).toContain(
      "12 direct sets plus 10 sets of other lifts",
    );
  });
});

describe("kept workouts", () => {
  const plan = generatePlan(profile(["biceps"], on([MON, TUE, THU, FRI])));
  const manual: Plan = {
    ...plan,
    days: plan.days.map((d) => ({ ...d, slots: d.slots.toReversed() })),
  };
  it("leaves a manual order alone and refreshes the warnings", () => {
    const next = profile([], {
      ...on([MON, TUE, THU, FRI]),
      excluded: ["cable-curl"],
    });
    const kept = keepWorkouts(manual, next);
    expect(kept.days).toEqual(manual.days);
    expect(kept.warnings).toEqual(planWarnings(kept));
    expect(kept.warnings.join(" ")).toContain("Cable Curl is on your avoid");
    expect(kept.name).toBe("Balanced growth");
  });
  it("replaces old generated names but not the user's own", () => {
    const old = profile(["quads", "chest"], { equipment: ["cable"] });
    const legacy = { ...plan, profile: old, name: "Chest + quads focus" };
    expect(keepWorkouts(legacy, profile([])).name).toBe("Balanced growth");
    const mine = { ...legacy, name: "My week" };
    expect(keepWorkouts(mine, profile([])).name).toBe("My week");
  });
  it("clears weekdays that no longer match, so the plan still restores", () => {
    const next = { ...profile([], on([MON, WED, FRI])), days: 4 };
    const kept = keepWorkouts(manual, next);
    expect(kept.profile).not.toHaveProperty("schedule");
    expect(kept.reasons.join(" ")).toContain("they were cleared");
    expect(() => importData(exportData(fresh(kept, 0)))).not.toThrow();
  });
});

it("stays sound, repeatable and pure on varied calendars", () => {
  let seed = 11;
  const random = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const pick = <T>(items: readonly T[]) => items[random(items.length)];
  for (let i = 0; i < 80; i++) {
    const count = 2 + random(5);
    const weekdays = [0, 1, 2, 3, 4, 5, 6];
    while (weekdays.length > count) weekdays.splice(random(weekdays.length), 1);
    const input: Profile = {
      ...defaultProfile(),
      goal: pick(["balanced", "specialize", "maintain"]),
      cutting: random(2) === 0,
      experience: pick(["beginner", "intermediate", "advanced"]),
      equipment: equipment.filter(() => random(3) > 0),
      accessories: random(2) ? [] : ["bench", "rack", "pulldown_station"],
      excluded: exercises.filter(() => random(6) === 0).map((x) => x.id),
      priorities: Object.fromEntries(
        muscles.map((m) => [m, pick(["emphasize", "grow", "maintain", "off"])]),
      ) as Profile["priorities"],
      keepOtherVolume: random(3) === 0,
      ...on(
        weekdays,
        weekdays.map(() => 20 + random(101)),
      ),
    };
    const before = structuredClone(input);
    const plan = generatePlan(input);
    if (plan.days.length) sound(plan);
    expect(input).toEqual(before);
    expect(generatePlan(input)).toEqual(plan);
  }
}, 30_000);
