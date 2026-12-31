import { describe, expect, it } from "vitest";
import { accessories, muscles, volumeLevels } from "../model";
import type { Day, Muscle, Plan, Profile } from "../model";
import { dayMinutes, defaultProfile, generatePlan } from "../planner";
import { LEGS, ORDER, PULL, PUSH, THIGHS, TORSO, setsByMuscle } from "./dose";
import {
  isGeneratedName,
  optionLabels,
  planName,
  planWarnings,
} from "./explain";
import { splitOptions, whyFirst } from "./options";

function profile(
  changes: Partial<Profile> = {},
  focus: Muscle[] = [],
): Profile {
  const base: Profile = { ...defaultProfile(), accessories: [...accessories] };
  const priorities = { ...base.priorities };
  for (const m of focus) priorities[m] = "emphasize";
  return {
    ...base,
    goal: focus.length ? "specialize" : base.goal,
    priorities,
    ...changes,
    ...(changes.schedule && { days: changes.schedule.length }),
  };
}
const dates = (weekdays: number[], ...minutes: number[]) =>
  weekdays.map((weekday, i) => ({
    weekday,
    minutes: minutes[i] ?? minutes[0] ?? 60,
  }));
const total = (days: Day[], m: Muscle) => setsByMuscle(days)[m] ?? 0;
const members = (day: Day) => {
  const totals = setsByMuscle([day]);
  return ORDER.filter((m) => totals[m]);
};
const limit = (plan: Plan, i: number) =>
  plan.profile.schedule?.[i]?.minutes ?? plan.profile.minutes;
/** Not advice about a template's days, which a suggestion would not keep. */
const REMEDY =
  /more min per workout|another training day|More training days|new suggestion/;

/** Labels a note quotes, sentence by sentence. "it" is the week itself. */
function quoted(note: string): string[] {
  return note
    .split(/(?<=\.) /)
    .map((s) => s.replace(/^Recommended: /, ""))
    .flatMap((s) =>
      [
        /^Instead of (.+?): /,
        /^(.+?) (?:is here to compare|fits as much|trains more|uses more|fits more|puts fewer)/,
        /, and (.+?) (?:has no direct work|uses \d|fits \d)/,
        /back-to-back days than (.+)\.$/,
      ].flatMap((re) => re.exec(s)?.[1] ?? []),
    )
    .filter((label) => label !== "it");
}

/** The labels the cards can show are the ones the notes compare. */
function expectLabelsAgree(options: Plan[]) {
  const labels = optionLabels(options);
  expect(new Set(labels).size).toBe(labels.length);
  const first = quoted(options[0].reasons[0]);
  for (const label of first) expect(label).toBe(labels[1]);
  options.slice(1).forEach((o) => {
    expect(o.reasons[0].startsWith(`Instead of ${labels[0]}: `)).toBe(true);
    for (const label of quoted(o.reasons[0])) expect(labels).toContain(label);
  });
}

/** Rules every option keeps, however tight the week. */
function expectSound(options: Plan[]) {
  expect(options.length).toBeGreaterThan(0);
  expect(options.length).toBeLessThanOrEqual(3);
  for (const plan of options) {
    // The name a generated plan would have. Labels live only in the notes.
    expect(plan.name).toBe(planName(plan.profile, plan.days));
    expect(["flexible", "focused"]).toContain(plan.profile.splitStyle);
    expect(plan.warnings).toEqual(planWarnings(plan));
    plan.days.forEach((day, i) => {
      expect(day.slots.length).toBeGreaterThan(0);
      expect(dayMinutes(day)).toBeLessThanOrEqual(limit(plan, i));
      const ids = day.slots.map((s) => s.exerciseId);
      expect(new Set(ids).size).toBe(ids.length);
    });
  }
  // Never two options that only swap exercises: each day trains other muscles.
  const shapes = options.map((o) =>
    JSON.stringify(
      o.profile.schedule
        ? o.profile.schedule.map((d, i) => [d.weekday, members(o.days[i])])
        : o.days.map((d) => members(d).join()).sort(),
    ),
  );
  expect(new Set(shapes).size).toBe(options.length);
  expect(options[0].reasons[0]).toMatch(/^Recommended/);
  expectLabelsAgree(options);
  for (const o of options.slice(1))
    expect(o.reasons[0]).toMatch(/^Instead of /);
}

// Each call solves both styles, often at every level, so cold runs take seconds.
describe("splitOptions", { timeout: 60_000 }, () => {
  it.each([2, 3, 4, 5, 6])(
    "gives sound, distinct options for a balanced %i-day week",
    (days) => {
      const options = splitOptions(profile({ days }));
      expectSound(options);
      // Every default muscle has room somewhere at an hour a day.
      for (const m of ORDER)
        if (defaultProfile().priorities[m] !== "off")
          expect(total(options[0].days, m)).toBeGreaterThan(0);
    },
  );

  it.each([2, 3, 4, 5, 6])(
    "compares both styles for a %i-day chest focus",
    (days) => {
      const options = splitOptions(
        profile({ days, minutes: 60, experience: "advanced" }, ["chest"]),
      );
      expectSound(options);
      expect(options.length).toBeGreaterThan(1);
    },
  );

  it("offers a beginner's two days as full body, and something else", () => {
    const options = splitOptions(
      profile({ experience: "beginner", volume: "lean", days: 2 }),
    );
    expectSound(options);
    expect(options[0].name).toBe("Balanced growth");
    expect(options.length).toBe(2);
    expect(options[1].reasons[0]).toMatch(/^Instead of Full body: /);
  });

  it("recommends more back over more total sets when back is the focus", () => {
    // Proposal case 8: three 50-minute workouts, back first.
    const options = splitOptions(profile({ days: 3, minutes: 50 }, ["back"]));
    expectSound(options);
    const [best, other] = options;
    expect(best.profile.splitStyle).toBe("flexible");
    expect(other.profile.splitStyle).toBe("focused");
    expect(total(best.days, "back")).toBeGreaterThan(total(other.days, "back"));
    const sets = (p: Plan) => Object.values(setsByMuscle(p.days));
    expect(sets(other).reduce((a, b) => a! + b!, 0)).toBeGreaterThan(
      sets(best).reduce((a, b) => a! + b!, 0)!,
    );
    expect(best.reasons[0]).toMatch(
      new RegExp(`fits ${total(best.days, "back")} of \\d+ back sets`),
    );
    expect(other.reasons[0]).toContain(
      `back ${total(other.days, "back")} sets, not ${total(best.days, "back")}`,
    );
  });

  it("prefers focused days on a tie when specializing over four or more days", () => {
    // Proposal case 5: both styles fit every side-delt set in six days.
    const options = splitOptions(
      profile({ days: 6, minutes: 75, experience: "advanced" }, ["side_delts"]),
    );
    expectSound(options);
    expect(options[0].profile.splitStyle).toBe("focused");
    expect(options[0].reasons[0]).toContain("fits as much");
  });

  it("recommends a chosen style and keeps the others to compare", () => {
    for (const splitStyle of ["flexible", "focused"] as const) {
      const options = splitOptions(
        profile({ days: 3, minutes: 50, splitStyle }, ["back"]),
      );
      expectSound(options);
      expect(options[0].profile.splitStyle).toBe(splitStyle);
      expect(options[0].reasons[0]).toContain(`you chose ${splitStyle}`);
      expect(options.some((o) => o.profile.splitStyle !== splitStyle)).toBe(
        true,
      );
    }
  });

  it("is the engine's own week when that already uses every day", () => {
    const input = profile({ days: 5, minutes: 75, experience: "advanced" }, [
      "chest",
    ]);
    const [best] = splitOptions(input);
    const own = generatePlan({ ...input, splitStyle: best.profile.splitStyle });
    expect(best.days).toEqual(own.days);
    expect(best.profile).toEqual(own.profile);
  });

  it("uses every offered day when the same sets fit them", () => {
    // Proposal case 9: maintenance fits in three of four days.
    const input = profile({ goal: "maintain", days: 4, minutes: 45 });
    const usual = generatePlan(input);
    expect(usual.days.length).toBe(3);
    const options = splitOptions(input);
    expectSound(options);
    const [best] = options;
    expect(best.days.length).toBe(4);
    for (const m of ORDER)
      expect(total(best.days, m)).toBe(total(usual.days, m));
    expect(best.reasons[0]).toContain("uses 4 of your 4 days");
    const fewer = options.find((o) => o.days.length === 3)!;
    expect(fewer.reasons[0]).toContain("3 of 4 days, not 4");
  });

  it("never recommends fewer sets for a muscle at a higher level", () => {
    const inputs = [
      profile({ days: 3, minutes: 30 }),
      profile({ days: 3, minutes: 50 }, ["back"]),
      profile({ schedule: dates([0, 1, 3, 4, 6], 45, 75) }, ["chest"]),
      profile({ days: 2, minutes: 40, experience: "advanced" }, ["quads"]),
    ];
    for (const input of inputs) {
      const weeks = volumeLevels.map(
        (volume) => splitOptions({ ...input, volume })[0].days,
      );
      for (const m of muscles)
        for (let i = 1; i < weeks.length; i++)
          expect(total(weeks[i], m)).toBeGreaterThanOrEqual(
            total(weeks[i - 1], m),
          );
    }
  });

  it("keeps weekdays and says which ones a shorter option leaves free", () => {
    const schedule = dates([0, 2, 4, 5], 45, 60, 45, 90);
    const options = splitOptions(profile({ schedule }, ["chest"]));
    expectSound(options);
    for (const o of options) {
      expect(o.profile.schedule!.length).toBe(o.days.length);
      for (const d of o.profile.schedule!) expect(schedule).toContainEqual(d);
    }
  });

  it("is the same every time, whatever came before", () => {
    const input = profile({ days: 4, minutes: 45 }, ["biceps"]);
    const first = JSON.stringify(splitOptions(input));
    splitOptions(profile({ days: 4, minutes: 45, volume: "high" }));
    expect(JSON.stringify(splitOptions(input))).toBe(first);
  });

  it("gives nothing when no muscle is trained", () => {
    const priorities = Object.fromEntries(
      muscles.map((m) => [m, "off"]),
    ) as Profile["priorities"];
    expect(splitOptions(profile({ priorities }))).toEqual([]);
  });

  it("compares what can be trained and still names the rest", () => {
    // Dumbbells only, with no bench or support: no direct back work.
    const options = splitOptions(
      profile({ days: 3, equipment: ["dumbbell"], accessories: [] }),
    );
    expectSound(options);
    for (const o of options) {
      expect(total(o.days, "back")).toBe(0);
      expect(o.warnings.join(" ")).toContain("No available exercise for back");
    }
  });
});

describe("splitOptions with a template", { timeout: 60_000 }, () => {
  const MASKS: Record<string, readonly Muscle[]> = {
    "Full body": ORDER,
    Upper: ORDER.filter((m) => !LEGS.includes(m)),
    Lower: [...LEGS, "abs"],
    Legs: [...LEGS, "abs"],
    Push: [...PUSH, "abs"],
    Pull: [...PULL, "abs"],
  };
  const TEMPLATES = [
    ["Full body", "Full body"],
    ["Push", "Pull", "Legs"],
    ["Upper", "Lower", "Upper", "Lower"],
    ["Upper", "Lower", "Push", "Pull", "Legs"],
    ["Push", "Pull", "Legs", "Push", "Pull", "Legs"],
  ];

  /** Every day where the template put it, with only the muscles it names. */
  function expectKept(plan: Plan, template: string[]) {
    expect(plan.days.length).toBe(template.length);
    expect(plan.profile.days).toBe(template.length);
    expect(plan.profile.splitStyle).toBe("flexible");
    expect(isGeneratedName(plan.profile, plan.name)).toBe(true);
    expect(plan.reasons[0]).toMatch(/^Keeps your .+ template: /);
    plan.days.forEach((day, i) => {
      expect(day.name.startsWith(template[i])).toBe(true);
      expect(day.slots.length).toBeGreaterThan(0);
      expect(dayMinutes(day)).toBeLessThanOrEqual(limit(plan, i));
      for (const m of members(day)) expect(MASKS[template[i]]).toContain(m);
      if (template[i] === "Full body")
        for (const group of [TORSO, THIGHS])
          expect(members(day).some((m) => group.includes(m))).toBe(true);
    });
    for (const line of [...plan.reasons, ...plan.warnings])
      expect(line).not.toMatch(REMEDY);
  }

  it.each(TEMPLATES)("fills %s… in order, on its own days", (...template) => {
    for (const minutes of [30, 60, 90]) {
      const options = splitOptions(profile({ minutes }), template);
      expect(options.length).toBe(1);
      expectKept(options[0], template);
    }
  });

  it("names repeated days A, B and the plan after the template", () => {
    const [plan] = splitOptions(profile({ days: 4 }), [
      "Upper",
      "Lower",
      "Upper",
      "Lower",
    ]);
    expect(plan.days.map((d) => d.name)).toEqual([
      "Upper A",
      "Lower A",
      "Upper B",
      "Lower B",
    ]);
    expect(plan.name).toBe("Balanced growth · Upper / Lower · 4 days");
  });

  it("keeps the template's day count, not the profile's", () => {
    const template = ["Push", "Pull", "Legs"];
    const [plan] = splitOptions(profile({ days: 5 }), template);
    expectKept(plan, template);
  });

  it("puts template days on the chosen weekdays in order", () => {
    const schedule = dates([5, 0, 2, 3, 1], 40, 75, 60, 45, 90);
    const template = ["Upper", "Lower", "Push", "Pull", "Legs"];
    const [plan] = splitOptions(profile({ schedule }, ["back"]), template);
    expectKept(plan, template);
    expect(plan.profile.schedule).toEqual(
      [...schedule].sort((a, b) => a.weekday - b.weekday),
    );
    expect(plan.reasons[0]).toContain("Mon Upper · Tue Lower · Wed Push");
  });

  it("ignores weekdays that do not match the template, and says so", () => {
    const [plan] = splitOptions(profile({ schedule: dates([0, 2, 4]) }), [
      "Upper",
      "Lower",
      "Upper",
      "Lower",
    ]);
    expect(plan.profile.schedule).toBeUndefined();
    expect(plan.reasons[0]).toMatch(/weekdays don’t match 4 training days/);
  });

  it("says what the layout holds for a focus, without a time remedy", () => {
    const template = ["Upper", "Lower", "Upper", "Lower"];
    const [plan] = splitOptions(
      profile({ days: 4, minutes: 40 }, ["chest"]),
      template,
    );
    expectKept(plan, template);
    expect(plan.warnings.join(" ")).toContain(
      "Upper / Lower keeps each muscle on the days that suit it.",
    );
  });

  it("never gives a muscle fewer sets at a higher level", () => {
    const template = ["Push", "Pull", "Legs", "Push", "Pull", "Legs"];
    for (const minutes of [30, 45]) {
      const weeks = volumeLevels.map(
        (volume) =>
          splitOptions(
            profile({ minutes, volume }, ["side_delts"]),
            template,
          )[0].days,
      );
      for (const m of muscles)
        for (let i = 1; i < weeks.length; i++)
          expect(total(weeks[i], m)).toBeGreaterThanOrEqual(
            total(weeks[i - 1], m),
          );
    }
  });

  it("gives nothing when a day of the template has nothing to train", () => {
    const priorities = { ...defaultProfile().priorities };
    for (const m of LEGS) priorities[m] = "off";
    const input = profile({ priorities });
    expect(splitOptions(input, ["Upper", "Lower", "Upper", "Lower"])).toEqual(
      [],
    );
    // Full body needs torso and thigh work on every day.
    expect(splitOptions(input, ["Full body", "Full body"])).toEqual([]);
    // Without legs, push and pull still have work.
    expect(splitOptions(input, ["Push", "Pull"]).length).toBe(1);
  });

  it("gives nothing for a template it does not know", () => {
    const input = profile();
    expect(splitOptions(input, ["Upper", "Arms"])).toEqual([]);
    expect(splitOptions(input, ["Upper"])).toEqual([]);
    expect(splitOptions(input, Array(7).fill("Full body"))).toEqual([]);
    expect(splitOptions(input, ["toString", "Upper"])).toEqual([]);
  });

  it("is the same with a template every time", () => {
    const template = ["Upper", "Lower", "Upper", "Lower"];
    const input = profile({ minutes: 45 }, ["back"]);
    const first = JSON.stringify(splitOptions(input, template));
    splitOptions(input);
    expect(JSON.stringify(splitOptions(input, template))).toBe(first);
  });
});

describe("option labels", { timeout: 60_000 }, () => {
  const week = (splitStyle: "flexible" | "focused", n: number) => ({
    profile: profile({ days: 4, splitStyle }),
    days: Array.from({ length: n }, (_, i) => ({
      id: `d${i}`,
      name: "",
      slots: [],
    })) as Day[],
  });

  it("add a style only when it differs from the earlier one", () => {
    expect(optionLabels([week("flexible", 3), week("focused", 3)])).toEqual([
      "Mixed week",
      "Mixed week · Focused",
    ]);
    expect(
      optionLabels([
        week("flexible", 3),
        week("flexible", 3),
        week("focused", 3),
      ]),
    ).toEqual(["Mixed week", "Mixed week · Option B", "Mixed week · Focused"]);
  });

  it("count only days with work", () => {
    const filled = (n: number, of: number) => {
      const w = week("flexible", of);
      w.days.forEach((d, i) => {
        if (i < n)
          d.slots = [
            { id: `s${i}`, exerciseId: "cable-curl", sets: 2 },
          ] as Day["slots"];
      });
      return w;
    };
    const [, second] = optionLabels([filled(3, 3), filled(4, 5)]);
    expect(second).toMatch(/ · 4 days$/);
    expect(optionLabels([filled(3, 3), filled(3, 5)])[1]).toMatch(/Option B$/);
  });

  it("are the ones the notes quote, across many weeks", () => {
    const inputs = [
      ...[2, 3, 4, 5, 6].map((days) => profile({ days })),
      ...[2, 4, 6].map((days) =>
        profile({ days, experience: "advanced" }, ["chest"]),
      ),
      profile({ days: 3, minutes: 50 }, ["back"]),
      profile({ days: 3, minutes: 50, splitStyle: "focused" }, ["back"]),
      profile({ goal: "maintain", days: 4, minutes: 45 }),
      profile({ schedule: dates([0, 2, 4, 5], 45, 60, 45, 90) }, ["chest"]),
      profile({ days: 2, minutes: 40, experience: "advanced" }, ["quads"]),
      profile({ days: 3, minutes: 30, volume: "high" }),
    ];
    for (const input of inputs) {
      const options = splitOptions(input);
      expectLabelsAgree(options);
      if (options.length > 1)
        expect(
          options.flatMap((o) => quoted(o.reasons[0])).length,
        ).toBeGreaterThan(0);
    }
  });
});

describe("option names", { timeout: 60_000 }, () => {
  it("count as generated only when plain or a template fill", () => {
    const p = profile();
    expect(isGeneratedName(p, "Balanced growth")).toBe(true);
    expect(
      isGeneratedName(p, "Balanced growth · Push / Pull / Legs · 6 days"),
    ).toBe(true);
    expect(isGeneratedName(p, "Balanced growth · Upper / Lower · 4 days")).toBe(
      true,
    );
    // Names a person could type, including the shapes options used to add.
    for (const typed of [
      "Balanced growth · my own",
      "Balanced growth · Push / Pull",
      "Balanced growth · Upper/lower",
      "Balanced growth · Mixed week · Focused",
      "Balanced growth · Upper / Lower · 9 days",
      "Balanced growth · Arms · 2 days",
    ])
      expect(isGeneratedName(p, typed)).toBe(false);
  });

  it("follow a cut without a label", () => {
    const options = splitOptions(profile({ cutting: true }));
    for (const o of options) expect(o.name).toBe("Balanced growth · cut");
  });
});

describe("option notes", () => {
  type Best = Parameters<typeof whyFirst>[0];
  const empty = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `d${i}`, name: "", slots: [] }));
  const option = (style: "flexible" | "focused", n: number) => ({
    style,
    prepared: {
      profile: profile({ days: 4, volume: "standard" }),
      schedule: undefined,
    },
    days: empty(n),
    used: [...Array(n).keys()],
  });
  const rated = (
    facts: Partial<Best["facts"]>,
    style: "flexible" | "focused" = "flexible",
    n = 4,
  ): Best =>
    ({
      option: option(style, n),
      facts: {
        totals: {},
        asked: Object.fromEntries(muscles.map((m) => [m, 0])),
        focus: [],
        zeroFocus: [],
        zeroOther: [],
        unused: 0,
        worst: [0, 1],
        focusShort: 0,
        short: 0,
        overlap: 0,
        tie: 0,
        ...facts,
      },
    }) as unknown as Best;

  it("names the focus muscle that decided, never sets past the target", () => {
    const asked = {
      ...Object.fromEntries(muscles.map((m) => [m, 0])),
      chest: 10,
      back: 10,
    } as Best["facts"]["asked"];
    const focus: Muscle[] = ["chest", "back"];
    const best = rated({
      asked,
      focus,
      totals: { chest: 14, back: 8 },
      worst: [2, 10],
      focusShort: 2,
    });
    const next = rated({
      asked,
      focus,
      totals: { chest: 10, back: 6 },
      worst: [4, 10],
      focusShort: 4,
    });
    expect(whyFirst(best, next, ["A", "B"])).toBe(
      "Recommended: it fits 8 of 10 back sets, and B fits 6.",
    );
  });

  it("says why a weaker week is second only with the step that decided", () => {
    const best = rated({ unused: 1, totals: { chest: 8 } });
    const fuller = rated({ totals: { chest: 6 } });
    expect(whyFirst({ ...best, floor: { chest: 8 } }, fuller, ["A", "B"])).toBe(
      "Recommended: it gives no muscle fewer sets than Lean volume does. B uses more of your days, but gives some muscle fewer.",
    );
    // Only the preferred style tells them apart: nothing more to claim.
    const styled = rated({ tie: 1, totals: { chest: 8 } });
    expect(
      whyFirst(
        { ...styled, floor: { chest: 8 } },
        rated({ totals: { chest: 6 } }),
        ["A", "B"],
      ),
    ).toBe("Recommended: it gives no muscle fewer sets than Lean volume does.");
    // The other week keeps every set the level below has: no claim either.
    expect(whyFirst({ ...best, floor: { chest: 6 } }, fuller, ["A", "B"])).toBe(
      "Recommended: it gives no muscle fewer sets than Lean volume does.",
    );
  });
});
