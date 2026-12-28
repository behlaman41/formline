import { describe, expect, it } from "vitest";
import { fresh } from "../session";
import { handPlan } from "../simulation/driver";
import { shapes } from "./lifts";
import { createDraft, type Draft } from "./model";
import { templateDays, templateDraft, templates } from "./starts";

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
