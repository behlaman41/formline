import { describe, expect, it } from "vitest";
import type { Feedback, Muscle, Offer, Plan, State } from "./model";
import { offerParts } from "./app/lineup";
import { CHOSEN_REASON } from "./planning/dose";
import { volumeHolds, volumeOffers } from "./progression";
import { decide } from "./session";
import {
  Clock,
  begin,
  handPlan,
  thriving,
  trainPass,
  type Script,
} from "./simulation/driver";
import { exportData, importData } from "./storage";

/* Extra sets in a week that someone built. The workouts are real ones, so what
   someone says after them is stored under the muscle in the library. The same
   week without the reason is one of the planner's. */

type Goals = Partial<Record<Muscle, "grow" | "maintain" | "emphasize">>;
type Days = Record<string, [string, number][]>;

const week = (days: Days, goals: Goals, chosen = true): Plan => {
  const plan = handPlan(days, { minutes: 120, volume: "standard" }, "off");
  return {
    ...plan,
    profile: {
      ...plan.profile,
      priorities: { ...plan.profile.priorities, ...goals },
    },
    reasons: chosen ? [CHOSEN_REASON] : [],
  };
};
/** Enough weeks for the last answer about recovery to be in. */
const trained = (plan: Plan, script: Script = thriving, weeks = 3): State => {
  const clock = new Clock();
  let state = begin(plan);
  for (let i = 0; i < weeks; i++) state = trainPass(state, clock, script);
  return state;
};
const offers = (plan: Plan, script?: Script) =>
  volumeOffers(trained(plan, script));
const brief = (all: Offer[]) =>
  all.map(({ muscle, slotId, delta }) => [muscle, slotId, delta]);

describe("a deadlift in a week that someone built", () => {
  // Its count has no direct sets for a deadlift, so no muscle has it to grow.
  const goals: Goals = { hamstrings: "grow", back: "grow" };

  it("is never offered as back work, or as any other", () => {
    const days: Days = { A: [["deadlift", 3]] };
    expect(offers(week(days, goals))).toEqual([]);
    expect(brief(offers(week(days, goals, false)))).toEqual([
      ["back", "A/deadlift", 1],
    ]);
  });

  it("leaves the extra set to a lift with direct sets", () => {
    const days: Days = {
      A: [
        ["deadlift", 2],
        ["lying-leg-curl", 3],
      ],
      B: [["seated-cable-row", 3]],
    };
    const all = offers(week(days, goals));
    expect(brief(all)).toEqual([
      ["back", "B/seated-cable-row", 1],
      ["hamstrings", "A/lying-leg-curl", 1],
    ]);
    expect(all.map((x) => x.reason).join()).not.toContain("Deadlift");
  });

  it("still tells of the back work in it when it was not finished", () => {
    const plan = week(
      { A: [["deadlift", 3]], B: [["seated-cable-row", 3]] },
      goals,
    );
    const cut: Script = {
      ...thriving,
      slots: {
        "A/deadlift": (e) =>
          e.target.sets > 1
            ? [
                { kg: 60, reps: e.target.reps, rir: 2 },
                ...Array.from(
                  { length: e.target.sets - 1 },
                  () => "skip" as const,
                ),
              ]
            : [{ kg: 60, reps: e.target.reps, rir: 2 }],
      },
    };
    const state = trained(plan, cut);
    expect(volumeOffers(state)).toEqual([]);
    expect(volumeHolds(state)).toMatchObject([
      {
        muscle: "back",
        reason: expect.stringContaining("Deadlift also works your back"),
      },
    ]);
  });
});

describe("a lift for a muscle that the library files elsewhere", () => {
  const CASES: [lift: string, muscle: Muscle, words: string, also: string][] = [
    ["hammer-curl", "biceps", "biceps", "forearms"],
    ["bulgarian-split-squat", "quads", "quads", "glutes"],
  ];

  it.each(CASES)("offers %s for %s", (lift, muscle, words, also) => {
    const plan = week({ A: [[lift, 3]] }, { [muscle]: "grow" });
    const state = trained(plan);
    const [offer, ...more] = volumeOffers(state);
    expect(more).toEqual([]);
    expect(offer).toMatchObject({ muscle, slotId: `A/${lift}`, delta: 1 });
    expect(offer.reason).toContain(`You finished all planned ${words} work`);
    expect(offer.reason).toContain(`It also adds work for your ${also}.`);
    expect(offerParts(offer.reason)).toMatchObject({ from: 3 });
    // The same week from the planner has nothing to grow here.
    expect(offers({ ...plan, reasons: [] })).toEqual([]);

    const after = decide(state, offer, true);
    expect(after.plan.days[0].slots[0].sets).toBe(4);
    expect(volumeOffers(after)).toEqual([]);
    // Nothing new is stored, so another device can read it.
    expect(importData(exportData(after))).toEqual(
      JSON.parse(JSON.stringify(after)),
    );
  });

  it("offers a split squat for the glutes when those are to grow", () => {
    const plan = week(
      { A: [["bulgarian-split-squat", 3]] },
      { glutes: "grow" },
    );
    expect(brief(offers(plan))).toEqual([
      ["glutes", "A/bulgarian-split-squat", 1],
    ]);
  });

  it("offers one set once when a lift is for two muscles", () => {
    const plan = week(
      { A: [["hammer-curl", 3]] },
      { biceps: "grow", forearms: "grow" },
    );
    const state = trained(plan);
    const all = volumeOffers(state);
    expect(all).toHaveLength(1);
    // A no is a no for the lift, whatever the other muscle.
    expect(volumeOffers(decide(state, all[0], false))).toEqual([]);
  });

  it("goes by the answers about the lift", () => {
    const plan = week({ A: [["hammer-curl", 3]] }, { biceps: "grow" });
    const say = (feedback: Feedback, recovery: "early" | "sore") =>
      brief(offers(plan, { feedback, recovery }));
    expect(say({ workload: "right" }, "early")).toEqual([]);
    expect(say({ workload: "easy", discomfort: true }, "early")).toEqual([]);
    expect(say({ workload: "hard" }, "sore")).toEqual([
      ["biceps", "A/hammer-curl", -1],
    ]);
  });

  it("lets the answer about the muscle itself count first", () => {
    const plan = week(
      {
        A: [
          ["cable-curl", 3],
          ["hammer-curl", 3],
        ],
      },
      { biceps: "grow" },
    );
    const own = (easy: Muscle): Script => ({
      feedback: (m) => ({ workload: m === easy ? "easy" : "right" }),
      recovery: (m) => (m === easy ? "early" : "ready"),
    });
    expect(offers(plan, own("biceps"))).toHaveLength(1);
    expect(offers(plan, own("forearms"))).toEqual([]);
  });

  it("stops at the most for a day and for a week", () => {
    const day: Days = {
      A: [
        ["cable-curl", 5],
        ["hammer-curl", 5],
      ],
    };
    expect(offers(week(day, { biceps: "grow" }))).toEqual([]);
    // Quads end at 18 sets a week on two days, and these lifts add up to it.
    const legs: [string, number][] = [
      ["leg-extension", 5],
      ["bulgarian-split-squat", 4],
    ];
    const state = trained(week({ A: legs, B: legs }, { quads: "grow" }));
    expect(volumeOffers(state)).toEqual([]);
    expect(volumeHolds(state)[0].reason).toContain(
      "No extra quads set for now. You already have 18 direct sets a week",
    );
  });

  it("adds none that would take the other muscle past its week", () => {
    const split: [string, number][] = [["bulgarian-split-squat", 5]];
    const days = (quads: number): Days => ({
      A: [["leg-extension", quads], ...split],
      B: [["leg-extension", quads], ...split],
    });
    const goals: Goals = { glutes: "grow", quads: "grow" };
    // The quads are at 18 of 18, the glutes at 10 of 30.
    expect(offers(week(days(4), goals))).toEqual([]);
    expect(offers(week(days(3), goals)).map((x) => x.muscle)).toContain(
      "glutes",
    );
    // Quads without a goal have no range to keep to.
    expect(offers(week(days(4), { glutes: "grow" }))).toHaveLength(1);
  });

  it("counts sets logged before the week was someone's own the same way", () => {
    const plan = week({ A: [["hammer-curl", 3]] }, { biceps: "grow" }, false);
    const state = trained(plan);
    expect(volumeOffers(state)).toEqual([]);
    const own = { ...state, plan: { ...state.plan, reasons: [CHOSEN_REASON] } };
    expect(brief(volumeOffers(own))).toEqual([["biceps", "A/hammer-curl", 1]]);
  });
});
