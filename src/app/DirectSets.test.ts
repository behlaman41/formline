import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Day } from "../model";
import { DirectSets } from "./DirectSets";

const week = (...lifts: [string, number][]): Day[] => [
  {
    id: "d1",
    name: "Day 1",
    slots: lifts.map(([exerciseId, sets], i) => ({
      id: `s${i}`,
      exerciseId,
      sets,
    })),
  },
];
const html = (days: Day[], chosen = true, start = days) =>
  renderToStaticMarkup(createElement(DirectSets, { days, start, chosen }));

it("says so when someone's own week has no direct sets", () => {
  const only = week(["deadlift", 3]);
  expect(html(only)).toContain("No muscle gets direct sets this week.");
  expect(html(only)).not.toContain("<ul");
  // In a week of the planner a deadlift is for the back.
  expect(html(only, false)).toContain("<li><span>Back</span>");
});

it("lists the muscles, the most first, with what changed", () => {
  const text = html(
    week(["cable-curl", 2], ["back-squat", 4]),
    true,
    week(["cable-curl", 3], ["back-squat", 4]),
  );
  expect(text.indexOf("Quads")).toBeLessThan(text.indexOf("Biceps"));
  expect(text).toContain("width:100%");
  expect(text).toContain("width:50%");
  expect(text).toMatch(/2<small> down 1<\/small>/);
  expect(text).not.toContain("No muscle");
});
