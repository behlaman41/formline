import type { Session, State } from "../model";
import { finish, start } from "../session";
import { NEW_PLAN, withWorkout, workouts } from "../sync/testing/world";
import { compare, onlyIn, planText } from "./compare";

const NOW = Date.parse("2026-12-31T12:00:00");
/** The next workout, with its first set logged at this weight. */
function trained(state: State, kg: number, now = NOW, reps = 8): State {
  const open = start(state, now);
  const active = structuredClone(open.active!) as Session;
  active.entries[0].sets[0] = { kg, reps, rir: 2 };
  return finish({ ...open, active }, now + 1000);
}
const change = (state: State, work: (copy: State) => void) => {
  const copy = structuredClone(state);
  work(copy);
  return copy;
};

const base = workouts(1);

it("names the set that differs, as the reviewer's two phones had it", () => {
  const { one, other, note } = compare(
    trained(base, 50),
    trained(base, 80, NOW + 60_000),
  );
  expect(one).toHaveLength(1);
  expect(one[0]).toMatch(/^.+, 31 Dec: .+ 50 kg × 8$/);
  expect(other).toEqual([one[0].replace("50 kg", "80 kg")]);
  expect(note).toBeNull();
});

it("tells sets apart that only differ in effort, and those not logged", () => {
  const mine = trained(base, 50);
  const effort = change(mine, ({ history }) => {
    history.at(-1)!.entries[0].sets[0] = { kg: 50, reps: 8, rir: null };
  });
  expect(compare(mine, effort).one[0]).toContain("50 kg × 8, 2 in reserve");
  expect(compare(mine, effort).other[0]).toContain("effort not noted");
  const less = change(mine, ({ history }) => {
    history.at(-1)!.entries[0].sets[0] = "skip";
  });
  expect(compare(mine, less).other[0]).toMatch(/ skipped$/);
});

it("says when each was begun if the sets are the same", () => {
  const { one, other } = compare(
    trained(base, 50),
    trained(base, 50, NOW + 5 * 60_000),
  );
  expect([one[0], other[0]]).toEqual([
    expect.stringMatching(/begun 31 Dec, 12:00$/),
    expect.stringMatching(/begun 31 Dec, 12:05$/),
  ]);
});

it("names workouts that only one of them has, and counts the rest", () => {
  let more = base;
  for (let i = 0; i < 5; i++) more = withWorkout(more);
  const { one, other, note } = compare(base, more);
  expect(one).toEqual([]);
  expect(other).toHaveLength(3);
  expect(other[2]).toBe("And 3 more workouts");
  expect(note).toBeNull();
  expect(onlyIn(one, other)).toEqual([
    "Everything in it is in the other log too.",
  ]);
  expect(onlyIn(other, one)).toBe(other);
  expect(onlyIn([], [])).toEqual([]);
});

it("includes the workout in progress", () => {
  const open = start(base, NOW);
  expect(compare(open, base).one[0]).toMatch(/, in progress: no sets logged$/);
});

it("shows both plans by name and days, or what differs in a day", () => {
  const renamed = change(NEW_PLAN, ({ plan }) => {
    plan.days[0].name = "My custom day";
  });
  expect(compare(renamed, NEW_PLAN)).toEqual({
    one: [`Plan: ${planText(renamed.plan)}`],
    other: [`Plan: ${planText(NEW_PLAN.plan)}`],
    note: null,
  });
  expect(planText(renamed.plan)).toMatch(/, \d days: My custom day, /);
  const [day] = NEW_PLAN.plan.days;
  const fewer = change(NEW_PLAN, ({ plan }) => void plan.days[0].slots.pop());
  expect(compare(NEW_PLAN, fewer).one[0]).toContain(`Plan, ${day.name}: `);
  expect(compare(NEW_PLAN, fewer).other[0]).toBe(
    `Plan, ${day.name}: ${day.slots.length - 1} exercises`,
  );
});

it("never leaves two different logs without a word", () => {
  expect(compare(base, base).note).toBe("Both are the same.");
  const later = change(base, (copy) => void (copy.pass = 2));
  expect(compare(base, later).one[0]).toMatch(/^Week 1, /);
  expect(compare(base, later).other[0]).toMatch(/^Week 2, /);
  const other = change(base, ({ plan }) => void plan.profile.minutes++);
  expect(compare(base, other).note).toMatch(/^The workouts, sets and days/);
});
