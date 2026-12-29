import { describe, expect, it } from "vitest";
import {
  dayLimit,
  equipment,
  muscles,
  type Muscle,
  type Priority,
  type Profile,
} from "../model";
import { defaultProfile, directSets, dayMinutes } from "../planning/dose";
import weeks from "./coached-weeks.json";
import type { Draft } from "./model";
import { applyFinding, review, type Finding } from "./review";

/* Sixteen weeks that a coach marked without seeing what the review says. What
   it must not say, what it must catch, and where any order of taps may end. */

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
    for (const { rear_delts } of ends("W01"))
      expect(rear_delts).toBeGreaterThan(3);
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
      "Triceps, abs, side delts and rear delts are short on sets.",
    );
  });

  it("leaves three good weeks alone", () => {
    for (const id of ["W07", "W15", "W16"])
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
  });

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
        "same-job:d3:cable-lateral-raise,db-lateral-raise",
        "second-day:calves",
        "second-day:rear_delts",
        "second-day:traps",
      ]),
    );
  });

  it("W04: a growing muscle with nothing, though every day is full", () => {
    expect(first("W04").headline).toBe(
      "Rear delts and calves are short on sets.",
    );
    expect(find("W04", "second-day:rear_delts")!.change).toBeDefined();
    // Whatever takes the last minutes, the other one is still said.
    for (const { reviews } of runsOf("W04"))
      expect(reviews[reviews.length - 1].headline).toMatch(/short/);
  });

  it("W05: one small session for the forearms", () => {
    expect(find("W05", "second-day:forearms")!.change).toBeDefined();
  });

  it("W06: no order ends on leg extensions alone, or with a silent back", () => {
    for (const { reviews, end } of runsOf("W06")) {
      expect(directSets(end.plan.days).quads).toBeGreaterThanOrEqual(6);
      expect(end.plan.days[3].slots.map((s) => s.exerciseId)).toContain(
        "leg-press",
      );
      const last = reviews[reviews.length - 1];
      expect(last.findings.map((x) => x.id)).toContain("second-day:back");
      expect(last.headline).toMatch(/back (is|are) short/);
    }
  });

  it("W08: a second day of the usual lift for small muscles", () => {
    expect(new Set(placed("W08").map((x) => x.split(" ")[0]))).toEqual(
      new Set(["cable-curl", "cable-crunch", "db-lateral-raise"]),
    );
  });

  it("W09 and W10: a lift for an Off muscle can make way", () => {
    expect(ids("W09")).toEqual(
      expect.arrayContaining(
        ["triceps", "side_delts", "rear_delts", "abs"].map(
          (m) => `second-day:${m}`,
        ),
      ),
    );
    const x = find("W10", "second-day:side_delts")!;
    expect(x.change!.edits).toEqual([
      { kind: "swap", slotId: "d2s5", exerciseId: "db-lateral-raise" },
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
});

it("never leaves a day longer than it was, or over a limit it kept", () => {
  for (const week of weeks) {
    const { plan } = draftOf(week);
    for (const { end } of runsOf(week.id))
      end.plan.days.forEach((day, i) =>
        expect(dayMinutes(day), week.id).toBeLessThanOrEqual(
          Math.max(dayMinutes(plan.days[i]), dayLimit(plan, day)),
        ),
      );
  }
});
