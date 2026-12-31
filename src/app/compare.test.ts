import { exercise } from "../model";
import type { Session, State } from "../model";
import { finish, start } from "../session";
import { NEW_PLAN, withWorkout, workouts } from "../sync/testing/world";
import { compare, planText } from "./compare";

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
  // The times differ too. Next to the sets they are only counted.
  expect(one[0]).toMatch(/, 31 Dec: .+ 50 kg × 8 and 2 more differences$/);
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

/** The last workout, changed. */
const last = (state: State, work: (session: Session) => void) =>
  change(state, ({ history }) => work(history.at(-1)!));

/** No line may stand on both sides, and one side never goes without a word. */
function told(one: State, other: State) {
  const said = compare(one, other);
  const lines = said.one.filter((line) => !line.startsWith("And "));
  expect(lines.filter((line) => said.other.includes(line))).toEqual([]);
  expect(said.note ?? said.one.concat(said.other).join()).not.toBe("");
  const back = compare(other, one);
  expect(back.note).toBe(said.note);
  expect(back.one).toHaveLength(said.other.length);
  expect(back.other).toHaveLength(said.one.length);
  return said;
}

it("says when each was begun if the sets are the same, as exactly as it takes", () => {
  const mine = trained(base, 50);
  const begun = (later: number) => {
    const theirs = last(mine, (session) => void (session.startedAt += later));
    const { one, other } = told(mine, theirs);
    return [one[0], other[0]].map((line) => line.replace(/^.*begun /, ""));
  };
  expect(begun(5 * 60_000)).toEqual(["31 Dec, 12:00", "31 Dec, 12:05"]);
  // The reviewer's case: both read "12:00".
  expect(begun(1000)).toEqual(["31 Dec, 12:00:00", "31 Dec, 12:00:01"]);
  expect(begun(7)).toEqual(["31 Dec, 12:00:00.000", "31 Dec, 12:00:00.007"]);
});

it("tells apart why a set was stopped, also when one has a workout more", () => {
  const stopped = (stop: "failure" | "discomfort") =>
    last(trained(base, 50), ({ entries }) => {
      entries[0].sets[0] = { kg: 50, reps: 4, rir: null, stop };
    });
  const mine = stopped("failure");
  const theirs = stopped("discomfort");
  for (const other of [theirs, withWorkout(theirs)]) {
    const said = told(mine, other);
    const [line] = said.one.filter((each) => each.includes("another rep"));
    expect(line).toMatch(/50 kg × 4, couldn’t do another rep$/);
    expect(
      said.other.some((each) => each.endsWith("stopped for discomfort")),
    ).toBe(true);
    expect(said.one.join()).not.toContain("in the other log too");
  }
});

it("never lets two weights read the same", () => {
  const { one, other } = told(trained(base, 50.001), trained(base, 50.002));
  expect(one[0]).toContain("exactly 50.001 kg");
  expect(other[0]).toContain("exactly 50.002 kg");
});

it("shows a set of workouts from two blocks that would read the same", () => {
  // The reviewer's two devices, which began the same plan on their own.
  const on = (kg: number, start: number) =>
    trained(
      change(NEW_PLAN, (copy) => {
        copy.blockId = `block-${start}`;
      }),
      kg,
      NOW,
    );
  const said = told(on(87, NOW - 9000), on(60, NOW - 5000));
  const [line] = said.one;
  expect(line).toMatch(/^.+, 31 Dec: .+ 87 kg × 8$/);
  expect(said.other[0]).toBe(line.replace("87 kg", "60 kg"));
  // The same weight too: then something else tells them apart.
  const same = told(
    on(60, NOW - 9000),
    last(on(60, NOW - 5000), (session) => void (session.startedAt += 60_000)),
  );
  expect(same.one[0]).toMatch(/begun 31 Dec, 12:00$/);
  expect(same.other[0]).toMatch(/begun 31 Dec, 12:01$/);
  // Nothing can tell these two apart but the start of their blocks.
  const twins = told(on(60, NOW - 9000), on(60, NOW - 5000));
  expect(twins.one).toContain("Block started 31 Dec, 11:59:51");
  expect(twins.other).toContain("Block started 31 Dec, 11:59:55");
  expect(twins.one.at(-1)).toBe("And 1 more workout");
});

it("names workouts that only one of them has with a set, and counts the rest", () => {
  let more = base;
  for (let i = 0; i < 4; i++) more = withWorkout(more);
  more = trained(more, 50, more.history.at(-1)!.startedAt + 86_400_000);
  const { one, other } = told(base, more);
  expect(one).toEqual([
    expect.stringMatching(/^Week 1, .+ next$/),
    "All its workouts are in the other log too.",
  ]);
  expect(other).toHaveLength(4);
  expect(other[0]).toMatch(/^.+: \d+ sets?, .+ × \d+$/);
  expect(other.at(-1)).toBe("And 3 more workouts");
});

it("only says that all workouts are in the other log if they are", () => {
  const more = withWorkout(base);
  const all = "All its workouts are in the other log too.";
  expect(told(base, more).one).toContain(all);
  const changes: ((session: Session) => void)[] = [
    (session) => void (session.startedAt += 1),
    (session) => void (session.finishedAt! += 1),
    (session) => void (session.feedback = { chest: { discomfort: true } }),
    (session) => void (session.recovery = { chest: "sore" }),
    (session) => void session.entries.reverse(),
    ({ entries }) => void entries[0].target.reps++,
    ({ entries }) => void entries[0].sets.push(null),
  ];
  for (const work of changes)
    expect(told(last(base, work), more).one).not.toContain(all);
});

it("includes the workout in progress, also against the finished one", () => {
  const open = start(base, NOW);
  expect(told(open, base).one[0]).toMatch(/, in progress: no sets logged$/);
  const half = change(open, ({ active }) => {
    active!.entries.forEach(({ sets }) =>
      sets.fill({ kg: 50, reps: 8, rir: 2 }),
    );
  });
  const said = told(half, finish(half, NOW + 60_000));
  expect(said.one[0]).toMatch(/, in progress: not finished$/);
  expect(said.other[0]).toMatch(/, 31 Dec: finished 31 Dec, 12:01$/);
});

it("says when each was finished", () => {
  const mine = trained(base, 50);
  const later = last(mine, (session) => void (session.finishedAt! += 60_000));
  expect(told(mine, later).other[0]).toMatch(/finished 31 Dec, 12:01$/);
});

it("shows both plans by name and days, or what differs in a day", () => {
  const renamed = change(NEW_PLAN, ({ plan }) => {
    plan.days[0].name = "My custom day";
  });
  expect(told(renamed, NEW_PLAN)).toEqual({
    one: [`Plan: ${planText(renamed.plan)}`],
    other: [`Plan: ${planText(NEW_PLAN.plan)}`],
    note: null,
  });
  expect(planText(renamed.plan)).toMatch(/, \d days: My custom day, /);
  const [day] = NEW_PLAN.plan.days;
  const gone = exercise(day.slots.at(-1)!.exerciseId).name;
  const fewer = change(NEW_PLAN, ({ plan }) => void plan.days[0].slots.pop());
  const said = told(NEW_PLAN, fewer);
  expect(said.one[0]).toMatch(
    new RegExp(`^Plan, day 1, ${day.name}: ${gone} \\d sets$`),
  );
  expect(said.other[0]).toBe(`Plan, day 1, ${day.name}: no ${gone}`);
  const turned = change(
    NEW_PLAN,
    ({ plan }) => void plan.days[0].slots.reverse(),
  );
  expect(told(NEW_PLAN, turned).other[0]).toBe(
    `Plan, day 1, ${day.name}: exercise 1 is ${gone}`,
  );
});

it("puts a change in the day that it is in, by its own name and place", () => {
  // The reviewer's case: days moved, then renamed back to the old order.
  const moved = change(NEW_PLAN, ({ plan }) => {
    const [first, second] = plan.days;
    plan.days.splice(0, 2, second, first);
    [first.name, second.name] = [second.name, first.name];
    first.slots[0].sets++;
  });
  const [first, second] = NEW_PLAN.plan.days;
  const { sets, exerciseId } = first.slots[0];
  const { name } = exercise(exerciseId);
  const said = told(NEW_PLAN, moved);
  expect(said.one[0]).toBe(`Plan, day 1, ${first.name}: ${name} ${sets} sets`);
  expect(said.other[0]).toBe(
    `Plan, day 2, ${second.name}: ${name} ${sets + 1} sets`,
  );
  // Moved, with the same sets.
  const only = change(moved, ({ plan }) => void plan.days[1].slots[0].sets--);
  expect(told(NEW_PLAN, only)).toMatchObject({
    one: [`Plan: “${first.name}” is day 1`],
    other: [`Plan: “${second.name}” is day 2`],
  });
});

it("tells the settings of the block and the goal", () => {
  const cases: [(copy: State) => void, string][] = [
    [(copy) => void copy.buildingPasses++, "building weeks in the block"],
    [(copy) => void (copy.skipDeload = true), "Block without a deload"],
    [({ plan }) => void plan.profile.rir++, "Goal: "],
    [({ plan }) => void plan.profile.minutes++, "Goal: "],
    [({ plan }) => void (plan.profile.cutting = true), "calorie deficit"],
  ];
  for (const [work, text] of cases)
    for (const log of [base, withWorkout(base)]) {
      const { one, other, note } = told(base, change(log, work));
      expect(other.join()).toContain(text);
      expect(one.join()).toMatch(/Block with a deload|building week|Goal: /);
      expect(note).toBe(
        log === base ? "The workouts are the same in both." : null,
      );
    }
});

it("counts what it does not show, and says if there is only that", () => {
  const gear = (state: State) =>
    change(state, ({ plan }) => void plan.profile.excluded.push("squat"));
  expect(told(base, gear(base)).note).toMatch(/^They aren’t the same, but /);
  const said = told(base, gear(withWorkout(base)));
  expect(said.one).toContain("And 1 more difference");
  expect(said.other).toContain("And 1 more difference");
  const early = change(base, (copy) => void (copy.loadStart = 1));
  expect(told(base, early).note).toMatch(/^They aren’t the same, but /);
});

it("never leaves two different logs without a word", () => {
  expect(compare(base, structuredClone(base)).note).toBe("Both are the same.");
  const later = change(base, (copy) => void (copy.pass = 2));
  expect(told(base, later).one[0]).toMatch(/^Week 1, /);
  expect(told(base, later).other[0]).toMatch(/^Week 2, /);
  // Whatever is changed anywhere in a log, it is noticed.
  let found = 0;
  const visit = (value: unknown, path: (string | number)[]) => {
    if (typeof value === "object" && value !== null) {
      for (const [key, each] of Object.entries(value))
        visit(each, [...path, Array.isArray(value) ? Number(key) : key]);
      return;
    }
    const key = path.at(-1)!;
    if (value === null || key === "exerciseId" || key === "restUntil") return;
    const copy = structuredClone(base);
    const into = path
      .slice(0, -1)
      .reduce((at, key) => (at as never)[key], copy as unknown) as Record<
      string | number,
      unknown
    >;
    into[key] =
      typeof value === "number"
        ? value + 1
        : typeof value === "boolean"
          ? !value
          : `${value ?? ""}x`;
    const said = compare(base, copy);
    expect(said.note, path.join(".")).not.toBe("Both are the same.");
    expect(
      said.one.concat(said.other, said.note ?? []).length,
      path.join("."),
    ).toBeGreaterThan(0);
    if (path[0] === "history")
      expect(said.one.join(), path.join(".")).not.toContain(
        "the other log too",
      );
    found++;
  };
  visit(base, []);
  expect(found).toBeGreaterThan(200);
});
