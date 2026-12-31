import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { exercise, type Plan } from "../model";
import { defaultProfile, generatePlan } from "../planner";
import { targetSets } from "../planning/dose";
import { optionLabels } from "../planning/explain";
import SplitChoices, {
  asPlan,
  sameWeek,
  splitFacts,
  versus,
} from "./SplitChoices";

const flexible = generatePlan({ ...defaultProfile(), splitStyle: "flexible" });
const focused = generatePlan({ ...defaultProfile(), splitStyle: "focused" });
/** The same answers, but nothing for the back. */
const noBack: Plan = {
  ...flexible,
  days: flexible.days.map((d) => ({
    ...d,
    slots: d.slots.filter((s) => exercise(s.exerciseId).muscleGroup !== "back"),
  })),
};

const html = (plan: Plan, options: Plan[]) =>
  renderToStaticMarkup(
    createElement(SplitChoices, { plan, options, onSelect: () => {} }),
  );

it("counts work that nothing trains in what was asked for", () => {
  const facts = splitFacts(noBack);
  const back = facts.sets.find((s) => s.muscle === "back")!;
  expect(back).toEqual({
    muscle: "back",
    planned: 0,
    target: targetSets(noBack.profile, "back"),
  });
  expect(back.target).toBeGreaterThan(0);
  expect(facts.target).toBe(splitFacts(flexible).target);
  expect(html(noBack, [noBack])).toContain(`Back 0 of ${back.target}`);
});

it("names the days in their order and says what an alternative trades", () => {
  const facts = splitFacts(flexible);
  expect(facts.days).toEqual(flexible.days.map((d) => d.name));
  expect(versus(splitFacts(noBack), facts)).toMatch(
    /^Compared with recommended: Back −\d+\.$/,
  );
  expect(versus(facts, facts)).toBe(
    "Same sets as recommended, arranged differently.",
  );
});

it("keeps the recommended one apart from the one on screen", () => {
  const out = html(focused, [flexible, focused]);
  expect(out.match(/Recommended/g)).toHaveLength(1);
  expect(out.match(/type="radio"/g)).toHaveLength(2);
  expect(out.match(/checked=""/g)).toHaveLength(1);
  // The second row is the one shown, the first is the recommended one.
  const [first, second] = out.split("<label").slice(1);
  expect(first).toContain("Recommended");
  expect(first).not.toContain("checked");
  expect(second).toContain("is-on");
  expect(second).toContain("Compared with recommended");
});

it("chooses none once the week was edited, and shows a single split without a choice", () => {
  const edited: Plan = {
    ...flexible,
    days: flexible.days.map((d, i) =>
      i ? d : { ...d, slots: d.slots.map((s) => ({ ...s, sets: s.sets + 1 })) },
    ),
  };
  expect(sameWeek(edited, flexible)).toBe(false);
  expect(sameWeek(flexible, { ...flexible })).toBe(true);
  expect(html(edited, [flexible, focused])).not.toContain("checked");
  const one = html(flexible, [flexible]);
  expect(one).toContain("Your split");
  expect(one).not.toContain("radio");
  expect(one).not.toContain("Recommended");
  expect(html(flexible, [])).toBe("");
});

const said = (plan: Plan, first: string): Plan => ({
  ...plan,
  reasons: [first, ...plan.reasons],
});

it("leaves each option's comparison on Review, out of the plan it becomes", () => {
  const best = said(
    flexible,
    "Recommended: it fits 10 of 12 chest sets, and Upper / Lower fits 8.",
  );
  const alt = said(
    focused,
    "Instead of Mixed week: chest −2. Its days group push, pull and leg work.",
  );
  expect(asPlan(best).reasons).toEqual(flexible.reasons);
  expect(asPlan(alt).reasons).toEqual(focused.reasons);
  // The radio follows the days, whatever the reasons say.
  expect(sameWeek(asPlan(alt), alt)).toBe(true);
  expect(html(asPlan(alt), [best, alt]).match(/checked=""/g)).toHaveLength(1);
  // A template fill's reason is not a comparison, and stays.
  const kept = said(
    flexible,
    "Keeps your Upper / Lower template: Upper · Lower.",
  );
  expect(asPlan(kept)).toBe(kept);
  expect(asPlan(flexible)).toBe(flexible);
});

it("gives each alternative its own reason, and the computed one only without", () => {
  const best = said(
    flexible,
    "Recommended: it fits 10 of 12 chest sets, and Upper / Lower fits 8.",
  );
  const alt = said(focused, "Instead of Mixed week: chest −2.");
  const out = html(best, [best, alt]);
  expect(out).toContain("Recommended: it fits 10 of 12 chest sets");
  const second = out.split("<label")[2];
  expect(second).toContain("Instead of Mixed week: chest −2.");
  expect(second).not.toContain("Compared with recommended");
  // What the row is described by is on the screen.
  for (const [, ids] of second.matchAll(/aria-describedby="([^"]+)"/g))
    for (const ref of ids.split(" ")) expect(out).toContain(`id="${ref}"`);
  expect(html(best, [best, focused]).split("<label")[2]).toMatch(
    /Compared with recommended|Same sets as recommended/,
  );
});

it("titles each card with the name the sentences use, never two alike", () => {
  const twin = { ...flexible, profile: { ...flexible.profile } };
  const options = [flexible, twin, focused];
  const labels = optionLabels(options);
  expect(new Set(labels).size).toBe(3);
  const titles = [
    ...html(flexible, options).matchAll(/class="sc-name">([^<]+)</g),
  ].map((m) => m[1].replace(/&amp;/g, "&"));
  expect(titles).toEqual(labels);
  expect(html(flexible, [flexible])).toContain(
    `class="sc-name">${optionLabels([flexible])[0]}<`,
  );
});
