import { describe, expect, it } from "vitest";
import type { Plan } from "../model";
import { planName } from "../planning/explain";
import { fresh, start } from "../session";
import { handPlan } from "../simulation/driver";
import { exportData, validateBackup } from "../storage";
import { shapes } from "./lifts";
import {
  acceptFocus,
  addDraftDay,
  CHOSEN_REASON,
  createDraft,
  finalPlan,
  missingFocus,
  moveDraftDay,
  PLAN_NAME,
  saveProblem,
  type Draft,
} from "./model";
import {
  copyOf,
  copyPlan,
  copyProblem,
  countChanges,
  countText,
  lossOf,
  templateDays,
  templateDraft,
  templates,
} from "./starts";

const names = (d: Draft) => d.plan.days.map((day) => day.name);
const training = () =>
  fresh(
    handPlan(
      { A: [["leg-press", 2]], B: [["cable-curl", 4]] },
      {
        minutes: 45,
        excluded: ["dip"],
        schedule: [0, 3].map((weekday) => ({ weekday, minutes: 45 })),
      },
    ),
    1000,
  );

describe("templates", () => {
  it("offers each number of days once, with these names in this order", () => {
    expect(templates.map((t) => [t.name, templateDays(t)])).toEqual([
      ["Full body", ["Full body A", "Full body B"]],
      ["Push / Pull / Legs", ["Push", "Pull", "Legs"]],
      ["Upper / Lower", ["Upper A", "Lower A", "Upper B", "Lower B"]],
      [
        "Upper / Lower / Push / Pull / Legs",
        ["Upper", "Lower", "Push", "Pull", "Legs"],
      ],
      [
        "Push / Pull / Legs twice",
        ["Push A", "Pull A", "Legs A", "Push B", "Pull B", "Legs B"],
      ],
    ]);
    expect(templates.map((t) => t.days.length)).toEqual([2, 3, 4, 5, 6]);
  });

  it.each(templates)("$name is an empty week with names", (template) => {
    const d = templateDraft(template, null);
    const blank = createDraft(template.days.length, null);
    expect(d.plan.days.every((day) => !day.slots.length)).toBe(true);
    expect(d.plan.profile).toEqual(blank.plan.profile);
    expect(d.plan.name).toBe(blank.plan.name);
    expect(d.plan.reasons).toEqual(blank.plan.reasons);
    // The first day is open, with the lifts that suit it on top.
    expect(d).toMatchObject({
      dayId: d.plan.days[0].id,
      view: "lifts",
      filter: "browse",
      query: "",
      shortlist: template.days[0],
      scroll: 0,
      reuseWeights: false,
      unknown: {},
    });
    // The names are Formline’s own, so the usual rules letter them.
    expect(d.plan.days.map((day) => d.shapes[day.id])).toEqual(template.days);
    for (const shape of template.days) expect(shapes).toContain(shape);
    expect(new Set(d.plan.days.map((day) => day.id)).size).toBe(
      template.days.length,
    );
  });

  it("keeps how someone trains, and leaves their plan alone", () => {
    const state = training();
    const before = structuredClone(state);
    const d = templateDraft(templates[2], state);
    expect(d.plan.profile).toEqual(createDraft(4, state).plan.profile);
    expect(d.plan.profile).toMatchObject({ minutes: 45, excluded: ["dip"] });
    d.plan.profile.excluded.push("back-squat");
    expect(state).toEqual(before);
    expect(names(templateDraft(templates[2], null))).toEqual([
      "Upper A",
      "Lower A",
      "Upper B",
      "Lower B",
    ]);
  });
});

/** A plan with everything in it that a copy has to bring along, or leave. */
const rich = (): Plan => {
  const plan = handPlan(
    {
      A: [
        ["leg-press", 5],
        ["cable-curl", 1],
      ],
      B: [["dip", 10]],
      C: [["leg-press", 2]],
    },
    {
      goal: "specialize",
      keepOtherVolume: true,
      cutting: true,
      allowCutAdditions: true,
      experience: "advanced",
      minutes: 50,
      schedule: [1, 3, 6].map((weekday, i) => ({
        weekday,
        minutes: 40 + 5 * i,
      })),
      accessories: ["bench", "pulldown_station"],
      equipment: ["machine", "cable", "barbell"],
      excluded: ["dip"],
      recent: { quads: 9 },
      rir: 3,
      buildingPasses: 6,
      volume: "high",
    },
  );
  plan.name = "Winter block";
  plan.days[0].name = "Day 3";
  plan.days[1].name = "Heavy, with Sam";
  plan.days[2].name = "Upper B";
  plan.days[0].slots[0].increment = 2.5;
  plan.profile.priorities.quads = "emphasize";
  plan.reasons = ["Your quads come first."];
  plan.warnings = ["Something was off."];
  return plan;
};
/** What someone chose, without IDs and without what Formline says about it. */
const chosen = ({ name, profile, days }: Plan) => ({
  name,
  profile,
  days: days.map((day) => ({
    name: day.name,
    slots: day.slots.map(({ id: _, ...slot }) => slot),
  })),
});
const idsOf = (plan: Plan) =>
  plan.days.flatMap((day) => [day.id, ...day.slots.map((slot) => slot.id)]);

describe("a copy of the plan in use", () => {
  it("is the same plan, under IDs of its own", () => {
    const state = fresh(rich(), 1000);
    const before = structuredClone(state);
    const d = copyPlan(state);
    expect(chosen(d.plan)).toEqual(chosen(state.plan));
    expect(chosen(finalPlan(d))).toEqual(chosen(state.plan));
    expect(new Set([...idsOf(d.plan), ...idsOf(state.plan)]).size).toBe(14);
    expect(d).toMatchObject({
      dayId: d.plan.days[0].id,
      view: "week",
      reuseWeights: false,
      unknown: {},
    });
    expect(d.plan.reasons).toEqual([CHOSEN_REASON]);
    expect(d.plan.warnings).toEqual([]);
    expect(state).toEqual(before);
    // It opens again exactly as it was stored.
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
  });

  it("shares nothing that a change could reach", () => {
    const state = fresh(rich(), 1000);
    const before = structuredClone(state);
    const d = copyPlan(state);
    const { profile, days } = d.plan;
    profile.schedule![0].minutes = 90;
    profile.excluded.push("back-squat");
    profile.equipment.pop();
    profile.accessories!.pop();
    profile.priorities.quads = "off";
    profile.recent.quads = 1;
    days[0].slots[0].sets = 1;
    days[0].slots.pop();
    expect(state).toEqual(before);
    const copy = copyPlan(state);
    const kept = structuredClone(copy);
    state.plan.profile.schedule![0].minutes = 90;
    state.plan.profile.priorities.quads = "off";
    state.plan.days[0].slots[0].sets = 1;
    expect(copy).toEqual(kept);
  });

  it("leaves the block, its log and a swap for today where they are", () => {
    let state = start(fresh(rich(), 1000), 2000);
    state.active!.entries[0].slot.exerciseId = "leg-extension";
    state = {
      ...state,
      pass: 3,
      resolved: ["offer"],
      loadStart: 0,
      // An accepted set is part of the plan. The start of the block is not.
      baseline: rich(),
    };
    state.plan.days[0].slots[0].sets = 6;
    const d = copyPlan(state);
    expect(d.plan.days[0].slots[0]).toMatchObject({
      exerciseId: "leg-press",
      sets: 6,
      increment: 2.5,
    });
    expect(Object.keys(d).sort()).toEqual(
      Object.keys(createDraft(3, null)).sort(),
    );
    const next = fresh(finalPlan(d), 3000);
    expect(next).toMatchObject({ pass: 1, resolved: [], active: null });
  });

  it("keeps a name someone chose, but not one that Formline made up", () => {
    const plan = rich();
    const named = (name: string) =>
      copyPlan(fresh({ ...plan, name }, 1000)).plan.name;
    expect(named("Winter block")).toBe("Winter block");
    expect(named(planName(plan.profile, plan.days))).toBe(PLAN_NAME);
    expect(named(" ")).toBe(PLAN_NAME);
  });

  it("renames no day by itself, whatever moves", () => {
    let d = copyPlan(fresh(rich(), 1000));
    d = moveDraftDay(d, d.plan.days[2].id, 0);
    expect(names(d)).toEqual(["Upper B", "Day 3", "Heavy, with Sam"]);
    d = addDraftDay(d)!;
    expect(names(d).slice(0, 3)).toContain("Day 3");
    expect(names(d)).toContain("Upper B");
    // Names that say no more than the place still follow it.
    const plan = rich();
    plan.days.forEach((day, i) => (day.name = `Day ${i + 1}`));
    d = copyPlan(fresh(plan, 1000));
    expect(d.shapes).toEqual({});
    d = moveDraftDay(d, d.plan.days[2].id, 0);
    expect(names(d)).toEqual(["Day 1", "Day 2", "Day 3"]);
  });

  it("asks again about a focus without direct work", () => {
    const plan = rich();
    plan.profile.priorities.calves = "emphasize";
    const d = copyPlan(fresh(plan, 1000));
    expect(d.acceptedFocus).toBeUndefined();
    expect(missingFocus(d)).toEqual(["calves"]);
    expect(saveProblem(d)).toMatch(/^Calves is a focus/);
    expect(saveProblem(acceptFocus(d))).toBeNull();
  });

  it("adds no setting that an older plan does not have", () => {
    const plan = rich();
    delete plan.profile.volume;
    delete plan.profile.accessories;
    delete plan.profile.schedule;
    // A plan may have fewer workouts than were asked for.
    plan.profile.days = 5;
    const d = copyPlan(fresh(plan, 1000));
    for (const profile of [d.plan.profile, finalPlan(d).profile])
      expect(profile).toEqual({ ...plan.profile, days: 3 });
    expect(copyProblem(plan)).toBeNull();
  });
});

describe("a plan that a split cannot hold", () => {
  const changed = (change: (plan: Plan) => void) => {
    const plan = rich();
    change(plan);
    // Each of these is a plan that Formline opens and trains with.
    expect(() =>
      validateBackup(JSON.parse(exportData(fresh(plan, 1000)))),
    ).not.toThrow();
    return copyProblem(plan);
  };

  it("is not copied, and says why", () => {
    expect(changed(() => {})).toBeNull();
    expect(
      changed((plan) => {
        delete plan.profile.schedule;
        plan.days = plan.days.slice(0, 1);
      }),
    ).toBe("It has 1 day, and a split has 2 to 6.");
    expect(
      changed((plan) => {
        delete plan.profile.schedule;
        plan.days = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
          id: `d${i}`,
          name: `Day ${i + 1}`,
          slots: [{ id: `s${i}`, exerciseId: "leg-press", sets: 2 }],
        }));
      }),
    ).toBe("It has 7 days, and a split has 2 to 6.");
    for (const count of [2, 4])
      expect(
        changed((plan) => {
          plan.profile.days = count;
          plan.profile.schedule = [0, 1, 2, 3]
            .slice(0, count)
            .map((weekday) => ({ weekday, minutes: 45 }));
        }),
      ).toBe("Its weekdays don’t match its workouts.");
    expect(changed((plan) => (plan.days[1].name = " "))).toBe(
      "Workout 2 has no name.",
    );
    expect(changed((plan) => (plan.days[0].slots[0].sets = 11))).toBe(
      "Leg Press on Day 3 has 11 sets, and a split has up to 10.",
    );
    expect(
      changed((plan) => (plan.days[0].slots[1].exerciseId = "leg-press")),
    ).toBe("Day 3 has Leg Press twice.");
  });
});

describe("a suggestion taken to the builder", () => {
  it("is the same copy as of a plan in use, with its weight choice", () => {
    const plan = rich();
    const before = structuredClone(plan);
    const d = copyOf(plan, true);
    expect(chosen(d.plan)).toEqual(chosen(copyPlan(fresh(rich(), 1000)).plan));
    expect(d).toMatchObject({ view: "week", reuseWeights: true });
    expect(copyOf(plan).reuseWeights).toBe(false);
    expect(new Set([...idsOf(d.plan), ...idsOf(plan)]).size).toBe(14);
    d.plan.days[0].slots[0].sets = 1;
    d.plan.profile.excluded.push("back-squat");
    expect(plan).toEqual(before);
  });

  it("names every muscle that the builder counts otherwise", () => {
    // A dip is there for the triceps, and trains the chest directly too.
    const plan = handPlan({ A: [["dip", 3]], B: [["leg-press", 2]] });
    const changes = countChanges(plan);
    expect(changes).toEqual([{ muscle: "chest", before: 0, after: 3 }]);
    expect(countText(changes)).toBe("chest 0 → 3 sets");
    expect(countChanges(handPlan({ A: [["leg-press", 2]], B: [] }))).toEqual(
      [],
    );
  });
});

describe("what a replaced draft loses", () => {
  it("names the split, its days and its exercises", () => {
    const d = copyPlan(fresh(rich(), 1000));
    expect(lossOf(d)).toBe("Winter block, 3 days and 4 exercises");
    expect(lossOf(createDraft(2, null))).toBe(
      `${PLAN_NAME}, 2 days and no exercises yet`,
    );
  });
});
