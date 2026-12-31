import { muscles, type Plan, type Profile } from "../model";
import { defaultProfile, generatePlan, keepWorkouts } from "../planner";
import { fresh } from "../session";
import { CHOSEN_REASON } from "../planning/dose";
import { refresh } from "../setup/refresh";
import { isSuggestion } from "./made";

const NOW = 1_800_000_000_000;
const saved = (plan: Plan) => isSuggestion(fresh(plan, NOW));
const plan = generatePlan(defaultProfile());
/** As the review screen hands it on. */
const edited = (next: Plan) => refresh(plan, next);

it("knows every kind of suggestion as one", () => {
  const goals: Partial<Profile>[] = [
    {},
    { cutting: true },
    { days: 2, minutes: 30 },
    { goal: "maintain" },
    { equipment: ["dumbbell"] },
  ];
  for (const change of goals)
    expect(saved(generatePlan({ ...defaultProfile(), ...change }))).toBe(true);
  for (const muscle of muscles) {
    const profile = defaultProfile();
    const focus = generatePlan({
      ...profile,
      goal: "specialize",
      priorities: { ...profile.priorities, [muscle]: "emphasize" },
    });
    expect([focus.name, saved(focus)]).toEqual([focus.name, true]);
  }
});

it("knows a plan that someone built or changed", () => {
  const [first, ...others] = plan.days;
  const made: Record<string, Plan> = {
    built: { ...plan, reasons: [CHOSEN_REASON] },
    "a day renamed": edited({
      ...plan,
      days: [{ ...first, name: "My custom day" }, ...others],
    }),
    "a day removed": edited({ ...plan, days: others }),
    "the plan renamed": edited({ ...plan, name: "Spring" }),
    "a name that looks like ours": edited({ ...plan, name: "Holiday focus" }),
    "the same workouts for other goals": keepWorkouts(plan, {
      ...plan.profile,
      goal: "maintain",
    }),
    "one that says nothing": { ...plan, reasons: [] },
  };
  for (const [name, one] of Object.entries(made))
    expect([name, saved(one)]).toEqual([name, false]);
  // Swapped on Today, which changes the plan and not what is said about it.
  const state = fresh(plan, NOW);
  const swapped = structuredClone(state);
  swapped.plan.days[0].slots.reverse();
  expect(isSuggestion(swapped)).toBe(false);
});
