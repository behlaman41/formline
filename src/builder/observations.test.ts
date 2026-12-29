import { describe, expect, it } from "vitest";
import { exercises, type Muscle, type Plan, type Profile } from "../model";
import { available, directMuscles, pattern } from "../movements";
import { defaultProfile, eligibleExercises } from "../planning/dose";
import { applySetup } from "../setup/equipment";
import { createDraft } from "./model";
import {
  cheapestCut,
  directOptions,
  equipmentForDirect,
  observe,
  repeats,
  sideEffects,
} from "./observations";
import { review } from "./review";

const UPPER = [
  "barbell-bench-press",
  "seated-cable-row",
  "lat-pulldown",
  "db-lateral-raise",
  "cable-curl",
  "triceps-pushdown",
];
const LOWER = [
  "back-squat",
  "romanian-deadlift",
  "leg-extension",
  "seated-leg-curl",
  "standing-calf-raise",
];
const profile: Profile = {
  ...applySetup(defaultProfile(), {}),
  volume: "standard",
};

const week = (
  days: (string | [string, number])[][],
  patch: Partial<Profile> = {},
): Plan => ({
  name: "My split",
  profile: { ...profile, days: days.length, ...patch },
  days: days.map((lifts, i) => ({
    id: `d${i}`,
    name: `Day ${i + 1}`,
    slots: lifts.map((lift, j) => {
      const [exerciseId, sets] = typeof lift === "string" ? [lift, 3] : lift;
      return { id: `d${i}s${j}`, exerciseId, sets };
    }),
  })),
  reasons: [],
  warnings: [],
});
const at = (weekdays: number[], minutes = 60) =>
  weekdays.map((weekday) => ({ weekday, minutes }));
const kinds = (plan: Plan) => observe(plan).map(({ id }) => id.split(":")[0]);

describe("what is worth a look", () => {
  it("leaves the plan alone and works from the lifts that are there", () => {
    const plan = week([UPPER, LOWER, UPPER, LOWER]);
    const before = JSON.stringify(plan);
    const chest = observe(plan).find(({ muscle }) => muscle === "chest")!;
    expect(chest.text).toBe("6 direct sets. Standard starts at 12.");
    expect(chest.detail).toBe(
      "Planning range 4–24. Trained on Day 1 and Day 3.",
    );
    expect(chest.fix).toEqual({ kind: "muscle", muscle: "chest" });
    expect(JSON.stringify(plan)).toBe(before);
  });

  it("waits for the whole week before it names a gap", () => {
    const open = week([UPPER, LOWER, []]);
    expect(kinds(open)).not.toContain("gap");
    expect(kinds(open)).not.toContain("low");
    const unmatched = week([UPPER, [...LOWER, ""]]);
    expect(kinds(unmatched)).not.toContain("low");

    const noHams = LOWER.filter(
      (id) => id !== "romanian-deadlift" && id !== "seated-leg-curl",
    );
    const gap = observe(week([UPPER, noHams])).find(({ id }) =>
      id.startsWith("gap"),
    )!;
    expect(gap.place).toBe("Hamstrings");
    expect(gap.action).toBe("Add to Day 2");
    expect(gap.fix).toEqual({ kind: "add", dayId: "d1", muscle: "hamstrings" });
  });

  it("says nothing about a muscle that is off, and a focus gap comes first", () => {
    const focus = week([UPPER, LOWER], {
      goal: "specialize",
      priorities: { ...profile.priorities, glutes: "emphasize" },
    });
    const gaps = observe(focus).filter(({ id }) => id.startsWith("gap"));
    expect(gaps.map(({ muscle }) => muscle)).toEqual(["glutes"]);
    expect(gaps[0].detail).toBe(
      "Back Squat and Romanian Deadlift also train it.",
    );
    expect(kinds(week([UPPER, LOWER]))).not.toContain("gap");
  });

  it("offers settings when nothing allowed can fill a gap", () => {
    const plan = week([UPPER, ["back-squat", "romanian-deadlift"]], {
      equipment: ["barbell"],
    });
    const calves = observe(plan).find(({ muscle }) => muscle === "calves")!;
    expect(calves.fix).toEqual({ kind: "settings" });
    expect(calves.detail).toMatch(/^Add /);
  });

  describe("a gap that no lift in the muscle's own group can fill", () => {
    /** The groups in the list of lifts, and not what they train. */
    const without = (muscle: Muscle, ...but: string[]) =>
      exercises
        .filter((x) => x.muscleGroup === muscle && !but.includes(x.id))
        .map((x) => x.id);
    const gapOf = (muscle: Muscle, excluded: string[], patch = {}) => {
      const days = [UPPER, LOWER].map((lifts) =>
        lifts.filter(
          (id) => exercises.find((x) => x.id === id)!.muscleGroup !== muscle,
        ),
      );
      const plan = week(days, { excluded, ...patch });
      return observe(plan).find(
        (x) => x.muscle === muscle && x.id.startsWith("gap:"),
      )!;
    };

    it("names the lift in another group, and opens the list there", () => {
      const gap = gapOf("biceps", without("biceps"));
      expect(gap).toMatchObject({
        id: "gap:biceps:true",
        place: "Biceps",
        muscle: "biceps",
        text: "No direct sets yet.",
        detail: "Hammer Curl trains it directly. Find it under Forearms.",
        fix: { kind: "add", muscle: "forearms" },
      });
      // The day is still the best one for the muscle that has the gap.
      const usual = gapOf("biceps", []);
      expect(gap.id).toBe(usual.id);
      expect(gap.action).toBe(usual.action);
      expect(gap.fix).toEqual({ ...usual.fix, muscle: "forearms" });
    });

    it("finds a lift that can be used there, whatever the muscle", () => {
      for (const muscle of ["chest", "quads"] as const) {
        const excluded = without(muscle);
        const { fix, detail } = gapOf(muscle, excluded);
        if (fix.kind !== "add") throw new Error(`${muscle} opens ${fix.kind}`);
        expect(fix.muscle).not.toBe(muscle);
        const named = exercises.find((x) => detail!.startsWith(x.name))!;
        expect(named.muscleGroup).toBe(fix.muscle);
        expect(directMuscles(named.id)).toContain(muscle);
        expect(available({ ...profile, excluded }, named.id)).toBe(true);
      }
    });

    it("stays with the own group while one lift there can be used", () => {
      const gap = gapOf("biceps", without("biceps", "cable-curl"));
      expect(gap.fix).toMatchObject({ kind: "add", muscle: "biceps" });
      expect(gap.detail).not.toContain("Hammer Curl");
    });

    it("opens settings when the lift elsewhere is avoided too", () => {
      const gap = gapOf("biceps", [...without("biceps"), "hammer-curl"]);
      expect(gap).toMatchObject({
        id: "gap:biceps:false",
        text: "No lift you can use trains it directly.",
        fix: { kind: "settings" },
      });
    });

    it("lists every usable lift that trains it, the own group first", () => {
      const usable = eligibleExercises(profile).map(({ id }) => id);
      for (const muscle of ["biceps", "chest", "quads", "back"] as const) {
        const options = directOptions(profile, muscle);
        const ids = options.map(({ id }) => id);
        const own = options.map((x) => x.muscleGroup === muscle);
        expect([...ids].sort()).toEqual(
          usable.filter((id) => directMuscles(id).includes(muscle)).sort(),
        );
        // Each of the two parts keeps the order of the library.
        const from = own.filter(Boolean).length;
        expect(own.slice(0, from)).not.toContain(false);
        for (const part of [ids.slice(0, from), ids.slice(from)])
          expect(part).toEqual(usable.filter((id) => part.includes(id)));
      }
      const biceps = directOptions(profile, "biceps").map(({ id }) => id);
      expect(biceps.indexOf("hammer-curl")).toBeGreaterThan(
        biceps.indexOf("cable-curl"),
      );
      expect(directOptions(profile, "back").map(({ id }) => id)).not.toContain(
        "deadlift",
      );
    });

    it("has nothing to list or to get when only avoided lifts are left", () => {
      const excluded = [...without("biceps"), "hammer-curl"];
      const avoids = { ...profile, excluded };
      expect(directOptions(avoids, "biceps")).toEqual([]);
      expect(equipmentForDirect(avoids, "biceps")).toBeNull();
    });

    it("names what a lift of another muscle needs", () => {
      const without = (item: string, ...keep: string[]) => ({
        ...profile,
        accessories: profile.accessories!.filter((x) => x !== item),
        excluded: exercises
          .filter(({ id }) => directMuscles(id).includes("chest"))
          .map(({ id }) => id)
          .filter((id) => !keep.includes(id)),
      });
      expect(equipmentForDirect(without("dip_bars", "dip"), "chest")).toBe(
        "dip bars",
      );
      const bench = { ...without("", "close-grip-bench"), equipment: [] };
      expect(equipmentForDirect(bench, "chest")).toMatch(/barbell/);
    });

    it("never takes a deadlift for back work", () => {
      const only = without("back", "deadlift");
      expect(gapOf("back", only)).toMatchObject({
        id: "gap:back:false",
        text: "No lift you can use trains it directly.",
        detail: "Allow a lift you avoid, or set it to Off.",
        fix: { kind: "settings" },
      });
      // Nor is a barbell worth getting for it.
      const machines = gapOf("back", only, { equipment: ["machine"] });
      expect(machines.detail).toBe("Allow a lift you avoid, or set it to Off.");
      const row = gapOf("back", without("back", "deadlift", "cable-pullover"), {
        equipment: ["barbell"],
      });
      expect(row.fix).toEqual({ kind: "settings" });
      expect(row.detail).toMatch(
        /^Add .*cable.*, or allow a lift you avoid\.$/,
      );
    });
  });

  it("puts a lift without a match first, and it cannot be waved away", () => {
    const plan = week([[...UPPER, ""], LOWER], { minutes: 30 });
    const [first] = observe(plan, { d0s6: "Belt squat" });
    expect(first).toMatchObject({
      text: "“Belt squat” isn’t counted yet.",
      blocks: true,
      fix: { kind: "lift", dayId: "d0", slotId: "d0s6" },
    });
  });

  it("tells an avoided lift from missing equipment, once per lift", () => {
    const plan = week([UPPER, LOWER, UPPER], {
      excluded: ["cable-curl"],
      accessories: profile.accessories!.filter((a) => a !== "rack"),
    });
    const found = observe(plan).filter(({ id }) => id.startsWith("equipment"));
    expect(found.map(({ text }) => text)).toEqual([
      "Barbell Bench Press needs something you left out.",
      "Cable Curl is on your avoid list.",
      "Back Squat needs something you left out.",
    ]);
    expect(found[0]).toMatchObject({
      detail: "Missing: rack.",
      dayIds: ["d0", "d2"],
    });
  });

  it("recounts the day for the set it suggests to drop", () => {
    const plan = week([UPPER, LOWER], { minutes: 45 });
    const [upper, lower] = observe(plan).filter(({ id }) =>
      id.startsWith("time"),
    );
    expect(upper.text).toBe("~56 min, 11 over your limit.");
    expect(upper.detail).toBe(
      "One fewer Lat Pulldown set saves ~3 min and leaves 8 over.",
    );
    expect(lower.text).toBe("~46 min, 1 over your limit.");
    expect(lower.detail).toBe("One fewer Romanian Deadlift set saves ~3 min.");
    // Each place in the week has its own limit.
    const dated = week([UPPER, LOWER], {
      schedule: [
        { weekday: 0, minutes: 90 },
        { weekday: 3, minutes: 40 },
      ],
    });
    expect(
      observe(dated)
        .filter(({ id }) => id.startsWith("time"))
        .map(({ place }) => place),
    ).toEqual(["Day 2"]);
  });

  it("spares focus work, and has no set to drop when each lift has one", () => {
    const [day] = week([["lat-pulldown", "cable-curl"]]).days;
    expect(cheapestCut(day)!.slot.exerciseId).toBe("lat-pulldown");
    expect(
      cheapestCut(day, (s) => s.exerciseId === "lat-pulldown")!.slot.exerciseId,
    ).toBe("cable-curl");
    expect(cheapestCut(week([[["cable-curl", 1]]]).days[0])).toBeNull();
  });

  it("mentions an order only when an early lift tires a later one", () => {
    const plan = week([["cable-curl", "seated-cable-row"], LOWER]);
    const order = observe(plan).find(({ id }) => id.startsWith("order"))!;
    expect(order.text).toMatch(/^Cable Curl comes before Seated Cable Row/);
    expect(order.fix).toEqual({ kind: "order", dayId: "d0" });
    expect(kinds(week([UPPER, LOWER]))).not.toContain("order");
  });

  it("notices too much in a week, in a workout and in one lift", () => {
    const plan = week([
      [
        ["leg-extension", 10],
        ["back-squat", 4],
      ],
      [["leg-press", 6]],
    ]);
    const text = observe(plan).map((x) => x.text);
    expect(text).toContain("20 direct sets. The planning range ends at 18.");
    expect(text).toContain("14 quads sets in one workout.");
    expect(text).toContain("10 sets of Leg Extension.");
  });

  it("offers to compare days for a lift that another day can take", () => {
    const heavy: [string, number][] = [
      ["leg-extension", 6],
      ["back-squat", 6],
      ["leg-press", 6],
    ];
    const crowd = (plan: Plan) =>
      observe(plan).find(({ id }) => id.startsWith("day:d0:quads"))!;
    expect(crowd(week([heavy, UPPER]))).toMatchObject({
      detail: expect.stringMatching(/Another day could take Leg Press\.$/),
      action: "Compare days",
      fix: { kind: "lift", dayId: "d0", slotId: "d0s2", move: true },
    });
    // One that every day has cannot go anywhere, and the only one stays.
    for (const plan of [
      week([heavy, ["leg-press"]]),
      week([[["leg-press", 10]], UPPER], { volume: "lean" }),
    ])
      expect(crowd(plan)).toMatchObject({
        action: "See quads lifts",
        fix: { kind: "muscle", muscle: "quads" },
      });
  });

  it("checks real weekdays into the next week", () => {
    const plan = week([LOWER, UPPER, LOWER], { schedule: at([0, 3, 6]) });
    const [pair] = observe(plan).filter(({ id }) => id.startsWith("dated"));
    expect(pair.text).toBe(
      "Quads, hamstrings and calves on Sunday and Monday.",
    );
    expect(pair.dayIds).toEqual(["d2", "d0"]);
    expect(
      kinds(week([LOWER, UPPER, LOWER], { schedule: at([0, 2, 4]) })),
    ).not.toContain("dated");
  });

  it("claims no rest days without weekdays", () => {
    const [rest] = observe(week([UPPER, LOWER, LOWER])).filter(({ id }) =>
      id.startsWith("undated"),
    );
    expect(rest.text).toBe(
      "Days 2 and 3 both train quads, hamstrings and calves.",
    );
    expect(rest.detail).toBe(
      "Rest days are unknown until you choose weekdays.",
    );
    expect(kinds(week([UPPER, LOWER, UPPER, LOWER]))).not.toContain("undated");
  });

  it("spares a lift whose second muscle is the focus", () => {
    const cutOn = (lifts: string[], focus: Muscle) =>
      observe(
        week([lifts.map((id) => [id, 5]), LOWER], {
          minutes: 20,
          goal: "specialize",
          priorities: { ...profile.priorities, [focus]: "emphasize" },
        }),
      ).find(({ id }) => id.startsWith("time:d0"))!.fix;
    const cuts = (slotId: string) => ({ kind: "lift", dayId: "d0", slotId });
    // The later one of two that save the same goes first, unless it is spared.
    const arms = ["reverse-curl", "hammer-curl"];
    expect(cutOn(arms, "quads")).toEqual(cuts("d0s1"));
    expect(cutOn(arms, "biceps")).toEqual(cuts("d0s0"));
    for (const press of ["dip", "close-grip-bench"]) {
      const lifts = ["overhead-press", press];
      expect(cutOn(lifts, "chest")).toEqual(cuts("d0s0"));
      expect(cutOn(lifts, "triceps")).toEqual(cuts("d0s0"));
    }
    // A deadlift is no back work, so a focus on the back does not spare it.
    expect(cutOn(["seated-cable-row", "deadlift"], "back")).toEqual(
      cuts("d0s1"),
    );
  });

  it("calls a workout crowded from the same number as the review", () => {
    const crowd = (sets: number, patch: Partial<Profile>) =>
      observe(
        week(
          [
            [
              ["leg-extension", 6],
              ["leg-press", sets - 6],
            ],
            UPPER,
          ],
          patch,
        ),
      ).find(({ id }) => id.startsWith("day:d0:quads"));
    for (const [patch, most] of [
      [{ experience: "beginner", volume: "lean" }, 8],
      [{ experience: "beginner", volume: "standard" }, 10],
      [{ experience: "beginner", volume: "high" }, 12],
      [{ experience: "intermediate", volume: "lean" }, 8],
      [{ experience: "intermediate", volume: "standard" }, 10],
      [{ experience: "intermediate", volume: "high" }, 12],
    ] as const) {
      expect(crowd(most, patch)).toBeUndefined();
      expect(crowd(most + 1, patch)).toMatchObject({
        text: `${most + 1} quads sets in one workout.`,
        detail: `Formline plans up to ${most}. Another day could take Leg Press.`,
      });
    }
  });

  it("counts a dip for the chest, and never crowds a chest day with it", () => {
    const chest = (lifts: [string, number][]) =>
      observe(week([lifts, LOWER])).find(({ id }) =>
        id.startsWith("day:d0:chest"),
      );
    for (const press of ["dip", "close-grip-bench"]) {
      expect(
        chest([
          ["barbell-bench-press", 6],
          [press, 6],
        ]),
      ).toBeUndefined();
      // Its sets are in the total, but another lift is the one to move.
      expect(
        chest([
          ["barbell-bench-press", 6],
          ["cable-fly", 5],
          [press, 3],
        ]),
      ).toMatchObject({
        text: "14 chest sets in one workout.",
        detail: expect.stringMatching(/could take Cable Fly\.$/),
        fix: { slotId: "d0s1", move: true },
      });
    }
  });

  it("finds the crowded days that the review finds", () => {
    // Every lift that counts for more or less than its own muscle, and some
    // that do not, next to one it could crowd a day with.
    const pairs = [
      "deadlift",
      "bulgarian-split-squat",
      "hammer-curl",
      "close-grip-bench",
      "dip",
      "cable-fly",
      "seated-cable-row",
    ].flatMap((id) =>
      [
        "barbell-bench-press",
        "triceps-pushdown",
        "cable-curl",
        "reverse-curl",
        "leg-press",
        "hip-thrust",
        "lat-pulldown",
      ].flatMap((other) => [3, 6].map((sets) => ({ id, other, sets }))),
    );
    let found = 0;
    for (const experience of ["beginner", "intermediate"] as const)
      for (const { id, other, sets } of pairs) {
        const plan = week(
          [
            [
              [other, 6],
              [id, sets],
            ],
            LOWER,
          ],
          { experience },
        );
        const draft = { ...createDraft(2, null), plan };
        const { findings } = review(draft);
        const crowds = findings.filter(({ kind }) => kind === "crowded");
        const said = crowds.map(({ dayIds, muscle }) => `${dayIds}:${muscle}`);
        // The review leaves out what two lifts with one job say already.
        const joined = findings
          .filter(({ kind }) => kind === "same-job")
          .map(({ dayIds, muscle }) => `${dayIds}:${muscle}`);
        const hints = observe(plan).filter((x) => x.id.startsWith("day:"));
        const here = hints
          .map(({ dayIds, muscle }) => `${dayIds}:${muscle}`)
          .filter((x) => !joined.includes(x));
        expect(here, `${other} and ${id}`).toEqual(said);
        // Both name every direct set, and the same limit.
        for (const { muscle, text } of crowds) {
          const hint = hints.find((x) => x.muscle === muscle)!;
          const [sets] = /^\d+/.exec(hint.text)!;
          const [limit] = /^Formline plans up to \d+\./.exec(hint.detail!)!;
          expect(text).toContain(` has ${sets} direct sets for `);
          expect(text).toContain(limit);
        }
        found += said.length;
      }
    expect(found).toBeGreaterThan(10);
  });

  describe("days in a row", () => {
    const schedule = at([0, 1, 4]);
    const dated = (a: string[], b: string[]) =>
      observe(week([a, b, ["leg-extension"]], { schedule }))
        .filter(({ id }) => id.startsWith("dated"))
        .map(({ text }) => text);

    it("go by every muscle that a lift trains directly", () => {
      expect(dated(["hammer-curl"], ["cable-curl"])).toEqual([
        "Biceps on Monday and Tuesday.",
      ]);
      for (const press of ["dip", "close-grip-bench"]) {
        expect(dated([press], ["pec-deck"])).toEqual([
          "Chest on Monday and Tuesday.",
        ]);
        expect(dated([press], ["triceps-pushdown"])).toEqual([
          "Triceps on Monday and Tuesday.",
        ]);
      }
      expect(dated(["bulgarian-split-squat"], ["hip-thrust"])).toEqual([
        "Glutes on Monday and Tuesday.",
      ]);
    });

    it("take a deadlift for a hinge and never for back work", () => {
      const text = "Hip hinges on Monday and Tuesday.";
      expect(dated(["deadlift"], ["seated-cable-row"])).toEqual([]);
      expect(dated(["lat-pulldown"], ["deadlift"])).toEqual([]);
      expect(dated(["deadlift"], ["romanian-deadlift"])).toEqual([text]);
      expect(dated(["db-romanian-deadlift"], ["deadlift"])).toEqual([text]);
      expect(dated(["deadlift"], ["deadlift"])).toEqual([text]);
      // Two that train the hamstrings say so, and it is said once.
      for (const more of [[], ["deadlift"]])
        expect(
          dated(["romanian-deadlift", ...more], ["stiff-leg-deadlift"]),
        ).toEqual(["Hamstrings on Monday and Tuesday."]);
    });

    it("say the same without weekdays", () => {
      const rest = (a: string[], b: string[]) =>
        observe(week([a, b])).find(({ id }) => id.startsWith("undated"))?.text;
      expect(rest(["deadlift"], ["seated-cable-row"])).toBeUndefined();
      expect(rest(["deadlift"], ["romanian-deadlift"])).toBe(
        "Days 1 and 2 both train hip hinges.",
      );
      expect(rest(["hammer-curl"], ["cable-curl"])).toBe(
        "Days 1 and 2 both train biceps.",
      );
    });

    it("keep the ID that an answer was stored under", () => {
      const plan = week([UPPER, UPPER, LOWER], { schedule });
      expect(observe(plan).map(({ id }) => id)).toContain(
        "dated:Monday:Tuesday:chest,back,side delts,biceps,triceps",
      );
    });
  });

  it("copes with a week that has nothing in it", () => {
    expect(observe(week([[], []]))).toEqual([]);
  });
});

describe("lifts that do the same job", () => {
  const PRESSES = [
    "barbell-bench-press",
    "incline-dumbbell-press",
    "machine-chest-press",
  ];
  const said = (plan: Plan) =>
    observe(plan).filter(({ id }) => id.startsWith("repeat"));

  it("counts them and names them on the day they are on", () => {
    const plan = week([
      LOWER,
      [PRESSES[0], "seated-cable-row", [PRESSES[1], 4], [PRESSES[2], 2]],
    ]);
    const before = JSON.stringify(plan);
    const all = said(plan);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      place: "Day 2",
      dayIds: ["d1"],
      text: "Three chest presses, 9 sets.",
      detail:
        "Barbell Bench Press, Incline Dumbbell Press and Machine Chest Press. Keep them if that is your plan.",
      action: "See other chest lifts",
      fix: { kind: "repeat", id: all[0].id },
    });
    expect(all[0].blocks).toBeUndefined();
    expect(repeats(plan)[0]).toMatchObject({ id: all[0].id, sets: 9 });
    expect(JSON.stringify(plan)).toBe(before);
    expect(said(week([[...PRESSES, "push-up"], []]))[0].text).toBe(
      "Four chest presses, 12 sets.",
    );
  });

  it("needs three on one day with one muscle and one movement", () => {
    for (const days of [
      // Two on one day and one on another.
      [PRESSES.slice(0, 2), PRESSES.slice(2)],
      // A fly is for the chest and moves another way.
      [[...PRESSES.slice(0, 2), "cable-fly"], LOWER],
      // A close-grip bench is the same movement and counts for the triceps.
      [[...PRESSES.slice(0, 2), "close-grip-bench"], LOWER],
      // One hinge is for the back, the others for the hamstrings.
      [["deadlift", "romanian-deadlift", "stiff-leg-deadlift"], UPPER],
      // Curls all of them, two for the biceps and two for the forearms.
      [["cable-curl", "barbell-curl", "hammer-curl", "reverse-curl"], LOWER],
      [UPPER, LOWER],
    ])
      expect(said(week(days))).toEqual([]);
  });

  it("waits for a day with a name that has no match, and not for the week", () => {
    expect(said(week([PRESSES, []]))).toHaveLength(1);
    expect(said(week([[...PRESSES, ""], LOWER]))).toEqual([]);
    expect(said(week([PRESSES, ["back-squat", ""]]))).toHaveLength(1);
  });

  it("is about these lifts and sets, in whatever order", () => {
    const [{ id }] = said(week([PRESSES, []]));
    const idOf = (...days: Parameters<typeof week>[0]) =>
      said(week(days))[0].id;
    expect(idOf([PRESSES[2], "cable-curl", PRESSES[0], PRESSES[1]], [])).toBe(
      id,
    );
    expect(idOf([[PRESSES[0], 4], PRESSES[1], PRESSES[2]], [])).not.toBe(id);
    expect(idOf([...PRESSES, "push-up"], [])).not.toBe(id);
    expect(idOf([PRESSES[0], PRESSES[1], "push-up"], [])).not.toBe(id);
  });

  it("offers only what can be used, moves another way and is not there yet", () => {
    const others = (lifts: string[], patch: Partial<Profile> = {}) =>
      repeats(week([lifts, []], patch))[0].others.map((x) => x.id);
    expect(others(PRESSES).sort()).toEqual(["cable-fly", "pec-deck"]);
    expect(others([...PRESSES, "pec-deck"])).toEqual(["cable-fly"]);
    expect(others(PRESSES, { excluded: ["cable-fly"] })).toEqual(["pec-deck"]);
    const none = { equipment: ["barbell", "dumbbell"] } as const;
    const limited = week([PRESSES, []], { equipment: [...none.equipment] });
    expect(repeats(limited)[0].others).toEqual([]);
    expect(said(limited)[0].action).toBe("See these lifts");
  });

  it("has a name for every kind the library can repeat", () => {
    const kinds = new Map<string, string[]>();
    for (const x of exercises) {
      const kind = `${x.muscleGroup}:${pattern(x.id)}`;
      kinds.set(kind, [...(kinds.get(kind) ?? []), x.id]);
    }
    const many = [...kinds.values()].filter((ids) => ids.length > 2);
    expect(many.length).toBeGreaterThan(8);
    for (const ids of many) {
      const [{ title, slots }] = repeats(week([ids, []]));
      expect(slots).toHaveLength(ids.length);
      expect(title).toMatch(/^(Three|Four|Five|Six|Seven) /);
      expect(title).not.toMatch(/one movement|undefined/);
    }
  });
});

describe("what more work on a day would add", () => {
  const PRESSES = [
    "barbell-bench-press",
    "incline-dumbbell-press",
    "machine-chest-press",
  ];
  const LEGS = ["back-squat", "leg-extension"];
  const more = (before: Plan, after: Plan) =>
    sideEffects(before, after, "d1", "chest");

  it("tells of repeated lifts, also when another day has the same", () => {
    const text = "Three chest presses, 9 sets.";
    for (const other of [LEGS, PRESSES]) {
      const before = week([other, PRESSES.slice(0, 2)]);
      const after = week([other, PRESSES]);
      expect(more(before, after)).toContain(text);
      // It is no news on a day that has them already.
      expect(more(after, after)).toEqual([]);
    }
  });

  it("tells of a crowded day, also when another day is as crowded", () => {
    const many = (sets: number): [string, number][] => [
      ["barbell-bench-press", 6],
      ["pec-deck", sets],
    ];
    const text = "12 chest sets in one workout.";
    for (const other of [LEGS, many(6)]) {
      const before = week([other, many(1)]);
      const after = week([other, many(6)]);
      expect(more(before, after)).toContain(text);
      expect(more(after, after)).toEqual([]);
    }
  });

  it("tells of days in a row only when that is new", () => {
    const schedule = at([0, 1, 4]);
    const text = "Chest on Monday and Tuesday.";
    const lone = [PRESSES[0]];
    const before = week([lone, LEGS, LEGS], { schedule });
    const after = week([lone, [...LEGS, PRESSES[1]], LEGS], { schedule });
    expect(more(before, after)).toEqual([text]);
    const both = week([lone, [...LEGS, ...PRESSES.slice(1)], LEGS], {
      schedule,
    });
    expect(more(after, both)).toEqual([]);
  });

  it("tells of days in a row for all that the new lift trains", () => {
    const schedule = at([0, 1, 4]);
    const adds = (there: string, lift: string, muscle: Muscle) =>
      sideEffects(
        week([[there], LEGS, LEGS], { schedule }),
        week([[there], [...LEGS, lift], LEGS], { schedule }),
        "d1",
        muscle,
      );
    // The muscle is the one in the library, as Move to day asks for it.
    expect(adds("cable-curl", "hammer-curl", "forearms")).toEqual([
      "Biceps on Monday and Tuesday.",
    ]);
    expect(adds("pec-deck", "dip", "triceps")).toEqual([
      "Chest on Monday and Tuesday.",
    ]);
    expect(adds("romanian-deadlift", "deadlift", "back")).toEqual([
      "Hip hinges on Monday and Tuesday.",
    ]);
    expect(adds("seated-cable-row", "deadlift", "back")).toEqual([]);
  });

  it("stays quiet when two days in a row only share less", () => {
    const schedule = at([0, 1, 4]);
    const both = [PRESSES[0], "cable-curl"];
    const before = week([both, both, LEGS], { schedule });
    const after = week([both, [PRESSES[0], "pec-deck"], LEGS], { schedule });
    expect(more(before, after)).toEqual([]);
  });
});
