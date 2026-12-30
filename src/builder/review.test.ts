import { describe, expect, it } from "vitest";
import {
  dayLimit,
  equipment,
  exercises,
  hasExercise,
  muscles,
  type Muscle,
  type Priority,
  type Profile,
} from "../model";
import {
  available,
  directMuscles,
  isCompound,
  mustPrecede,
  pattern,
} from "../movements";
import { generatePlan } from "../planner";
import {
  dayMinutes,
  defaultProfile,
  directSets,
  targetSets,
} from "../planning/dose";
import { applySetup } from "../setup/equipment";
import { counted, saveProblem, type Draft } from "./model";
import { observe } from "./observations";
import {
  applyFinding,
  isFor,
  keepFinding,
  review,
  unkeepFinding,
  type Finding,
  type FindingKind,
} from "./review";
import { changeOf, undoChange } from "./slot-edits";

const profile: Profile = {
  ...applySetup(defaultProfile(), {}),
  volume: "standard",
};
/** Only these grow. Everything else is off. */
const growing = (...grow: Muscle[]) => ({
  priorities: Object.fromEntries(
    muscles.map((m) => [m, grow.includes(m) ? "grow" : "off"]),
  ) as Record<Muscle, Priority>,
});
/** "back-squat 3, leg-extension 4" is one day. */
const week = (
  days: string[],
  patch: Partial<Profile> = {},
  names: string[] = [],
): Draft => ({
  plan: {
    name: "My split",
    profile: { ...profile, days: days.length, ...patch },
    days: days.map((lifts, i) => ({
      id: `d${i + 1}`,
      name: names[i] ?? `Day ${i + 1}`,
      slots: lifts
        .split(",")
        .filter(Boolean)
        .map((lift, j) => {
          const [exerciseId, sets = "3"] = lift.trim().split(" ");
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
});
const all = (draft: Draft) => review(draft).findings;
const of = (draft: Draft, kind: FindingKind) =>
  all(draft).filter((x) => x.kind === kind);
const offered = (draft: Draft) => all(draft).filter((x) => x.change);
const lifts = ({ plan }: Draft) =>
  plan.days.map((d) => d.slots.map((s) => `${s.exerciseId} ${s.sets}`));
const over = ({ plan }: Draft) =>
  counted(plan).days.map((d) => Math.max(0, dayMinutes(d) - dayLimit(plan, d)));

const SPLIT = [
  "incline-barbell-press, push-up, machine-chest-press, db-lateral-raise, triceps-pushdown",
  "deadlift, pull-up, cable-pullover, seated-leg-curl, lat-pulldown, seated-cable-row, cable-fly",
  "barbell-curl, incline-db-curl, overhead-triceps-ext, triceps-pushdown, machine-lateral-raise, upright-row",
  "back-squat, bulgarian-split-squat, goblet-squat, seated-calf-raise, leg-press-calf-raise",
  "incline-barbell-press, push-up, machine-chest-press, cable-fly, db-lateral-raise, overhead-triceps-ext",
  "pull-up, lat-pulldown, seated-cable-row, cable-pullover, machine-shrug, preacher-curl",
];
const COACH = [
  "incline-barbell-press, machine-chest-press, cable-fly, db-lateral-raise, triceps-pushdown, leg-press-calf-raise 4",
  "romanian-deadlift, pull-up, seated-cable-row, seated-leg-curl, cable-pullover",
  SPLIT[2],
  "back-squat, bulgarian-split-squat, leg-extension, standing-calf-raise 6",
  "incline-barbell-press, machine-chest-press, cable-fly, db-lateral-raise, overhead-triceps-ext",
  "lat-pulldown, seated-cable-row, leg-press, seated-leg-curl, cable-pullover, preacher-curl",
];
const NAMES = [
  "Push",
  "Posterior",
  "Arms + Delts",
  "Squats + Calves",
  "Push",
  "Pull",
];
const OWNER = { excluded: ["lying-leg-curl"] };
const split = () => week(SPLIT, OWNER, NAMES);

describe("a real split that a coach went over", () => {
  it("names what the coach named, in the order to act", () => {
    const { headline, findings } = review(split());
    expect(headline).toBe(
      "Chest and back get plenty of work, while hamstrings and calves are short.",
    );
    expect(
      findings.map((x) => `${x.change ? "change" : "advice"} ${x.id}`),
    ).toEqual([
      "change hinge:d2s1",
      "change same-job:d1:machine-chest-press,push-up",
      "change same-job:d2:lat-pulldown,pull-up",
      "change same-job:d4:back-squat,goblet-squat",
      "change same-job:d5:machine-chest-press,push-up",
      "change same-job:d6:lat-pulldown,pull-up",
      "change off-muscle:traps",
      "change second-day:hamstrings",
      "change second-day:calves",
      "advice ceiling:back",
      "advice stray:d2s7",
    ]);
  });

  it("ends within a set of the coach for every muscle, one tap at a time", () => {
    let draft = split();
    const done: string[] = [];
    for (let next; (next = offered(draft)[0]);) {
      draft = applyFinding(draft, next);
      done.push(next.change!.done);
      expect(done.length).toBeLessThan(20);
    }
    expect(done).toEqual([
      "Romanian Deadlift replaced Deadlift",
      "Push-Up removed from day 1",
      "Lat Pulldown removed from day 2",
      "Leg Extension replaced Goblet Squat",
      "Push-Up removed from day 5",
      "Pull-Up removed from day 6",
      "Seated Leg Curl added to day 4",
      "Leg Press added to day 6",
      "Machine Shrug removed from day 6",
      "Standing Calf Raise added to day 1",
    ]);
    const [mine, coach] = [draft, week(COACH, OWNER)].map((d) =>
      directSets(d.plan.days),
    );
    for (const m of muscles)
      expect(Math.abs((mine[m] ?? 0) - (coach[m] ?? 0)), m).toBeLessThan(2);
    expect(over(draft)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("puts what it adds for the legs before the calves", () => {
    let draft = split();
    const day = () => lifts(draft)[3];
    for (let next; (next = offered(draft)[0]);)
      draft = applyFinding(draft, next);
    expect(day()).toEqual([
      "back-squat 3",
      "bulgarian-split-squat 3",
      "leg-extension 3",
      "seated-leg-curl 2",
      "seated-calf-raise 3",
      "leg-press-calf-raise 3",
    ]);
  });

  it("has nothing to say about the coach's week", () => {
    expect(review(week(COACH, OWNER, NAMES))).toEqual({
      headline: null,
      findings: [],
      kept: [],
    });
  });
});

describe("each check", () => {
  const legs = growing("quads", "hamstrings", "back");
  const LEGS = "back-squat 5, leg-extension 5, seated-leg-curl 3";
  const BACK = "lat-pulldown 4, seated-cable-row 4";

  it("swaps a deadlift while hamstrings are short and the back is not", () => {
    const draft = week([LEGS, `deadlift 4, ${BACK}`, BACK], legs);
    const [x] = of(draft, "hinge");
    expect(x.text).toBe(
      "Your back has 16 direct sets without the Deadlift, and hamstrings have 3 of 8. Romanian Deadlift would put those sets on the hamstrings.",
    );
    expect(lifts(applyFinding(draft, x))[1][0]).toBe("romanian-deadlift 4");

    const silent = (days: string[], patch = legs) =>
      expect(of(week(days, patch), "hinge")).toEqual([]);
    // The back needs more itself.
    silent([LEGS, "deadlift 4, lat-pulldown 3", BACK]);
    // Hamstrings have enough, or are not meant to grow.
    silent([LEGS, `deadlift 4, ${BACK}`, `${BACK}, lying-leg-curl 5`]);
    silent([LEGS, `deadlift 4, ${BACK}`, BACK], growing("quads", "back"));
  });

  it("drops the one of two like lifts that is hard to load", () => {
    const chest = growing("chest");
    const pair = "machine-chest-press 4, push-up 3";
    const press = "incline-barbell-press 5, cable-fly 4";
    const draft = week([pair, press], chest);
    const [x] = of(draft, "same-job");
    expect(x.change!.action).toBe("Remove Push-Up");
    expect(x.sure).toBe("rule of thumb");
    expect(lifts(applyFinding(draft, x))[0]).toEqual(["machine-chest-press 4"]);

    const silent = (days: string[], patch: Partial<Profile> = chest) =>
      expect(of(week(days, patch), "same-job")).toEqual([]);
    silent([pair, press], { ...chest, experience: "beginner" });
    // Another angle is another job, and two alike are normal.
    silent(["incline-barbell-press 4, push-up 3", press]);
    silent(["machine-chest-press 4, barbell-bench-press 3", press]);
  });

  it("drops a repeat on a day that is too full for one muscle", () => {
    const back = growing("back");
    const day = "pull-up 4, lat-pulldown 4, seated-cable-row 3";
    const draft = week([day, BACK], back);
    const [x] = of(draft, "same-job");
    expect(x).toMatchObject({ sure: "moderate", severity: "medium" });
    // Day 2 has the pulldown as well, so that is the one to go.
    expect(x.change!.action).toBe("Remove Lat Pulldown");
    const less = "pull-up 4, lat-pulldown 3, seated-cable-row 3";
    expect(of(week([less, BACK], back), "same-job")).toEqual([]);
  });

  it("moves the sets to another movement when the muscle needs them", () => {
    const draft = week(["back-squat 4, goblet-squat 3", ""], growing("quads"));
    const [x] = of(draft, "same-job");
    expect(x.change!.edits).toEqual([
      { kind: "remove", slotId: "d1s2" },
      {
        kind: "add",
        dayId: "d1",
        exerciseId: "leg-extension",
        sets: 3,
        at: 1,
      },
    ]);
  });

  it("adds a second day for a growing muscle, never a third", () => {
    const quads = growing("quads", "chest");
    const push = "barbell-bench-press 5, pec-deck 2";
    const draft = week(["back-squat 5", push, push], quads);
    const [x] = of(draft, "second-day");
    expect(x.muscle).toBe("quads");
    expect(x.text).toBe(
      "Quads have 5 direct sets on 1 day, set to Grow. The usual start is 10. Day 3 has room for 4 sets of Leg Press and would take ~39 min.",
    );
    expect(lifts(applyFinding(draft, x))[2]).toContain("leg-press 4");

    const silent = (days: string[], patch: Partial<Profile> = quads) =>
      expect(of(week(days, patch), "second-day")).toEqual([]);
    silent(["back-squat 5, leg-press 5", push, push]);
    silent(["back-squat 3", `${push}, leg-press 3`, push]);
    silent(["back-squat 5", push, push], growing("chest"));
    // No day has the time for it.
    silent(["back-squat 5", push, push], { ...quads, minutes: 27 });
  });

  it("adds nothing in a deficit until that is allowed", () => {
    const days = ["back-squat 5", "pec-deck 5", "pec-deck 5"];
    const cut = { ...growing("quads"), cutting: true };
    expect(of(week(days, cut), "second-day")).toEqual([]);
    expect(
      of(week(days, { ...cut, allowCutAdditions: true }), "second-day"),
    ).toHaveLength(1);
  });

  it("keeps arms off a leg day, and work for one muscle two days apart", () => {
    const arms = growing("biceps", "quads", "chest");
    const at = (weekdays: number[]) => ({
      ...arms,
      schedule: weekdays.map((weekday) => ({ weekday, minutes: 60 })),
    });
    const days = [
      "barbell-bench-press 6, cable-curl 4",
      "back-squat 6, leg-extension 4",
      "barbell-bench-press 6",
    ];
    const [x] = of(week(days, at([0, 2, 4])), "second-day");
    expect(x.dayIds).toEqual(["d3"]);
    // Sunday is next to Monday.
    expect(of(week(days, at([0, 3, 6])), "second-day")).toEqual([]);
    // Only a muscle with nothing at all is said without a change.
    const none = days.map((x) => x.replace(", cable-curl 4", ""));
    const tight = { ...at([0, 3, 6]), minutes: 27 };
    const [advice] = of(
      week(none, {
        ...tight,
        schedule: tight.schedule.map((x) => ({ ...x, minutes: 27 })),
      }),
      "second-day",
    );
    expect(advice.change).toBeUndefined();
    expect(advice.text).toContain("Biceps have no direct sets");
  });

  it("offers to drop work for a muscle that is off only when time is needed", () => {
    const hams = growing("hamstrings", "chest");
    const push = "barbell-bench-press 6, pec-deck 6, machine-shrug 3";
    const short = ["seated-leg-curl 3", push];
    const draft = week(short, { ...hams, minutes: 50 });
    const [x] = of(draft, "off-muscle");
    expect(x.change!.action).toBe("Remove Machine Shrug");
    expect(x.text).toBe(
      "Machine Shrug trains traps, which you set to Off. Removing it frees ~7 min on day 2.",
    );
    const advice = (days: string[], patch: Partial<Profile>) => {
      const [x] = of(week(days, patch), "off-muscle");
      expect(x.change).toBeUndefined();
    };
    advice(short, { ...hams, minutes: 90 });
    advice(["seated-leg-curl 6, romanian-deadlift 3", push], {
      ...hams,
      minutes: 50,
    });
    // It also feeds the biceps, which grow.
    advice(["seated-leg-curl 3", push.replace("machine-shrug", "face-pull")], {
      ...growing("hamstrings", "chest", "biceps"),
      minutes: 50,
    });
    // A split squat is quad work too.
    const quads = week(["bulgarian-split-squat"], growing("quads"));
    expect(of(quads, "off-muscle")).toEqual([]);
  });

  it("cuts sets from a long day only where there are some to spare", () => {
    const chest = growing("chest");
    const day = "barbell-bench-press 6, incline-barbell-press 6, pec-deck 5";
    const draft = week([day, "pec-deck 4"], { ...chest, minutes: 53 });
    const [x] = of(draft, "time");
    expect(x.text).toMatch(/^Day 1 takes ~54 min, 1 over your limit\. 1 fewer/);
    expect(over(applyFinding(draft, x))).toEqual([0, 0]);
    const tight = week(["barbell-bench-press 6, pec-deck 6"], {
      ...chest,
      minutes: 30,
    });
    expect(of(tight, "time")[0].change).toBeUndefined();
    expect(of(week([day, ""], chest), "time")).toEqual([]);
  });

  it("puts a day in order when an early lift tires a later one", () => {
    const draft = week(["cable-curl, seated-cable-row"]);
    const [x] = of(draft, "order");
    expect(x.text).toMatch(/^On day 1, Cable Curl comes before Seated Cable/);
    const next = applyFinding(draft, x);
    expect(lifts(next)[0]).toEqual(["seated-cable-row 3", "cable-curl 3"]);
    expect(of(next, "order")).toEqual([]);
  });

  it("only advises where the limit is a rule of thumb", () => {
    const many = "pull-up 5, seated-cable-row 5";
    const high = week([many, many, "barbell-row 5"], growing("back"));
    expect(of(high, "ceiling")).toEqual([]);
    const more = week([many, many, "", ""], growing("back"));
    expect(of(more, "ceiling")).toEqual([]);
    const most = week([`${many}, cable-pullover 2`, many], growing("back"));
    expect(of(most, "ceiling")[0].text).toMatch(/^Back: 22 direct sets\./);
    expect(of(most, "crowded")[0].text).toBe(
      "Day 1 has 12 direct sets for back. Formline plans up to 10.",
    );
    for (const kind of ["ceiling", "crowded"] as const)
      expect(of(most, kind)[0].change).toBeUndefined();
  });

  it("notices a lone lift beside a big day, a lift to outgrow and calves", () => {
    const chest = "barbell-bench-press 6";
    const lone = week([chest, "cable-fly", "", "", chest, ""]);
    expect(of(lone, "stray").map((x) => x.id)).toEqual(["stray:d2s1"]);
    expect(of(week([chest, "cable-fly", ""]), "stray")).toEqual([]);

    expect(of(week(["push-up"]), "hard-to-load")).toHaveLength(1);
    expect(
      of(week(["push-up"], { experience: "beginner" }), "hard-to-load"),
    ).toEqual([]);
    // Nothing else is there to use.
    expect(
      of(week(["push-up"], { equipment: ["bodyweight"] }), "hard-to-load"),
    ).toEqual([]);

    expect(of(week(["seated-calf-raise"]), "bent-knee")).toHaveLength(1);
    expect(
      of(week(["seated-calf-raise, standing-calf-raise"]), "bent-knee"),
    ).toEqual([]);
  });
});

describe("weeks that are not finished or not usual", () => {
  it("says nothing is short until every day has known lifts", () => {
    const grow = growing("quads", "hamstrings");
    const kinds = (draft: Draft) => all(draft).map((x) => x.kind);
    const days = ["back-squat 3", "leg-extension 2", "pec-deck 3"];
    expect(kinds(week(days, grow))).toContain("second-day");
    expect(kinds(week([...days, ""], grow))).not.toContain("second-day");
    const lost = week([...days.slice(0, 2), "gone-from-library 3"], grow);
    expect(kinds(lost)).not.toContain("second-day");
    expect(review(week(["", "", ""]))).toEqual({
      headline: null,
      findings: [],
      kept: [],
    });
  });

  it("copes with a single day", () => {
    const draft = week([SPLIT[3]]);
    expect(all(draft).some((x) => x.kind === "second-day")).toBe(false);
    for (const x of offered(draft)) applyFinding(draft, x);
  });

  it("keeps a lift without a match where it is", () => {
    const draft = week(["machine-chest-press 4, unheard-of 3, push-up 3", ""]);
    draft.unknown.d1s2 = "Landmine press";
    const [x] = of(week(["machine-chest-press 6, push-up 3", ""]), "same-job");
    expect(x.kind).toBe("same-job");
    for (const x of offered(draft)) {
      const next = applyFinding(draft, x);
      expect(next.unknown).toEqual(draft.unknown);
      expect(next.plan.days[0].slots.map((s) => s.id)).toContain("d1s2");
    }
  });
});

describe("applying and keeping", () => {
  it("does nothing for advice, or once the week has changed", () => {
    const draft = split();
    const { findings } = review(draft);
    const advice = findings.find((x) => !x.change)!;
    expect(applyFinding(draft, advice)).toBe(draft);
    const [hinge] = findings;
    const next = applyFinding(draft, hinge);
    expect(applyFinding(next, hinge)).toBe(next);
    // The same finding, but it would do something else by now.
    const add = findings.find((x) => x.id === "second-day:calves")!;
    const busy = applyFinding(
      draft,
      findings.find((x) => x.id.startsWith("same-job:d2"))!,
    );
    const now = all(busy).find((x) => x.id === add.id)!;
    const other: Finding = {
      ...now,
      change: { ...now.change!, edits: [] },
    };
    expect(applyFinding(busy, other)).toBe(busy);
  });

  it("can be undone like any other change", () => {
    const draft = split();
    for (const x of offered(draft)) {
      const next = applyFinding(draft, x);
      const text = x.change!.done;
      const change = changeOf(draft, next, { text, at: "", dayId: "d1" });
      expect(undoChange(next, change)?.plan, x.id).toEqual(draft.plan);
    }
  });

  it("keeps a finding away through later edits, until it is let back", () => {
    const id = "same-job:d2:lat-pulldown,pull-up";
    const kept = keepFinding(split(), id);
    expect(keepFinding(kept, id)).toBe(kept);
    const next = applyFinding(kept, all(kept)[0]);
    expect(next).not.toBe(kept);
    expect(all(next).map((x) => x.id)).not.toContain(id);
    expect(review(next).kept.map((x) => x.id)).toEqual([id]);
    expect(review(unkeepFinding(kept, id)).findings).toEqual(all(split()));
  });
});

/* Properties, on weeks nobody would build and on those the planner makes */

const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const LEVELS: Priority[] = ["off", "grow", "grow", "maintain", "emphasize"];

function anyWeek(seed: number): Draft {
  const next = random(seed);
  const pick = <T>(list: readonly T[]) =>
    list[Math.floor(next() * list.length)];
  const owned = equipment.filter(() => next() < 0.7);
  const priorities = Object.fromEntries(
    muscles.map((m) => [m, pick(LEVELS)]),
  ) as Record<Muscle, Priority>;
  const base = applySetup(
    { ...profile, equipment: owned.length ? owned : ["bodyweight"] },
    { bench: next() < 0.5, rack: next() < 0.5 },
  );
  const days = Array.from({ length: 2 + Math.floor(next() * 5) }, () => {
    const day = new Set(
      Array.from({ length: Math.floor(next() * 9) }, () => pick(exercises).id),
    );
    return [...day].map((id) => `${id} ${1 + Math.floor(next() * 6)}`).join();
  });
  return week(days, {
    ...base,
    priorities,
    goal: Object.values(priorities).includes("emphasize")
      ? "specialize"
      : "balanced",
    minutes: pick([30, 45, 60, 90]),
    experience: pick(["beginner", "intermediate", "advanced"] as const),
    volume: pick(["lean", "standard", "high"] as const),
    cutting: next() < 0.3,
    excluded: exercises.filter(() => next() < 0.1).map((x) => x.id),
  });
}

/** Sets that growing and held muscles are short of. */
const missing = ({ plan }: Draft) => {
  const sets = directSets(counted(plan).days);
  return muscles.map((m) =>
    Math.max(0, targetSets(plan.profile, m) - (sets[m] ?? 0)),
  );
};
const told = (draft: Draft, kind: string) =>
  observe(draft.plan).filter((x) => x.id.startsWith(`${kind}:`)).length;

function checkChange(draft: Draft, finding: Finding): Draft {
  const next = applyFinding(draft, finding);
  expect(next).not.toBe(draft);
  if (!saveProblem(draft)) expect(saveProblem(next)).toBeNull();
  const was = over(draft);
  over(next).forEach((n, i) => expect(n).toBeLessThanOrEqual(was[i]));
  const before = missing(draft);
  missing(next).forEach((n, i) => expect(n).toBeLessThanOrEqual(before[i]));
  // A muscle with nothing can go on to have too little.
  for (const kinds of [
    ["day"],
    ["most"],
    ["order"],
    ["equipment"],
    ["gap", "low"],
  ]) {
    const count = (d: Draft) => kinds.reduce((n, k) => n + told(d, k), 0);
    expect(count(next), kinds[0]).toBeLessThanOrEqual(count(draft));
  }
  const had = new Set(draft.plan.days.flatMap((d) => d.slots.map((s) => s.id)));
  for (const day of next.plan.days) {
    const ids = day.slots.map((s) => s.exerciseId);
    expect(new Set(ids).size).toBe(ids.length);
  }
  for (const step of finding.change!.edits)
    if ("exerciseId" in step) {
      expect(hasExercise(step.exerciseId)).toBe(true);
      expect(available(draft.plan.profile, step.exerciseId)).toBe(true);
      if (step.kind === "swap") expect(had.has(step.slotId)).toBe(true);
    }
  return next;
}

/** Every offer by itself, then all of them in some order. */
function checkWeek(start: Draft, seed: number): number {
  const offers = offered(start);
  for (const x of offers) checkChange(start, x);
  const next = random(seed);
  let draft = start;
  for (let n = 0, open = offers; open.length; open = offered(draft)) {
    draft = checkChange(draft, open[Math.floor(next() * open.length)]);
    expect(n++).toBeLessThan(40);
  }
  return offers.length;
}

it("tells a lift for the chest from one that only helps it", () => {
  const counts = (exerciseId: string, muscle: Muscle) =>
    isFor({ exerciseId }, muscle);
  expect(counts("barbell-bench-press", "chest")).toBe(true);
  for (const id of ["dip", "close-grip-bench"]) {
    expect(counts(id, "chest")).toBe(false);
    expect(counts(id, "triceps")).toBe(true);
  }
  expect(counts("bulgarian-split-squat", "quads")).toBe(true);
  // So triceps work leaves a day of six chest sets as it is.
  const day = "barbell-bench-press 6, dip 4, close-grip-bench 4";
  const said = review(week([day], { experience: "beginner" })).findings;
  expect(said.map((x) => x.id)).not.toContain("crowded:d1:chest");
});

it("swaps in place only for a lift with the same turn on the day", () => {
  const hinges = exercises.filter(
    ({ id }) =>
      pattern(id) === "hinge" && directMuscles(id).includes("hamstrings"),
  );
  expect(hinges.length).toBeGreaterThan(1);
  for (const { id } of hinges) {
    expect(isCompound(id), id).toBe(true);
    for (const x of exercises) {
      expect(mustPrecede(id, x.id)).toBe(mustPrecede("deadlift", x.id));
      expect(mustPrecede(x.id, id)).toBe(mustPrecede(x.id, "deadlift"));
    }
  }

  const [push] = of(
    week(["barbell-bench-press 4, push-up 3, pull-up 4, seated-cable-row 3"]),
    "same-job",
  );
  expect(push.change!.edits).toMatchObject([
    { kind: "remove", slotId: "d1s2" },
    { kind: "add", at: 3 },
  ]);
  const [squat] = of(
    week(["leg-extension 4, back-squat 3, bodyweight-squat 4"]),
    "same-job",
  );
  expect(squat.change!.edits).toEqual([
    { kind: "swap", slotId: "d1s3", exerciseId: "leg-press" },
  ]);
});

it("names a first step for a long day only if it gives back a quarter", () => {
  const day =
    "barbell-bench-press 4, dumbbell-bench-press 3, pull-up 4, seated-cable-row 4, db-lateral-raise 4";
  const minutes = dayMinutes(week([day]).plan.days[0]);
  const text = (over: number) =>
    of(week([day], { minutes: minutes - over }), "time")[0].text;
  // The swap for a pec deck gives back 3 minutes.
  expect(of(week([day]), "same-job")[0].change!.action).toBe(
    "Swap for Pec Deck",
  );
  expect(text(12)).toContain("Swap for Pec Deck first");
  expect(text(13)).not.toContain("first");
});

describe("on any week", () => {
  const seeds = Array.from({ length: 80 }, (_, i) => i + 1);

  it("offers nothing that makes a week worse or cannot be used", () => {
    const offers = seeds.map((seed) => checkWeek(anyWeek(seed), seed));
    expect(offers.filter(Boolean).length).toBeGreaterThan(30);
  }, 20_000);

  it("always says the same, and leaves the draft alone", () => {
    for (const seed of seeds) {
      const draft = anyWeek(seed);
      const text = JSON.stringify(draft);
      expect(review(draft)).toEqual(review(JSON.parse(text)));
      expect(JSON.stringify(draft)).toBe(text);
      const ids = all(draft).map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  }, 20_000);

  it("keeps exactly the finding that someone keeps", () => {
    for (const seed of seeds.slice(0, 40)) {
      const draft = anyWeek(seed);
      const findings = all(draft);
      // How to shorten a day, or make room on it, depends on what stays. So does
      // whether a swap already covers a lift for an Off muscle.
      const fixed = (list: Finding[]) =>
        list.filter(
          (x) =>
            !["time", "second-day"].includes(x.kind) &&
            (x.kind !== "off-muscle" || x.change),
        );
      for (const { id } of findings) {
        const left = all(keepFinding(draft, id));
        const others = findings.filter((x) => x.id !== id);
        const said = left.map((x) => x.id);
        expect(said).not.toContain(id);
        expect(said).toEqual(expect.arrayContaining(others.map((x) => x.id)));
        expect(fixed(left)).toEqual(fixed(others));
      }
    }
  }, 20_000);
});

it("leaves most weeks of the planner alone, and makes none worse", () => {
  // research/review/check.mjs does this for every profile of the sweeps.
  let [plans, quiet] = [0, 0];
  for (const splitStyle of [undefined, "focused"] as const)
    for (const days of [2, 3, 4, 5, 6])
      for (const minutes of [45, 60, 75])
        for (const volume of ["lean", "standard", "high"] as const)
          for (const experience of ["intermediate", "advanced"] as const) {
            const plan = generatePlan({
              ...profile,
              days,
              minutes,
              volume,
              experience,
              ...(splitStyle && { splitStyle }),
            });
            const draft = { ...week([""]), plan, dayId: plan.days[0].id };
            if (!checkWeek(draft, ++plans)) quiet++;
          }
  expect(plans).toBe(180);
  expect(quiet).toBeGreaterThan(160);
}, 20_000);
