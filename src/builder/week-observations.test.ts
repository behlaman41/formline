import { describe, expect, it } from "vitest";
import { addLift, addUnknown, createDraft, openDay, type Draft } from "./model";
import { observe } from "./observations";
import { reviewWeek } from "./week-observations";

/** Fills the days in order. Those without lifts stay empty. */
const build = (count: number, days: string[][]): Draft =>
  days.reduce(
    (draft, lifts, i) =>
      lifts.reduce(addLift, openDay(draft, draft.plan.days[i].id)),
    createDraft(count, null),
  );

const UPPER = ["barbell-bench-press", "seated-cable-row", "lat-pulldown"];
const LOWER = ["leg-extension", "leg-press", "standing-calf-raise"];
const kindOf = ({ id }: { id: string }) => id.split(":")[0];

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

describe("the review of a week", () => {
  it("has the same findings in the same order as the rules", () => {
    const draft = build(2, [UPPER, LOWER]);
    const findings = reviewWeek(draft);
    expect(findings.length).toBeGreaterThan(1);
    expect(findings).toEqual(observe(draft.plan, draft.unknown));
  });

  it("gives each a message and a place that is in the week", () => {
    const draft = addUnknown(build(2, [UPPER, LOWER]), "Sled drag");
    const days = new Map(draft.plan.days.map((day) => [day.id, day]));
    const findings = reviewWeek(draft);
    expect(findings.length).toBeGreaterThan(1);
    expect(new Set(findings.map(({ id }) => id)).size).toBe(findings.length);
    for (const { text, action, dayIds, fix } of findings) {
      expect(text.trim()).not.toBe("");
      expect(action.trim()).not.toBe("");
      for (const id of dayIds) expect(days.has(id)).toBe(true);
      if ("dayId" in fix) expect(days.has(fix.dayId)).toBe(true);
      if (fix.kind === "lift")
        expect(days.get(fix.dayId)!.slots.map(({ id }) => id)).toContain(
          fix.slotId,
        );
    }
  });

  it("puts a lift without a match first, under the name that was typed", () => {
    const draft = addUnknown(build(2, [UPPER, LOWER]), "Sled drag");
    const day = draft.plan.days[1];
    expect(reviewWeek(draft)[0]).toMatchObject({
      text: "“Sled drag” isn’t counted yet.",
      dayIds: [day.id],
      fix: { kind: "lift", dayId: day.id, slotId: day.slots.at(-1)!.id },
      blocks: true,
    });
  });

  it("speaks of gaps only once every day has lifts", () => {
    const kinds = (draft: Draft) => reviewWeek(draft).map(kindOf);
    expect(reviewWeek(createDraft(3, null))).toEqual([]);
    expect(kinds(build(3, [UPPER, LOWER]))).not.toContain("gap");
    expect(kinds(build(2, [UPPER, LOWER]))).toContain("gap");
  });

  it("changes nothing, and does not depend on which days are done", () => {
    const draft = freeze(build(2, [UPPER, LOWER]));
    const [day] = draft.plan.days;
    const findings = reviewWeek(draft);
    expect(reviewWeek(draft)).toEqual(findings);
    expect(reviewWeek({ ...draft, done: { [day.id]: "[]" } } as Draft)).toEqual(
      findings,
    );
  });
});
