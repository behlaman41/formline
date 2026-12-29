import { describe, expect, it } from "vitest";
import {
  dayLimit,
  equipment,
  exercise,
  muscles,
  type Muscle,
  type Priority,
  type Profile,
  type Slot,
} from "../model";
import { isCompound } from "../movements";
import {
  dayMinutes,
  defaultProfile,
  directSets,
  targetSets,
} from "../planning/dose";
import weeks from "./coached-weeks.json";
import { saveProblem, type Draft } from "./model";
import { observe } from "./observations";
import { applyFinding, review, type Finding } from "./review";

/* Thirty weeks that a coach marked without seeing what the review says:
   what it must not say, what it must catch, and where any order of taps may end.
   N01 to M06 have the coach's own list with them. */

const levels: Record<string, Priority> = {
  focus: "emphasize",
  grow: "grow",
  hold: "maintain",
};

function draftOf(week: (typeof weeks)[number]): Draft {
  const { minutes, weekdays } = week;
  const priorities = Object.fromEntries(
    muscles.map((m) => {
      const level = Object.keys(levels).find((key) =>
        week[key as "grow"].split(" ").includes(m),
      );
      return [m, level ? levels[level] : "off"];
    }),
  ) as Record<Muscle, Priority>;
  const cutting = "cutting" in week;
  const goal = "goal" in week ? week.goal : "balanced";
  const accessories = "accessories" in week && week.accessories;
  const profile = {
    ...defaultProfile(),
    goal,
    cutting,
    priorities,
    minutes,
    days: weekdays.length,
    volume: week.volume,
    experience: week.experience,
    rir: week.rir,
    equipment: "equipment" in week ? week.equipment : [...equipment],
    schedule: weekdays.map((weekday) => ({ weekday, minutes })),
    ...(accessories && { accessories }),
  } as Profile;
  const days: [string, string][] = Object.entries(week.days);
  return {
    plan: {
      name: week.title,
      profile,
      days: days.map(([name, lifts], i) => ({
        id: `d${i + 1}`,
        name,
        slots: lifts.split(", ").map((lift, j) => {
          const [exerciseId, sets] = lift.split(" ");
          return { id: `d${i + 1}s${j + 1}`, exerciseId, sets: +sets };
        }),
      })),
      reasons: [],
      warnings: [],
    },
    dayId: "d1",
    view: "week",
    filter: "browse",
    query: "",
    scroll: 0,
    shapes: {},
    unknown: {},
    reuseWeights: false,
  };
}

const ORDERS: Record<string, (open: Finding[]) => Finding> = {
  first: (open) => open[0],
  last: (open) => open[open.length - 1],
  middle: (open) => open[Math.floor(open.length / 2)],
};

interface Run {
  /** Every review on the way, the first and the last one too. */
  reviews: ReturnType<typeof review>[];
  end: Draft;
}
const runs = new Map<string, Run[]>();
/** All three orders of taps. */
function runsOf(id: string): Run[] {
  const known = runs.get(id);
  if (known) return known;
  const start = draftOf(weeks.find((w) => w.id === id)!);
  const all = Object.values(ORDERS).map((pick): Run => {
    let end = start;
    const reviews = [review(end)];
    for (;;) {
      const open = reviews[reviews.length - 1].findings.filter((x) => x.change);
      if (!open.length) return { reviews, end };
      const next = applyFinding(end, pick(open));
      expect(next).not.toBe(end);
      end = next;
      reviews.push(review(end));
      expect(reviews.length).toBeLessThan(30);
    }
  });
  runs.set(id, all);
  return all;
}
const first = (id: string) => runsOf(id)[0].reviews[0];
const ids = (id: string) => first(id).findings.map((x) => x.id);
const find = (id: string, finding: string) =>
  first(id).findings.find((x) => x.id === finding);
/** Everything said at any time in any order. */
const said = (id: string) =>
  runsOf(id).flatMap((run) => run.reviews.flatMap((r) => r.findings));
/** "db-lateral-raise on d2", for what was added or swapped in at any time. */
const placed = (id: string) =>
  runsOf(id).flatMap(({ reviews, end }) =>
    reviews.flatMap((r) =>
      r.findings.flatMap((x) =>
        (x.change?.edits ?? []).flatMap((e) => {
          if (e.kind === "add") return [`${e.exerciseId} on ${e.dayId}`];
          if (e.kind !== "swap") return [];
          const day = end.plan.days.find((d) =>
            d.slots.some((s) => s.id === e.slotId),
          );
          return [`${e.exerciseId} on ${day?.id ?? x.dayIds[0]}`];
        }),
      ),
    ),
  );
const ends = (id: string) =>
  runsOf(id).map(({ end }) => ({
    ...directSets(end.plan.days),
    lifts: end.plan.days.map((d) => d.slots.map((s) => s.exerciseId)),
  }));

describe("what the coach called wrong is never said, in any order", () => {
  it("W01: rear delts stay off the push day before a pull day", () => {
    expect(placed("W01").length).toBeGreaterThan(0);
    for (const x of placed("W01")) expect(x).toMatch(/ on d[25]$/);
    const [a, b, c] = ends("W01");
    expect([b, c]).toEqual([a, a]);
    expect(a.rear_delts).toBeGreaterThan(4);
  });

  it.each(["W03", "W05", "W06"])(
    "%s: a skullcrusher is no pushdown",
    (week) => {
      for (const x of said(week).filter((x) => x.kind === "same-job"))
        expect(x.exerciseIds).not.toContain("skullcrusher");
    },
  );

  it("W03: chest day before back day takes no pulls or leg curls", () => {
    for (const x of placed("W03"))
      expect(x).not.toMatch(/(shrug|upright-row|leg-curl) on d1$/);
  });

  it("W06: a beginner is not told that others do more", () => {
    for (const x of said("W06")) {
      expect(x.text + x.why).not.toMatch(/experienced|ends at 24/);
    }
    expect(find("W06", "ceiling:chest")!.text).toContain("ends at 17");
  });

  it("W08: no upright row, no front raise, and the barbell goes first", () => {
    for (const x of placed("W08"))
      expect(x).not.toMatch(/upright-row|front-raise/);
    expect(said("W08").filter((x) => x.kind === "order")).toEqual([]);
    for (const { lifts } of ends("W08"))
      expect(lifts[3].slice(0, 2)).toEqual([
        "close-grip-bench",
        "dumbbell-bench-press",
      ]);
  });

  it("W09: the headline names only what the list says is short", () => {
    expect(first("W09").headline).toBe(
      "Triceps, abs and side delts are short on sets.",
    );
  });

  it("leaves nine good weeks alone", () => {
    for (const id of [
      "W07",
      "W15",
      "W16",
      "N01",
      "N02",
      "N07",
      "M01",
      "M02",
      "M06",
    ])
      expect(first(id), id).toEqual({ headline: null, findings: [], kept: [] });
  });

  it("only advises about arms before an upper day in the clear case", () => {
    const told = weeks
      .filter(({ id }) => said(id).some((x) => x.kind === "back-to-back"))
      .map(({ id }) => id);
    expect(told).toEqual(["W05"]);
    expect(find("W05", "back-to-back:d3:d4")).toMatchObject({
      severity: "low",
    });
  }, 20_000);

  it("says nothing about muscles that are off on purpose", () => {
    const { headline, findings } = first("W10");
    expect(headline).toBe("Side delts are short on sets.");
    expect(findings).toHaveLength(1);
    expect(
      said("W13").filter(
        (x) => x.kind === "second-day" && x.muscle !== "hamstrings",
      ),
    ).toEqual([]);
  });
});

describe("what the coach saw is caught", () => {
  it("W01: two flat presses on one day", () => {
    const x = find(
      "W01",
      "same-job:d1:barbell-bench-press,dumbbell-bench-press",
    );
    expect(x!.change!.action).toBe("Remove Dumbbell Bench Press");
    // So the only incline press keeps its sets.
    for (const { reviews } of runsOf("W01"))
      for (const r of reviews)
        expect(r.findings.map((x) => x.id)).not.toContain("time:d1");
  });

  it("W02: everything, with one end in every order", () => {
    expect(ids("W02")).toEqual([
      "second-day:hamstrings",
      "time:d1",
      "order:d1",
      "time:d3",
    ]);
    const [a, b, c] = ends("W02");
    expect([b, c]).toEqual([a, a]);
  });

  it("W03: the hinge, the repeats on two days and the small muscles", () => {
    expect(ids("W03")).toEqual(
      expect.arrayContaining([
        "hinge:d2s1",
        "same-job:d1:barbell-bench-press,machine-chest-press",
        "same-job:d1:cable-fly,pec-deck",
        "same-job:d3:db-shoulder-press,overhead-press",
        "second-day:calves",
      ]),
    );
    // Two lateral raises share seven sets, as the planner does it. Four sets for
    // rear delts and three for traps have no better day, so nothing is said.
    for (const quiet of [
      "same-job:d3:cable",
      "second-day:rear",
      "second-day:t",
    ])
      expect(ids("W03").filter((x) => x.startsWith(quiet))).toEqual([]);
    const [a, b, c] = ends("W03");
    expect([b, c]).toEqual([a, a]);
  });

  it("W03: both numbers with what they are about", () => {
    const x = find(
      "W03",
      "same-job:d1:barbell-bench-press,machine-chest-press",
    )!;
    expect(x.text).toContain(
      "chest goes from 17 to 14 direct sets that day and from 20 to 17 in the week",
    );
  });

  it("W04: a growing muscle with nothing, though every day is full", () => {
    expect(first("W04").headline).toBe(
      "Rear delts and calves are short on sets.",
    );
    expect(find("W04", "second-day:rear_delts")!.change).toBeDefined();
    expect(find("W04", "second-day:calves")!.change).toBeDefined();
    // Whatever takes the last minutes, a muscle with nothing is still said.
    for (const { reviews, end } of runsOf("W04"))
      expect(reviews[reviews.length - 1].findings.map((x) => x.id)).toEqual(
        directSets(end.plan.days).rear_delts ? [] : ["second-day:rear_delts"],
      );
  });

  it("W05: one small session for the forearms", () => {
    expect(find("W05", "second-day:forearms")!.change).toBeDefined();
  });

  it("W06: every order ends with a leg press, leg curls and more back", () => {
    for (const { end } of runsOf("W06")) {
      const sets = directSets(end.plan.days);
      expect(sets.quads).toBeGreaterThanOrEqual(6);
      expect(sets.hamstrings).toBeGreaterThanOrEqual(4);
      expect(sets.back).toBeGreaterThan(6);
      expect(end.plan.days[3].slots.map((s) => s.exerciseId)).toContain(
        "leg-press",
      );
    }
  });

  it("W08: a second day of the usual lift for small muscles", () => {
    expect(new Set(placed("W08").map((x) => x.split(" ")[0]))).toEqual(
      new Set([
        "cable-curl",
        "cable-crunch",
        "db-lateral-raise",
        "reverse-pec-deck",
      ]),
    );
  });

  it("W09 and W10: a lift for an Off muscle can make way", () => {
    expect(ids("W09")).toEqual(
      expect.arrayContaining(
        ["triceps", "side_delts", "abs"].map((m) => `second-day:${m}`),
      ),
    );
    const x = find("W10", "second-day:side_delts")!;
    expect(x.change!.edits).toEqual([
      { kind: "remove", slotId: "d2s5" },
      {
        kind: "add",
        dayId: "d2",
        exerciseId: "db-lateral-raise",
        sets: 4,
        at: 6,
      },
    ]);
    // Only what this home gym has.
    for (const x of placed("W09")) expect(x).toMatch(/^(db|hanging)-/);
  });

  it("W11: nine sets of lateral raises, and no time cut before a repeat", () => {
    expect(ids("W11")).toContain(
      "same-job:d2:cable-lateral-raise,db-lateral-raise",
    );
    const [a, b, c] = ends("W11");
    expect([b, c]).toEqual([a, a]);
    expect(a.hamstrings).toBe(16);
  });

  it("W13: a hinge rather than a third leg curl, and the back keeps its sets", () => {
    expect(find("W13", "second-day:hamstrings")!.change!.edits).toMatchObject([
      { kind: "add", dayId: "d2", exerciseId: "romanian-deadlift" },
    ]);
    const [a, b, c] = ends("W13");
    expect([b, c]).toEqual([a, a]);
    expect(a.back).toBe(14);
  });

  it("W14: a focus day comes down to a full one, no further", () => {
    expect(first("W14").findings.map((x) => x.change?.action)).toEqual([
      "Do 2 fewer sets",
    ]);
  });

  it("N03: hamstrings with nothing, and no lift of theirs undone", () => {
    expect(ids("N03")).toEqual(
      expect.arrayContaining([
        "same-job:d1:barbell-bench-press,dumbbell-bench-press",
        "second-day:hamstrings",
        "second-day:side_delts",
      ]),
    );
    for (const { hamstrings } of ends("N03"))
      expect(hamstrings).toBeGreaterThan(1);
  });

  it("N04: a squat to outgrow, when split squats can take weight", () => {
    expect(ids("N04")).toEqual(
      expect.arrayContaining([
        "hard-to-load:bodyweight-squat",
        "hard-to-load:bodyweight-glute-bridge",
        "second-day:triceps",
        "second-day:rear_delts",
        "second-day:side_delts",
        "time:d1",
      ]),
    );
    // Only dumbbells and a bench.
    for (const x of placed("N04")) expect(x).toMatch(/^db-/);
  });

  it("N05: the second day for triceps, and not a word on the focus", () => {
    expect(ids("N05")).toEqual(["second-day:triceps"]);
  });

  it("N06: the gaps, and never glutes after the deadlift", () => {
    expect(ids("N06")).toEqual([
      "second-day:glutes",
      "second-day:side_delts",
      "second-day:biceps",
    ]);
    for (const x of placed("N06")) expect(x).not.toMatch(/glute.* on d[34]$/);
    expect(said("N06").filter((x) => x.kind === "hinge")).toEqual([]);
  });

  it("N08: a lift to load for the bodyweight squat, with one card for it", () => {
    const x = find("N08", "same-job:d3:back-squat,bodyweight-squat")!;
    expect(x.change!.action).toBe("Swap for Leg Press");
    for (const r of runsOf("N08").flatMap((run) => run.reviews)) {
      const about = r.findings.filter((x) =>
        x.exerciseIds.includes("bodyweight-squat"),
      );
      expect(about.length).toBeLessThan(2);
    }
    for (const { lifts, ...sets } of ends("N08")) {
      expect(lifts[2]).not.toContain("bodyweight-squat");
      for (const m of ["hamstrings", "rear_delts", "abs"] as const)
        expect(sets[m], m).toBeGreaterThan(1);
    }
  });
});

describe("three more weeks that need something", () => {
  it("M03: a fly for a second flat press goes after the pulls", () => {
    const x = find(
      "M03",
      "same-job:d1:barbell-bench-press,dumbbell-bench-press",
    )!;
    expect(x.change!.edits).toEqual([
      { kind: "remove", slotId: "d1s2" },
      { kind: "add", dayId: "d1", exerciseId: "pec-deck", sets: 3, at: 7 },
    ]);
    const [a, b, c] = ends("M03");
    expect([b, c]).toEqual([a, a]);
    expect(a.lifts[0].slice(0, 3)).toEqual([
      "barbell-bench-press",
      "pull-up",
      "lat-pulldown",
    ]);
    // That swap gives back 3 of the 19 minutes.
    expect(find("M03", "time:d1")!.text).toContain(
      "19 over your limit. Move a lift to another day, or allow more time.",
    );
  });

  it("M04: lifts for side and rear delts in place of Off presses", () => {
    expect(ids("M04")).toEqual([
      "second-day:side_delts",
      "second-day:rear_delts",
      "off-muscle:front_delts",
      "time:d2",
    ]);
  });

  it("M05: all four long days, and shorter where sets can go", () => {
    expect(first("M05").findings.map((x) => [x.id, !!x.change])).toEqual([
      ["time:d2", true],
      ["time:d4", true],
      ["time:d1", false],
      ["time:d3", false],
    ]);
  });
});

/** The app's own measures, as in research/review/check.mjs. */
function measure({ plan }: Draft) {
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const sets = directSets(plan.days);
  const said = observe(plan).map((x) => x.id.split(":")[0]);
  const count = (kind: string) => said.filter((x) => x === kind).length;
  return {
    short: sum(
      muscles.map((m) =>
        Math.max(0, targetSets(plan.profile, m) - (sets[m] ?? 0)),
      ),
    ),
    over: sum(
      plan.days.map((d) => Math.max(0, dayMinutes(d) - dayLimit(plan, d))),
    ),
    crowded: count("day"),
    most: count("most"),
    order: count("order"),
    low: count("low") + count("gap"),
    equipment: count("equipment"),
  };
}

describe.each(weeks.map((week) => week.id))(
  "%s, in any order of taps",
  (id) => {
    const start = draftOf(weeks.find((w) => w.id === id)!);

    it("ends no worse by any measure of the app", () => {
      const was = measure(start);
      for (const { end } of runsOf(id)) {
        const now = measure(end);
        for (const key of Object.keys(was) as (keyof typeof was)[])
          expect(now[key], key).toBeLessThanOrEqual(was[key]);
        expect(saveProblem(end)).toBe(saveProblem(start));
      }
    });

    it("never leaves a day longer than it was, or over a limit it kept", () => {
      const { plan } = start;
      for (const { end } of runsOf(id))
        end.plan.days.forEach((day, i) =>
          expect(dayMinutes(day), day.name).toBeLessThanOrEqual(
            Math.max(dayMinutes(plan.days[i]), dayLimit(plan, day)),
          ),
        );
    });

    it("puts no new isolation lift ahead of a compound", () => {
      // By lift as well, because a swap keeps the ID of the slot.
      const key = (s: Slot) => `${s.id} ${s.exerciseId}`;
      const old = new Set(start.plan.days.flatMap((d) => d.slots.map(key)));
      for (const { end } of runsOf(id))
        for (const { name, slots } of end.plan.days)
          slots.forEach((slot, i) => {
            if (old.has(key(slot)) || isCompound(slot.exerciseId)) return;
            const after = slots
              .slice(i + 1)
              .filter((s) => isCompound(s.exerciseId));
            expect(
              after.map((s) => exercise(s.exerciseId).name),
              `${slot.exerciseId} on ${name}`,
            ).toEqual([]);
          });
    });
  },
);
