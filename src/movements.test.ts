import { accessories, equipment, exercises, muscles } from "./model";
import type { Accessory, Day, Muscle, Priority, Profile } from "./model";
import {
  available,
  isCompound,
  isMain,
  missing,
  movement,
  mustPrecede,
  needs,
  directMuscles,
  helpedMuscles,
  overlaps,
  pattern,
  satisfiedBy,
  sequenceDay,
} from "./movements";

const ids = exercises.map((x) => x.id as string);
const muscleOf = (id: string) =>
  exercises.find((x) => x.id === id)!.muscleGroup;

function profile(focus: Muscle[] = [], extra: Partial<Profile> = {}): Profile {
  return {
    goal: focus.length ? "specialize" : "balanced",
    cutting: false,
    experience: "intermediate",
    days: 4,
    minutes: 60,
    equipment: [...equipment],
    excluded: [],
    priorities: Object.fromEntries(
      muscles.map((m) => [m, focus.includes(m) ? "emphasize" : "grow"]),
    ) as Record<Muscle, Priority>,
    recent: {},
    rir: 2,
    buildingPasses: 4,
    ...extra,
  };
}
/** "back-squat 3" is three sets. */
const day = (...lifts: string[]): Day => ({
  id: "day-1",
  name: "Day",
  slots: lifts.map((text) => {
    const [exerciseId, sets = "3"] = text.split(" ");
    return { id: `slot-${exerciseId}`, exerciseId, sets: Number(sets) };
  }),
});
const order = (d: Day, p: Profile) =>
  sequenceDay(d, p).slots.map((s) => s.exerciseId);
function permutations<T>(items: T[]): T[][] {
  if (items.length < 2) return [items];
  return items.flatMap((x, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
      x,
      ...rest,
    ]),
  );
}
/** Repeatable pseudo-random numbers, so a failure can be replayed. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

describe("movement inventory", () => {
  it("covers all 76 library movements with valid tags", () => {
    expect(ids).toHaveLength(76);
    for (const id of ids) {
      const tags = movement(id);
      expect(tags.pattern).toMatch(/^[a-z_]+$/);
      expect(tags.overlaps).not.toContain(muscleOf(id));
      expect(new Set(tags.overlaps).size).toBe(tags.overlaps.length);
      for (const m of tags.overlaps) expect(muscles).toContain(m);
      for (const need of tags.needs) expect(accessories).toContain(need);
      expect(tags.demand === 0).toBe(tags.role === "accessory");
      if (tags.role !== "accessory") expect(tags.multiJoint).toBe(true);
    }
  });

  it("rejects unknown ids", () => {
    for (const id of ["nope", "constructor", ""]) {
      expect(() => isCompound(id)).toThrow("Unknown exercise");
      expect(available(profile(), id)).toBe(false);
    }
  });

  it("groups the shared patterns", () => {
    const of = (name: string) =>
      ids.filter((id) => pattern(id) === name).sort();
    expect(of("hinge")).toEqual([
      "db-romanian-deadlift",
      "deadlift",
      "romanian-deadlift",
      "stiff-leg-deadlift",
    ]);
    expect(of("squat")).toEqual([
      "back-squat",
      "bodyweight-squat",
      "front-squat",
      "goblet-squat",
      "hack-squat",
      "leg-press",
    ]);
    expect(of("horizontal_push")).toEqual([
      "barbell-bench-press",
      "close-grip-bench",
      "dumbbell-bench-press",
      "dumbbell-floor-press",
      "incline-barbell-press",
      "incline-dumbbell-press",
      "machine-chest-press",
      "push-up",
    ]);
    expect(of("vertical_push")).toEqual([
      "db-shoulder-press",
      "machine-shoulder-press",
      "overhead-press",
    ]);
    expect(of("row")).toEqual([
      "barbell-row",
      "dumbbell-row",
      "seated-cable-row",
    ]);
    expect(of("vertical_pull")).toEqual(["lat-pulldown", "pull-up"]);
  });

  it("separates session compounds from multi-joint accessories", () => {
    const accessoryOnly = ids.filter(
      (id) => movement(id).multiJoint && !isCompound(id),
    );
    expect(accessoryOnly.sort()).toEqual([
      "ab-wheel",
      "bodyweight-glute-bridge",
      "face-pull",
      "hamstring-walkout",
      "hanging-leg-raise",
      "upright-row",
    ]);
    expect(ids.filter((id) => isCompound(id) && !isMain(id)).sort()).toEqual([
      "bodyweight-squat",
      "glute-bridge",
    ]);
  });

  it("names contributing muscles without the direct one", () => {
    expect(overlaps("lat-pulldown")).toEqual(["biceps"]);
    expect(overlaps("barbell-bench-press")).toContain("triceps");
    expect(overlaps("back-squat")).not.toContain("biceps");
    expect(overlaps("bulgarian-split-squat")).toContain("quads");
    overlaps("lat-pulldown").push("chest");
    needs("lat-pulldown").push("rack");
    expect(overlaps("lat-pulldown")).toEqual(["biceps"]);
    expect(needs("lat-pulldown")).toEqual(["pulldown_station"]);
  });
});

describe("what a set counts towards", () => {
  it("is the library muscle, but for the five lifts where that is wrong", () => {
    const differs = ids.filter(
      (id) => String(directMuscles(id)) !== muscleOf(id),
    );
    expect(
      Object.fromEntries(differs.map((id) => [id, directMuscles(id)])),
    ).toEqual({
      deadlift: [],
      "bulgarian-split-squat": ["quads", "glutes"],
      "hammer-curl": ["forearms", "biceps"],
      "close-grip-bench": ["triceps", "chest"],
      dip: ["triceps", "chest"],
    });
  });

  it("never counts a muscle twice, and forgets none that works", () => {
    for (const id of ids) {
      const all = [...directMuscles(id), ...helpedMuscles(id)];
      expect(new Set(all).size).toBe(all.length);
      expect([...all].sort()).toEqual([muscleOf(id), ...overlaps(id)].sort());
    }
    expect(helpedMuscles("deadlift")).toContain("back");
    expect(directMuscles("nothing")).toEqual([]);
  });
});

describe("available", () => {
  const owning = (...owned: Accessory[]) => profile([], { accessories: owned });

  it("keeps older profiles on equipment type and exclusions alone", () => {
    expect(ids.filter((id) => available(profile(), id))).toEqual(ids);
    expect(available(profile([], { equipment: ["cable"] }), "pec-deck")).toBe(
      false,
    );
    expect(available(profile([], { excluded: ["dip"] }), "dip")).toBe(false);
  });

  it("hides everything with an unconfirmed need", () => {
    const hidden = ids.filter((id) => !available(owning(), id));
    expect(hidden).toEqual(ids.filter((id) => needs(id).length));
    expect(ids.filter((id) => !available(owning(...accessories), id))).toEqual(
      [],
    );
  });

  it("E: assumes no bench, support or bar from dumbbells and bodyweight", () => {
    const home = (owned: Accessory[]) =>
      profile([], {
        equipment: ["dumbbell", "bodyweight"],
        accessories: owned,
      });
    const hidden = [
      "incline-dumbbell-press",
      "dumbbell-bench-press",
      "dumbbell-row",
      "dumbbell-pullover",
      "bulgarian-split-squat",
      "incline-db-curl",
      "pull-up",
      "dip",
      "hanging-leg-raise",
      "ab-wheel",
    ];
    for (const id of hidden) expect(available(home([]), id)).toBe(false);
    expect(ids.filter((id) => available(home([]), id))).toHaveLength(17);
    const back = (p: Profile) =>
      ids.filter((id) => muscleOf(id) === "back" && available(p, id));
    expect(back(home([]))).toEqual([]);
    expect(back(home(["support"]))).toEqual(["dumbbell-row"]);
  });

  it("accepts real alternatives in one direction only", () => {
    for (const owned of ["support", "bench", "incline_bench"] as const)
      expect(available(owning(owned), "dumbbell-row")).toBe(true);
    expect(available(owning("incline_bench"), "dumbbell-bench-press")).toBe(
      true,
    );
    expect(available(owning("bench"), "incline-dumbbell-press")).toBe(false);
    expect(available(owning("support"), "dumbbell-bench-press")).toBe(false);
    expect(satisfiedBy("rack")).toEqual(["rack"]);
  });

  it("requires every item and names what is missing", () => {
    expect(available(owning("bench"), "barbell-bench-press")).toBe(false);
    expect(missing(owning("bench"), "barbell-bench-press")).toEqual(["rack"]);
    expect(available(owning("incline_bench", "rack"), "close-grip-bench")).toBe(
      true,
    );
  });

  it("H: needs two confirmed pulleys for bilateral flies and offers no quads", () => {
    const cable = (owned: Accessory[]) =>
      profile([], { equipment: ["cable"], accessories: owned });
    expect(available(cable([]), "cable-fly")).toBe(false);
    expect(available(cable([]), "cable-reverse-fly")).toBe(false);
    expect(available(cable(["two_pulleys"]), "cable-fly")).toBe(true);
    const quads = ids.filter(
      (id) =>
        muscleOf(id) === "quads" && available(cable([...accessories]), id),
    );
    expect(quads).toEqual([]);
  });

  it("F: excludes only the named press", () => {
    const p = profile([], { excluded: ["barbell-bench-press"] });
    expect(ids.filter((id) => !available(p, id))).toEqual([
      "barbell-bench-press",
    ]);
  });
});

describe("mustPrecede", () => {
  it.each([
    ["lat-pulldown", "cable-curl"],
    ["pull-up", "hammer-curl"],
    ["dumbbell-row", "reverse-curl"],
    ["barbell-bench-press", "triceps-pushdown"],
    ["overhead-press", "skullcrusher"],
    ["dip", "overhead-triceps-ext"],
    ["romanian-deadlift", "seated-leg-curl"],
    ["deadlift", "cable-kickback"],
    ["back-squat", "leg-extension"],
    ["leg-press", "leg-extension"],
    ["bulgarian-split-squat", "leg-extension"],
    ["incline-dumbbell-press", "pec-deck"],
    ["barbell-bench-press", "dip"],
    ["push-up", "close-grip-bench"],
  ])("%s before %s", (first, second) => {
    expect(mustPrecede(first, second)).toBe(true);
    expect(mustPrecede(second, first)).toBe(false);
  });

  it.each([
    ["back-squat", "cable-curl"],
    ["romanian-deadlift", "cable-curl"], // grip only
    ["barbell-row", "romanian-deadlift"], // trunk and grip only
    ["leg-press", "romanian-deadlift"],
    ["barbell-row", "wrist-curl"],
    ["incline-dumbbell-press", "db-lateral-raise"],
    ["back-squat", "seated-leg-curl"],
    ["face-pull", "cable-curl"],
    ["overhead-press", "dip"],
  ])("leaves %s and %s free", (a, b) => {
    expect(mustPrecede(a, b)).toBe(false);
    expect(mustPrecede(b, a)).toBe(false);
  });

  it("has no cycle and is transitive across the whole library", () => {
    const after = new Map(
      ids.map((a) => [a, ids.filter((b) => mustPrecede(a, b))]),
    );
    let left = [...ids];
    while (left.length) {
      const free = left.filter(
        (b) => !left.some((a) => after.get(a)!.includes(b)),
      );
      expect(free.length).toBeGreaterThan(0);
      left = left.filter((x) => !free.includes(x));
    }
    for (const a of ids)
      for (const b of after.get(a)!)
        for (const c of after.get(b)!) expect(mustPrecede(a, c)).toBe(true);
  });
});

describe("sequenceDay", () => {
  it("B: curls follow pulls, and come second on a squat day", () => {
    const p = profile(["biceps"]);
    expect(
      order(day("cable-curl 4", "barbell-bench-press 4", "lat-pulldown 4"), p),
    ).toEqual(["barbell-bench-press", "lat-pulldown", "cable-curl"]);
    expect(
      order(
        day(
          "seated-leg-curl 2",
          "incline-db-curl 4",
          "db-lateral-raise",
          "back-squat 3",
          "triceps-pushdown",
        ),
        p,
      ).slice(0, 2),
    ).toEqual(["back-squat", "incline-db-curl"]);
  });

  it("brings the pull forward when curls are waiting for it", () => {
    expect(
      order(
        day(
          "cable-curl",
          "back-squat",
          "lat-pulldown",
          "barbell-bench-press 4",
        ),
        profile(["biceps"]),
      ),
    ).toEqual([
      "barbell-bench-press",
      "lat-pulldown",
      "cable-curl",
      "back-squat",
    ]);
  });

  it("D: alternates the two focus muscles after the main lift", () => {
    const result = order(
      day(
        "cable-curl",
        "incline-db-curl",
        "triceps-pushdown",
        "overhead-triceps-ext",
        "back-squat",
        "seated-leg-curl 2",
      ),
      profile(["biceps", "triceps"]),
    );
    expect(result[0]).toBe("back-squat");
    expect(result.at(-1)).toBe("seated-leg-curl");
    const focus = result.slice(1, 5).map(muscleOf);
    expect(focus[0]).not.toBe(focus[1]);
    expect(focus[2]).not.toBe(focus[3]);
  });

  it("F: hinge opens Friday and the pec deck comes second", () => {
    const p = profile(["chest"], { goal: "specialize", cutting: true });
    const friday = day(
      "pec-deck 4",
      "seated-cable-row 3",
      "leg-press 2",
      "romanian-deadlift 2",
      "overhead-triceps-ext 3",
    );
    expect(order(friday, p)).toEqual([
      "romanian-deadlift",
      "pec-deck",
      "seated-cable-row",
      "leg-press",
      "overhead-triceps-ext",
    ]);
  });

  it("G: raises come early and an accessory-only day starts with focus", () => {
    const p = profile(["side_delts", "biceps"]);
    expect(
      order(
        day(
          "barbell-bench-press 4",
          "pec-deck 2",
          "cable-curl 4",
          "lat-pulldown 4",
          "db-lateral-raise 5",
        ),
        p,
      ),
    ).toEqual([
      "barbell-bench-press",
      "db-lateral-raise",
      "lat-pulldown",
      "cable-curl",
      "pec-deck",
    ]);
    expect(
      order(
        day(
          "overhead-triceps-ext 3",
          "preacher-curl 6",
          "machine-lateral-raise 6",
        ),
        p,
      ),
    ).toEqual([
      "machine-lateral-raise",
      "preacher-curl",
      "overhead-triceps-ext",
    ]);
  });

  it("H: the main pull comes before the focus fly", () => {
    const p = profile(["chest", "quads"]);
    for (const pull of ["lat-pulldown 2", "seated-cable-row 2"])
      expect(order(day("cable-fly 3", pull), p).at(-1)).toBe("cable-fly");
  });

  it("protects the chest press from a focus triceps compound", () => {
    const p = profile(["triceps"]);
    expect(
      order(day("dip", "triceps-pushdown", "machine-chest-press"), p),
    ).toEqual(["machine-chest-press", "dip", "triceps-pushdown"]);
    // Without a chest press the focus compound may open.
    expect(order(day("back-squat", "dip"), p)).toEqual(["dip", "back-squat"]);
  });

  it("opens with a focus main lift when there is one", () => {
    expect(
      order(day("barbell-bench-press 4", "leg-press 3"), profile(["quads"]))[0],
    ).toBe("leg-press");
  });

  it("does not treat a multi-joint accessory as the main lift", () => {
    expect(order(day("face-pull", "cable-curl"), profile(["biceps"]))).toEqual([
      "cable-curl",
      "face-pull",
    ]);
    expect(
      order(day("face-pull 4", "leg-press 2"), profile(["rear_delts"]))[0],
    ).toBe("leg-press");
  });

  it("ignores focus on a maintenance plan", () => {
    const p = profile(["quads"], { goal: "maintain" });
    expect(order(day("leg-press 3", "barbell-bench-press 3"), p)[0]).toBe(
      "barbell-bench-press",
    );
  });

  it("handles empty, single, duplicate and odd set counts", () => {
    const p = profile();
    expect(sequenceDay(day(), p)).toEqual(day());
    expect(sequenceDay(day("dip"), p)).toEqual(day("dip"));
    const twins = day("dip", "dip");
    twins.slots[0].id = "b";
    twins.slots[1].id = "a";
    twins.slots[1].sets = 3;
    expect(sequenceDay(twins, p).slots.map((s) => s.id)).toEqual(["a", "b"]);
    const odd = day("cable-curl", "lat-pulldown", "back-squat");
    odd.slots[1].sets = Number.NaN;
    expect(order(odd, p).at(-1)).toBe("cable-curl");
  });

  it("gives every permutation of a day the same order", () => {
    const lifts = [
      "romanian-deadlift 2",
      "pec-deck 4",
      "seated-cable-row 3",
      "barbell-row 3",
      "cable-curl 3",
      "db-lateral-raise 3",
    ];
    for (const focus of [[], ["chest"], ["biceps", "side_delts"]] as Muscle[][])
      expect(
        new Set(
          permutations(lifts).map((x) =>
            order(day(...x), profile(focus)).join(),
          ),
        ).size,
      ).toBe(1);
  });

  // IR-01 to IR-04 on days the planner might never build.
  it("holds its rules on 4,000 mixed days", () => {
    const next = random(7);
    const pick = <T>(items: readonly T[]) =>
      items[Math.floor(next() * items.length)];
    let waited = 0;
    for (let run = 0; run < 4000; run++) {
      const focus = [
        ...new Set(Array.from({ length: run % 4 }, () => pick(muscles))),
      ];
      const p = profile(focus);
      const chosen = [
        ...new Set(
          Array.from({ length: 1 + Math.floor(next() * 14) }, () => pick(ids)),
        ),
      ];
      const input = day(
        ...chosen.map((id) => `${id} ${1 + Math.floor(next() * 6)}`),
      );
      input.slots[0].increment = 1.25;
      const before = structuredClone([input, p]);
      const output = sequenceDay(input, p);
      expect([input, p]).toEqual(before);

      // IR-03: same day, same slots, nothing rewritten.
      expect({ ...output, slots: [] }).toEqual({ ...input, slots: [] });
      const byId = (d: Day) =>
        [...d.slots].sort((a, b) => (a.id < b.id ? -1 : 1));
      expect(byId(output)).toEqual(byId(input));
      expect(sequenceDay(output, p)).toEqual(output);

      const result = output.slots.map((s) => s.exerciseId);
      const isFocus = (id: string) => focus.includes(muscleOf(id));
      // IR-01, and a focus opener on accessory-only days.
      if (result.some(isCompound)) expect(isCompound(result[0])).toBe(true);
      else if (result.some(isFocus)) expect(isFocus(result[0])).toBe(true);
      // IR-02
      result.forEach((a, i) =>
        result
          .slice(i + 1)
          .forEach((b) => expect(mustPrecede(b, a)).toBe(false)),
      );
      // IR-04: other work goes ahead only while every focus lift is blocked.
      result.forEach((id, i) => {
        if (!i || isFocus(id)) return;
        const rest = result.slice(i);
        for (const later of rest.filter(isFocus)) {
          waited++;
          expect(rest.some((x) => mustPrecede(x, later))).toBe(true);
        }
      });
    }
    expect(waited).toBeGreaterThan(100);
  });
});
