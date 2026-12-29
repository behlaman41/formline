import { describe, expect, it } from "vitest";
import { muscles, type Muscle, type Plan, type Priority } from "../model";
import { directSets } from "../planning/dose";
import {
  addDraftDay,
  addLift,
  addUnknown,
  counted,
  createDraft,
  moveDraftDay,
  openDay,
  removeDraftDay,
  type Draft,
} from "./model";
import { observe } from "./observations";
import * as facts from "./week-facts";

const pick = (draft: Draft, day: number, lifts: string[]): Draft =>
  lifts.reduce(addLift, { ...draft, dayId: draft.plan.days[day].id });
const build = (...days: string[][]): Draft =>
  days.reduce(
    (draft, lifts, i) => pick(draft, i, lifts),
    createDraft(days.length, null),
  );
const scheduled = (draft: Draft, weekdays: number[], minutes: number[]) => ({
  ...draft,
  plan: {
    ...draft.plan,
    profile: {
      ...draft.plan.profile,
      schedule: weekdays.map((weekday, i) => ({
        weekday,
        minutes: minutes[i],
      })),
    },
  },
});
const of = (plan: Plan, muscle: Muscle) =>
  facts.muscleFacts(plan).find((x) => x.muscle === muscle)!;

describe("week totals", () => {
  const { plan } = build(
    ["barbell-bench-press", "seated-cable-row"],
    ["back-squat"],
    [],
  );

  it("lists every muscle once, also with nothing", () => {
    const all = facts.muscleFacts(plan);
    expect(all.map((x) => x.muscle).sort()).toEqual([...muscles].sort());
    expect(of(plan, "calves").sets).toBe(0);
  });

  it("keeps work for another muscle apart from direct sets", () => {
    const triceps = of(plan, "triceps");
    expect([triceps.sets, triceps.alsoSets]).toEqual([0, 3]);
    expect(triceps.also[0].exerciseId).toBe("barbell-bench-press");
    expect(of(plan, "chest").work).toMatchObject([{ day: "Day 1", sets: 3 }]);
  });

  it("counts a lift for what it trains, not only for its library muscle", () => {
    const { plan } = build(
      ["deadlift", "bulgarian-split-squat", "hammer-curl"],
      ["seated-cable-row"],
    );
    for (const muscle of ["quads", "glutes", "forearms", "biceps"] as const)
      expect(of(plan, muscle).sets, muscle).toBe(3);
    // A deadlift helps, but it is no row.
    expect(of(plan, "back").work.map((x) => x.exerciseId)).toEqual([
      "seated-cable-row",
    ]);
    expect(of(plan, "back").also.map((x) => x.exerciseId)).toEqual([
      "deadlift",
    ]);
    expect(of(plan, "hamstrings").sets).toBe(0);
    for (const muscle of muscles)
      expect(directSets(plan.days)[muscle] ?? 0).toBe(of(plan, muscle).sets);
  });

  it("leaves a lift without a match out of sets and time", () => {
    const base = build(["back-squat"], ["cable-curl"]);
    const more = addUnknown(base, "Belt squat");
    expect(facts.dayFacts(counted(more.plan))).toEqual(
      facts.dayFacts(counted(base.plan)),
    );
    expect(facts.isComplete(base.plan)).toBe(true);
    expect(facts.isComplete(more.plan)).toBe(false);
    expect(facts.isComplete(plan)).toBe(false);
  });

  it("keeps weekdays and limits in place when a workout moves", () => {
    const draft = scheduled(
      build(["back-squat"], ["cable-curl"], ["deadlift"]),
      [0, 2, 5],
      [60, 5, 90],
    );
    const [first, , last] = draft.plan.days;
    const moved = moveDraftDay(draft, last.id, 0);
    expect(moved.plan.profile.schedule).toEqual(draft.plan.profile.schedule);
    expect(
      facts.dayFacts(moved.plan).map(({ day, limit, over }) => ({
        id: day.id,
        limit,
        late: over > 0,
      })),
    ).toEqual([
      { id: last.id, limit: 60, late: false },
      { id: first.id, limit: 5, late: true },
      { id: draft.plan.days[1].id, limit: 90, late: false },
    ]);
  });

  it("has 2 to 6 days", () => {
    let draft = createDraft(5, null);
    draft = addDraftDay(draft)!;
    expect(draft.plan.days).toHaveLength(6);
    expect(addDraftDay(draft)).toBeNull();
    for (let i = 0; i < 6; i++)
      draft = removeDraftDay(draft, draft.plan.days[0].id);
    expect(draft.plan.days).toHaveLength(2);
  });
});

describe("guidance", () => {
  const { profile } = createDraft(4, null).plan;
  const give = (level: Priority) =>
    facts.guideFor(facts.setPriority(profile, "chest", level), "chest", 2);

  it("follows the priority, and tells a start from the range", () => {
    const grow = give("grow")!;
    expect(facts.guideText(grow)).toBe("Standard starts at 12.");
    expect(facts.rangeText(grow)).toBe("Planning range 4–24.");
    expect(facts.guideText(give("emphasize")!)).toBe("Focus starts at 18.");
    expect(give("maintain")).toMatchObject({ from: "Hold", range: null });
    expect(give("off")).toBeNull();
  });

  it("starts from recent training when there is some", () => {
    const recent = { ...profile, recent: { chest: 8 } };
    expect(facts.guideText(facts.guideFor(recent, "chest", 2)!)).toBe(
      "Your recent training suggests 8.",
    );
  });

  it("finds a day for more work by body half, then by time", () => {
    const { plan } = build(
      ["barbell-bench-press", "cable-curl"],
      ["back-squat", "leg-extension"],
      ["seated-cable-row"],
    );
    expect(facts.dayFor(plan, "calves")).toBe(plan.days[1]);
    expect(facts.dayFor(plan, "triceps")).toBe(plan.days[2]);
  });
});

describe("what someone keeps as it is", () => {
  const still = ({ plan, unknown }: Draft, away: string[]) =>
    facts.stillAway(plan, observe(plan, unknown), away);
  const idsOf = ({ plan, unknown }: Draft) =>
    observe(plan, unknown).map(({ id }) => id);
  const lifts = [["back-squat"], ["cable-curl"], ["deadlift"]];

  it("lasts for as long as the facts do", () => {
    const draft = build(...lifts);
    const low = idsOf(draft).find((id) => id.startsWith("low:quads:"))!;
    expect(still(draft, [low, "gap:chest:true"])).toEqual([
      low,
      "gap:chest:true",
    ]);
    // Another quad lift makes another count, and that is news.
    const more = pick(draft, 2, ["leg-extension"]);
    expect(still(more, [low, "gap:chest:true"])).toEqual(["gap:chest:true"]);
    expect(idsOf(more).some((id) => id.startsWith("low:quads:"))).toBe(true);
    const trained = pick(draft, 1, ["barbell-bench-press"]);
    expect(still(trained, ["gap:chest:true"])).toEqual([]);
  });

  it("keeps repeated lifts away while a name on their day has no match", () => {
    const presses = [
      "barbell-bench-press",
      "incline-dumbbell-press",
      "machine-chest-press",
    ];
    const draft = build(presses, ["back-squat"], ["deadlift"]);
    const id = idsOf(draft).find((id) => id.startsWith("repeat:"))!;
    expect(still(draft, [id])).toEqual([id]);
    const open = addUnknown(openDay(draft, draft.plan.days[0].id), "Svend");
    expect(idsOf(open)).not.toContain(id);
    expect(still(open, [id])).toEqual([id]);
    const more = pick(draft, 0, ["push-up"]);
    expect(still(more, [id])).toEqual([]);
  });

  it("outlives an empty day, which leaves gaps unsaid", () => {
    const draft = addDraftDay(build(...lifts))!;
    expect(idsOf(draft)).not.toContain("gap:chest:true");
    expect(still(draft, ["gap:chest:true", "time:day-1:90:30"])).toEqual([
      "gap:chest:true",
    ]);
    const filled = pick(draft, 3, ["seated-cable-row"]);
    expect(idsOf(filled)).toContain("gap:chest:true");
    expect(still(filled, ["gap:chest:true"])).toEqual(["gap:chest:true"]);
  });

  it("never holds back what stops a save", () => {
    const draft = addUnknown(build(...lifts), "Belt squat");
    const [first] = observe(draft.plan, draft.unknown);
    expect(first.blocks).toBe(true);
    expect(still(draft, [first.id])).toEqual([]);
  });
});

describe("training settings", () => {
  const { plan } = build(["back-squat"], ["cable-curl"]);
  const { profile } = plan;

  it("sums up a new split", () => {
    expect(facts.settingsSummary(plan)).toEqual([
      "Full gym · 60 min",
      "Balanced growth · Intermediate · Standard",
      "2 in reserve · 4 building weeks",
    ]);
  });

  it("says so when no equipment is left", () => {
    const bare = profile.equipment.reduce(facts.toggleEquipment, profile);
    expect(bare.equipment).toEqual([]);
    const [first] = facts.settingsSummary({ ...plan, profile: bare });
    expect(first).toBe("No equipment selected · 60 min");
  });

  it("names the lifts that a change rules out, without touching them", () => {
    const next = facts.toggleEquipment(profile, "cable");
    expect(next.equipment).not.toContain("cable");
    expect(facts.ruledOut({ ...plan, profile: next })).toEqual(["cable-curl"]);
    const bare = facts.toggleAccessory(profile, "rack", profile.accessories!);
    expect(facts.ruledOut({ ...plan, profile: bare })).toEqual(["back-squat"]);
  });

  it("remembers what someone said about their stations", () => {
    const noRack = facts.toggleAccessory(profile, "rack", profile.accessories!);
    const without = facts.toggleEquipment(noRack, "dumbbell");
    const again = facts.toggleEquipment(without, "dumbbell");
    expect(again.accessories).not.toContain("rack");
    expect(again.accessories).toContain("pulldown_station");
  });

  it("never sets the last muscle to off, and the goal follows the muscles", () => {
    expect(facts.setPriority(profile, "chest", "emphasize").goal).toBe(
      "specialize",
    );
    const last = muscles.reduce(
      (p, m) => facts.setPriority(p, m, "off"),
      profile,
    );
    expect(
      Object.values(last.priorities).filter((p) => p !== "off"),
    ).toHaveLength(1);
  });
});
