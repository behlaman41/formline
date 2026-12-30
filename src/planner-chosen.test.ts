import { describe, expect, it } from "vitest";
import { exercises, type Muscle, type Plan, type Profile } from "./model";
import { directMuscles } from "./movements";
import { observe } from "./builder/observations";
import { review } from "./builder/review";
import { createDraft } from "./builder/model";
import { currentSchedule, keepWorkouts, planWarnings } from "./planner";
import { CHOSEN_REASON, defaultProfile, shortfall } from "./planning/dose";
import { applySetup, missingFocus } from "./setup/equipment";
import { planShortfall } from "./setup/volume-meta";

/* What a week that someone built says once it is saved. It counts as the
   builder does. The same week without the reason is one of the planner's. */

const base: Profile = {
  ...applySetup(defaultProfile(), {}),
  volume: "standard",
};
type Lift = [id: string, sets: number];
const chosen = (days: Lift[][], patch: Partial<Profile> = {}): Plan => ({
  name: "My split",
  profile: { ...base, days: days.length, minutes: 90, ...patch },
  days: days.map((lifts, i) => ({
    id: `d${i + 1}`,
    name: `Day ${i + 1}`,
    slots: lifts.map(([exerciseId, sets], j) => ({
      id: `d${i + 1}s${j + 1}`,
      exerciseId,
      sets,
    })),
  })),
  reasons: [CHOSEN_REASON],
  warnings: [],
});
const generated = (plan: Plan): Plan => ({ ...plan, reasons: [] });
const notes = (plan: Plan) => planWarnings(plan).join("\n");
/** Avoids every lift that trains the muscle directly or is listed under it. */
const without = (muscle: Muscle, ...keep: string[]) => ({
  excluded: exercises
    .filter(
      (x) => x.muscleGroup === muscle || directMuscles(x.id).includes(muscle),
    )
    .map((x) => x.id)
    .filter((id) => !keep.includes(id)),
});
const levels = (patch: Partial<Profile["priorities"]>) => ({
  priorities: { ...base.priorities, ...patch },
});
const shortOf = (plan: Plan, muscle: Muscle) =>
  planShortfall(plan)?.short.find((x) => x.muscle === muscle);

describe("which lifts can train a muscle", () => {
  const LEGS: Lift[] = [
    ["back-squat", 4],
    ["romanian-deadlift", 4],
  ];

  it("has none for the back when only the Deadlift is left", () => {
    const plan = chosen([LEGS, LEGS], without("back", "deadlift"));
    const gap = observe(plan).find((x) => x.id.startsWith("gap:back"))!;
    expect(gap.text).toBe("No lift you can use trains it directly.");
    expect(notes(plan)).not.toMatch(/back 0 of/);
    expect(notes(plan)).toContain("No available exercise for back.");
    expect(notes(plan)).toContain(
      "Every lift that trains back directly is on your avoid list.",
    );
    expect(notes(plan)).not.toMatch(/would allow Deadlift|for back, +would/i);
    expect(shortOf(plan, "back")).toBeUndefined();
    // The planner does have one for it.
    expect(notes(generated(plan))).toMatch(/back 0 of/);
  });

  it.each([
    ["biceps", "hammer-curl"],
    ["chest", "dip"],
    ["chest", "close-grip-bench"],
    ["quads", "bulgarian-split-squat"],
  ] as const)("has one for %s when only %s is left", (muscle, lift) => {
    const only = without(muscle, lift);
    const none = chosen([[["lat-pulldown", 3]], [["lat-pulldown", 3]]], only);
    expect(notes(none)).not.toMatch(
      new RegExp(`No available exercise for [^.]*${muscle}|Every ${muscle}`),
    );
    expect(shortOf(none, muscle)).toMatchObject({ planned: 0 });
    expect(notes(none)).toMatch(new RegExp(`${muscle} 0 of`));
    expect(notes(generated(none))).toContain(
      `Every ${muscle} exercise is on your avoid list.`,
    );

    const some = chosen([[[lift, 3]], [["lat-pulldown", 3]]], only);
    expect(shortOf(some, muscle)).toMatchObject({ planned: 3 });
    expect(notes(some)).toMatch(new RegExp(`${muscle} 3 of`));
    expect(
      shortfall(some.profile, some.days).some((x) => x.muscle === muscle),
    ).toBe(false);
  });

  it("names what a lift of another muscle needs, too", () => {
    const plan = chosen([LEGS, LEGS], {
      ...without("chest", "dip"),
      accessories: base.accessories!.filter((x) => x !== "dip_bars"),
    });
    expect(notes(plan)).toContain("For chest, dip bars would allow Dip.");
  });
});

describe("too much chest work", () => {
  const ceilings = (plan: Plan) => {
    const draft = { ...createDraft(plan.days.length, null), plan };
    return review(draft).findings.filter((x) =>
      ["ceiling", "crowded"].includes(x.kind),
    );
  };
  const looks = (plan: Plan) =>
    observe(plan).filter((x) => /^(most:chest|day:.*:chest)/.test(x.id));

  it("is not made of dips in the week of a beginner", () => {
    const week = (presses: number): Plan =>
      chosen(
        [
          [
            ["barbell-bench-press", 5],
            ["incline-dumbbell-press", 4],
          ],
          [
            ["machine-chest-press", 4],
            ["pec-deck", presses - 13],
            ["dip", 3],
          ],
        ],
        { experience: "beginner" },
      );
    expect(ceilings(week(17)).map((x) => x.id)).toEqual([]);
    expect(looks(week(17))).toEqual([]);
    // One more is too much, and then the text has every direct set.
    expect(ceilings(week(18)).map((x) => x.id)).toContain("ceiling:chest");
    expect(looks(week(18)).map((x) => x.text)).toContain(
      "21 direct sets. The planning range ends at 17.",
    );
  });

  it.each(["dip", "close-grip-bench"])("is not made of %s on a day", (lift) => {
    const week = (presses: number): Plan =>
      chosen([
        [
          ["barbell-bench-press", 4],
          ["incline-dumbbell-press", presses - 4],
          [lift, 3],
        ],
        [["back-squat", 4]],
      ]);
    const note = /Day 1 has \d+ chest sets/;
    expect(ceilings(week(8))).toEqual([]);
    expect(looks(week(8))).toEqual([]);
    expect(notes(week(8))).not.toMatch(note);
    const over = week(11);
    expect(ceilings(over).length).toBeGreaterThan(0);
    expect(looks(over)).toHaveLength(1);
    expect(notes(over)).toContain("Day 1 has 14 chest sets.");
    expect(notes(generated(over))).toContain("Day 1 has 11 chest sets.");
  });
});

describe("what a lift is there for", () => {
  const arms = levels({
    biceps: "emphasize",
    forearms: "off",
    triceps: "grow",
  });
  const CURL: Lift = ["hammer-curl", 3];

  it("names the muscle that wants the curls on a mixed day", () => {
    const day: Lift[] = [
      ["barbell-bench-press", 3],
      ["lat-pulldown", 3],
      ["db-lateral-raise", 3],
      ["triceps-pushdown", 3],
      CURL,
    ];
    const plan = chosen([day, [["back-squat", 4]]], {
      ...arms,
      splitStyle: "focused",
    });
    expect(notes(plan)).toContain(
      "Day 1 mixes chest, back, side delts, biceps and triceps.",
    );
    expect(notes(generated(plan))).toMatch(/Day 1 mixes [^.]*forearms/);
  });

  it("does not leave out a curl for a focus to save time", () => {
    const plan = chosen(
      [[["lat-pulldown", 3], ["face-pull", 3], CURL], [["back-squat", 3]]],
      arms,
    );
    const tight = { ...plan, profile: { ...plan.profile, minutes: 30 } };
    for (let minutes = 20; minutes < 60; minutes++) {
      tight.profile.minutes = minutes;
      expect(notes(tight)).not.toContain("Leaving out Hammer Curl");
    }
    const said = Array.from({ length: 40 }, (_, i) =>
      notes(
        generated({
          ...plan,
          profile: { ...plan.profile, minutes: 20 + i },
        }),
      ),
    );
    expect(said.join()).toContain("Leaving out Hammer Curl");
  });

  it("knows after new goals that a cut can add sets for it", () => {
    const off = Object.fromEntries(
      Object.keys(base.priorities).map((m) => [m, "off"]),
    ) as Profile["priorities"];
    const plan = chosen([[CURL], [CURL]]);
    const next: Profile = {
      ...plan.profile,
      priorities: { ...off, biceps: "grow" },
      cutting: true,
      allowCutAdditions: true,
    };
    const more = "Formline can suggest extra sets";
    expect(keepWorkouts(plan, next).reasons.join()).toContain(more);
    expect(keepWorkouts(generated(plan), next).reasons.join()).not.toContain(
      more,
    );
  });
});

describe("days in a row, once the week is edited", () => {
  const dated = (days: Lift[][], patch: Partial<Profile> = {}) =>
    chosen(days, {
      schedule: days.map((_, weekday) => ({ weekday, minutes: 60 })),
      ...patch,
    });
  const said = (plan: Plan) => currentSchedule(plan).slice(1).join("\n");

  it("has the curls in common, and no back work from deadlifts", () => {
    const plan = dated([
      [
        ["hammer-curl", 3],
        ["deadlift", 3],
      ],
      [
        ["cable-curl", 3],
        ["deadlift", 3],
      ],
    ]);
    expect(said(plan)).toContain("You train biceps on Mon and Tue");
    expect(said(plan)).not.toContain("back on Mon");
    expect(said(generated(plan))).toContain("You train back on Mon and Tue");
  });

  it("names every muscle that the builder does", () => {
    const plan = dated([
      [
        ["dip", 3],
        ["bulgarian-split-squat", 3],
      ],
      [
        ["barbell-bench-press", 3],
        ["leg-extension", 3],
      ],
    ]);
    const look = observe(plan).find((x) => x.id.startsWith("dated"));
    for (const muscle of ["chest", "quads"]) {
      expect(said(plan)).toMatch(new RegExp(`You train .*${muscle}.* on Mon`));
      expect(look!.text.toLowerCase()).toContain(muscle);
    }
    expect(said(generated(plan))).toContain("No muscle gets direct work on");
  });

  it("warns a focus on biceps that rows come the day before", () => {
    const plan = dated(
      [[["seated-cable-row", 3]], [["hammer-curl", 3]]],
      levels({ biceps: "emphasize" }),
    );
    expect(said(plan)).toContain(
      "You train biceps on Tue after pulling on Mon",
    );
    expect(said(generated(plan))).not.toContain("biceps on Tue");
  });
});

describe("two hinge days in a row, once the week is saved", () => {
  const week = (a: string, b: string, dates = true) =>
    chosen(
      [[[a, 3]], [[b, 3]], [["pec-deck", 3]]],
      dates
        ? { schedule: [0, 1, 4].map((weekday) => ({ weekday, minutes: 60 })) }
        : {},
    );
  const said = (plan: Plan) =>
    planWarnings(plan).filter((x) => x.includes("hip hinges"));

  it("says so among the notes, as the builder does", () => {
    for (const [a, b] of [
      ["deadlift", "deadlift"],
      ["deadlift", "romanian-deadlift"],
      ["db-romanian-deadlift", "deadlift"],
    ]) {
      const plan = week(a, b);
      expect(said(plan)).toEqual([
        "You train hip hinges on Mon and Tue, with no rest day between. Allow more time if you still feel tired.",
      ]);
      expect(observe(plan).map((x) => x.text)).toContain(
        "Hip hinges on Monday and Tuesday.",
      );
      expect(said(generated(plan))).toEqual([]);
    }
  });

  it("says so without weekdays", () => {
    expect(said(week("deadlift", "romanian-deadlift", false))).toEqual([
      "Day 1 and Day 2 both train hip hinges. Rest days are unknown until you choose weekdays.",
    ]);
    const three = chosen([1, 2, 3].map((): Lift[] => [["deadlift", 2]]));
    expect(said(three)).toEqual([
      "Day 1 and Day 2 both train hip hinges. So do 2 other pairs of days in a row. Rest days are unknown until you choose weekdays.",
    ]);
  });

  it("is quiet where the builder is", () => {
    // Next to rows, with a day between, or with the hamstrings in common.
    for (const plan of [
      week("deadlift", "seated-cable-row"),
      week("romanian-deadlift", "stiff-leg-deadlift"),
      chosen([[["deadlift", 3]], [["deadlift", 3]]], {
        schedule: [0, 3].map((weekday) => ({ weekday, minutes: 60 })),
      }),
    ]) {
      expect(said(plan)).toEqual([]);
      expect(
        observe(plan)
          .map((x) => x.text)
          .join(),
      ).not.toMatch(/hip hinges/i);
    }
  });
});

it("asks about a focus that nothing trains directly, after new goals", () => {
  const plan = chosen([[["hammer-curl", 3]], [["deadlift", 3]]]);
  const next = (p: Plan) =>
    keepWorkouts(p, {
      ...p.profile,
      ...levels({ biceps: "emphasize", back: "emphasize" }),
    });
  expect(missingFocus(next(plan))).toEqual(["back"]);
  expect(missingFocus(next(generated(plan)))).toEqual(["biceps"]);
});
