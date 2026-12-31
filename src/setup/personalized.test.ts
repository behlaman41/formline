import { describe, expect, test } from "vitest";
import { templates } from "../builder/starts";
import { dayLimit, type Plan } from "../model";
import { available } from "../movements";
import { dayMinutes, defaultProfile } from "../planner";
import { splitOptions } from "../planning/options";
import { recentFromHistory } from "../planning/recent";
import { begin, Clock, trainPass } from "../simulation/driver";
import { exportData, importData } from "../storage";
import { applySetup } from "./equipment";
import { emptyAnswers, personalize } from "./experience";

function checkWeek(plan: Plan) {
  expect(plan.days.length).toBeGreaterThan(0);
  for (const day of plan.days) {
    expect(day.slots.length).toBeGreaterThan(0);
    expect(dayMinutes(day)).toBeLessThanOrEqual(dayLimit(plan, day));
    for (const slot of day.slots)
      expect(available(plan.profile, slot.exerciseId)).toBe(true);
  }
  const state = begin(plan);
  const backup = exportData(state);
  expect(backup).not.toMatch(/"answers"|"options"|"consistency"|"familiarity"/);
  expect(importData(backup)).toEqual(state);
}

describe("the personalized plan is a regular, portable training block", () => {
  for (const template of templates) {
    test(`${template.days.length} days: choose, train twice and reuse actual work`, () => {
      const input = personalize(
        applySetup({ ...defaultProfile(), days: template.days.length }, {}),
        { ...emptyAnswers, duration: "never" },
        false,
      );
      const [week] = splitOptions(input, template.days);
      expect(week.days).toHaveLength(template.days.length);
      checkWeek(week);
      const clock = new Clock();
      const once = trainPass(begin(week), clock);
      expect(recentFromHistory(once)).toBeNull();
      const twice = trainPass(once, clock);
      const recent = recentFromHistory(importData(exportData(twice)));
      expect(recent?.weeks).toBe(2);
      expect(recent?.sets.chest).toBeGreaterThan(0);
    });
  }

  test("every selectable suggestion fits the actual dates, equipment and exclusions", () => {
    const input = personalize(
      applySetup(
        {
          ...defaultProfile(),
          days: 3,
          schedule: [
            { weekday: 0, minutes: 30 },
            { weekday: 3, minutes: 45 },
            { weekday: 6, minutes: 35 },
          ],
          excluded: ["dumbbell-bench-press"],
          equipment: ["dumbbell"],
        },
        { support: true },
      ),
      {
        ...emptyAnswers,
        duration: "1to3",
        consistency: "most",
        familiarity: "comfortable",
      },
      false,
    );
    const weeks = splitOptions(input);
    expect(weeks.length).toBeGreaterThan(0);
    weeks.forEach(checkWeek);
  });
});
