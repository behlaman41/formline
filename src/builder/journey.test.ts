// The week that design/builder/proposal.md builds by hand, from an empty draft
// to the end of its block. A built week must train exactly like the same week
// made in the ordinary editor.
import { describe, expect, it } from "vitest";
import type { Plan, State } from "../model";
import { swapFromNowOn } from "../plan-swap";
import { dayMinutes, setsByMuscle } from "../planning/dose";
import { generatePlan } from "../planner";
import { volumeOffers } from "../progression";
import { fresh, nextBlock } from "../session";
import {
  addSlot,
  moveSlot,
  patchSlot,
  removeSlot,
  renameDay,
} from "../setup/edit";
import {
  Clock,
  T0,
  begin,
  copy,
  freeze,
  open,
  straight,
  takeOffers,
  thriving,
  trainBlock,
  trainPass,
} from "../simulation/driver";
import { exportData, importData } from "../storage";
import {
  addLift,
  addUnknown,
  copyDay,
  counted,
  createDraft,
  finalPlan,
  nameDay,
  removeLift,
  saveProblem,
  swapLift,
  type Draft,
} from "./model";

const UPPER = [
  "barbell-bench-press",
  "seated-cable-row",
  "lat-pulldown",
  "db-lateral-raise",
  "cable-curl",
  "triceps-pushdown",
];
const LOWER = [
  "back-squat",
  "romanian-deadlift",
  "leg-extension",
  "seated-leg-curl",
  "standing-calf-raise",
];
const WEEK: [name: string, lifts: [id: string, sets: number][]][] = [
  ["Upper A", UPPER.map((id) => [id, 3])],
  ["Lower A", LOWER.map((id) => [id, 3])],
  [
    "Upper B",
    ["incline-dumbbell-press", ...UPPER.slice(1)].map((id) => [id, 3]),
  ],
  [
    "Lower B",
    [
      ["romanian-deadlift", 4],
      ["back-squat", 3],
      ["leg-extension", 3],
      ["lying-leg-curl", 3],
      ["standing-calf-raise", 3],
    ],
  ],
];

const lifts = (plan: Plan) =>
  plan.days.map((day) => [
    day.name,
    day.slots.map((slot) => [slot.exerciseId, slot.sets]),
  ]);
const ids = (plan: Plan) =>
  plan.days.flatMap((day) => [day.id, ...day.slots.map((slot) => slot.id)]);
const slotOf = (plan: Plan, day: number, exerciseId: string) =>
  plan.days[day].slots.find((slot) => slot.exerciseId === exerciseId)!.id;
const on = (draft: Draft, day: number): Draft => ({
  ...draft,
  dayId: draft.plan.days[day].id,
});
const edit = (draft: Draft, change: (plan: Plan) => Plan): Draft => ({
  ...draft,
  plan: change(draft.plan),
});
const day = (draft: Draft, at: number) => draft.plan.days[at].id;

/** Every step works on frozen input, so nothing may change a draft in place. */
const steps = (from: Draft, ...changes: ((draft: Draft) => Draft)[]) =>
  changes.reduce((draft, change) => freeze(change(draft)), freeze(from));

const firstHalf = (state: State | null = null) =>
  steps(
    createDraft(4, state),
    (d) => nameDay(on(d, 0), day(d, 0), "Upper", true),
    ...UPPER.map((id) => (d: Draft) => addLift(d, id)),
    (d) => nameDay(on(d, 1), day(d, 1), "Lower", true),
    ...LOWER.map((id) => (d: Draft) => addLift(d, id)),
  );

const fullWeek = (state: State | null = null) =>
  steps(
    firstHalf(state),
    (d) => copyDay(on(d, 2), day(d, 0), day(d, 2)),
    (d) =>
      swapLift(
        d,
        slotOf(d.plan, 2, "barbell-bench-press"),
        "incline-dumbbell-press",
      ),
    (d) => copyDay(on(d, 3), day(d, 1), day(d, 3)),
    (d) => swapLift(d, slotOf(d.plan, 3, "seated-leg-curl"), "lying-leg-curl"),
    (d) =>
      edit(d, (plan) =>
        moveSlot(plan, day(d, 3), slotOf(plan, 3, "romanian-deadlift"), -1),
      ),
    (d) =>
      edit(d, (plan) =>
        patchSlot(plan, day(d, 3), slotOf(plan, 3, "romanian-deadlift"), {
          sets: 4,
        }),
      ),
  );

/** The same week, made by editing a suggested plan. */
function edited(like: Plan): Plan {
  let plan = generatePlan(like.profile);
  expect(plan.days).toHaveLength(WEEK.length);
  plan.days.forEach(({ id, slots }, i) => {
    const [name, wanted] = WEEK[i];
    for (const slot of slots) plan = removeSlot(plan, id, slot.id);
    for (const [exerciseId, sets] of wanted) {
      plan = addSlot(plan, id, exerciseId);
      plan = patchSlot(plan, id, slotOf(plan, i, exerciseId), { sets });
    }
    plan = renameDay(plan, id, name);
  });
  return { ...plan, name: like.name, reasons: like.reasons };
}

/** Ids are random, so a log is compared by the place each one has in the plan. */
function placed(state: State, start: Plan) {
  let text = JSON.stringify(state);
  start.days.forEach((d, i) => {
    text = text.replaceAll(d.id, `day ${i}`);
    d.slots.forEach((slot, j) => {
      text = text.replaceAll(slot.id, `slot ${i}.${j}`);
    });
  });
  return JSON.parse(text) as unknown;
}

describe("the four-day week from the proposal", () => {
  it("has the sets, minutes and muscle totals that the phone promises", () => {
    const half = firstHalf();
    expect(half.plan.days.map(dayMinutes)).toEqual([56, 46, 0, 0]);
    const { plan } = fullWeek();
    expect(lifts(plan)).toEqual(WEEK);
    expect(plan.days.flatMap((d) => d.slots)).toHaveLength(22);
    expect(plan.days.map(dayMinutes)).toEqual([56, 46, 56, 49]);
    expect(setsByMuscle(plan.days)).toEqual({
      back: 12,
      quads: 12,
      hamstrings: 13,
      chest: 6,
      side_delts: 6,
      biceps: 6,
      triceps: 6,
      calves: 6,
    });
    expect(saveProblem(fullWeek())).toBeNull();
  });

  it("copies a day with identities of its own", () => {
    const before = firstHalf();
    const after = steps(before, (d) => copyDay(on(d, 2), day(d, 0), day(d, 2)));
    expect(after.view).toBe("day");
    expect(after.dayId).toBe(day(after, 2));
    expect(new Set(ids(after.plan)).size).toBe(ids(after.plan).length);
    expect(after.plan.days[2].slots.map((s) => [s.exerciseId, s.sets])).toEqual(
      after.plan.days[0].slots.map((s) => [s.exerciseId, s.sets]),
    );
    // Days that were there keep theirs, and the source is not changed later.
    expect(after.plan.days[0].slots).toEqual(before.plan.days[0].slots);
    const source = after.plan.days[0].slots;
    const changed = edit(after, (plan) =>
      patchSlot(plan, day(after, 2), plan.days[2].slots[0].id, { sets: 7 }),
    );
    expect(changed.plan.days[0].slots).toEqual(source);
    expect(changed.plan.days[2].slots[0].sets).toBe(7);
  });

  it("letters only names that Formline supplied", () => {
    const own = steps(
      createDraft(3, null),
      (d) => nameDay(on(d, 0), day(d, 0), "Heavy bench", false),
      (d) => addLift(d, "barbell-bench-press"),
      (d) => copyDay(on(d, 1), day(d, 0), day(d, 1)),
    );
    const [first, second] = own.plan.days.map((d) => d.name);
    expect(first).toBe("Heavy bench");
    expect(second).not.toMatch(/^Heavy bench [AB]$/);
    const supplied = steps(
      createDraft(3, null),
      (d) => nameDay(on(d, 0), day(d, 0), "Upper", true),
      (d) => addLift(d, "barbell-bench-press"),
      (d) => copyDay(on(d, 1), day(d, 0), day(d, 1)),
    );
    expect(supplied.plan.days.slice(0, 2).map((d) => d.name)).toEqual([
      "Upper A",
      "Upper B",
    ]);
  });
});

describe("a lift that is not in the library", () => {
  it("counts for nothing and stops the save until it is settled", () => {
    const ready = fullWeek();
    const asked = steps(on(ready, 1), (d) => addUnknown(d, "Belt squat"));
    const slot = asked.plan.days[1].slots.at(-1)!;
    expect(asked.unknown).toEqual({ [slot.id]: "Belt squat" });
    expect(slot.exerciseId).toBe("");
    expect(counted(asked.plan).days.map(dayMinutes)).toEqual(
      ready.plan.days.map(dayMinutes),
    );
    expect(setsByMuscle(counted(asked.plan).days)).toEqual(
      setsByMuscle(ready.plan.days),
    );
    expect(saveProblem(asked)).toEqual(expect.any(String));
    const settled = removeLift(asked, slot.id);
    expect(settled.unknown).toEqual({});
    expect(saveProblem(settled)).toBeNull();
  });

  it("is copied with its day under an identity of its own", () => {
    const both = steps(
      createDraft(2, null),
      (d) => addLift(on(d, 0), "back-squat"),
      (d) => addUnknown(d, "Belt squat"),
      (d) => copyDay(on(d, 1), day(d, 0), day(d, 1)),
    );
    const [mine, theirs] = both.plan.days.map((d) => d.slots[1].id);
    expect(theirs).not.toBe(mine);
    expect(both.unknown).toEqual({
      [mine]: "Belt squat",
      [theirs]: "Belt squat",
    });
  });
});

describe("saving", () => {
  it("needs work on every day", () => {
    expect(saveProblem(createDraft(2, null))).toEqual(expect.any(String));
    expect(saveProblem(firstHalf())).toEqual(expect.any(String));
  });

  it("starting a draft leaves the running block as it was", () => {
    const clock = new Clock();
    const live = trainPass(begin(finalPlan(fullWeek())), clock, {
      log: straight(60, 8),
    });
    const before = copy(live);
    // `live` is frozen, so a draft that wrote to it would throw here.
    const draft = fullWeek(live);
    expect(live).toEqual(before);
    const shared = new Set(ids(live.plan));
    expect(ids(draft.plan).filter((id) => shared.has(id))).toEqual([]);

    const next = fresh(finalPlan(draft), clock.next(), live);
    expect(next.history).toEqual(live.history);
    expect(next.blockId).not.toBe(live.blockId);
    expect(next).toMatchObject({ pass: 1, doneDayIds: [], active: null });
    expect(next.nextDayId).toBe(day(draft, 0));
  });

  it("takes starting weights from past lifts only when asked to", () => {
    const clock = new Clock();
    const live = trainPass(begin(finalPlan(fullWeek())), clock, {
      log: straight(60, 8),
    });
    const plan = finalPlan(fullWeek(live));
    const now = clock.next();
    const [chosen, reused] = [false, true].map((reuse) =>
      open(fresh(plan, now, live, reuse), now).active!.entries.map(
        ({ target }) => target.kg,
      ),
    );
    expect(chosen).toEqual(plan.days[0].slots.map(() => null));
    expect(reused).not.toContain(null);
  });
});

describe("a built week trains like the same week made in the editor", () => {
  const built = finalPlan(fullWeek());
  const ordinary = edited(built);
  /** Runs the same training on both and expects the same log. */
  const both = (run: (state: State) => State) => {
    const [mine, theirs] = [built, ordinary].map((plan) =>
      placed(run(begin(plan)), plan),
    );
    expect(mine).toEqual(theirs);
    return run(begin(built));
  };

  it("starts from the same targets", () => {
    const { active } = both((state) => open(state, T0));
    expect(active!.name).toBe("Upper A");
    expect(
      active!.entries.map(({ target }) => [
        target.kg,
        target.reps,
        target.sets,
        target.rir,
      ]),
    ).toEqual([6, 10, 10, 12, 10, 10].map((reps) => [null, reps, 3, 2]));
  });

  it("asks for the same the week after", () => {
    const run = (state: State) => {
      const clock = new Clock();
      return open(
        trainPass(state, clock, { log: straight(60, 12), ...thriving }),
        clock.next(),
      );
    };
    const { active, pass } = both(run);
    expect(pass).toBe(2);
    expect(active!.entries.map(({ target }) => target.kg)).not.toContain(null);
  });

  it("keeps the two versions of a repeated lift apart by slot", () => {
    const { plan } = both((state) => trainPass(state, new Clock()));
    const sets = [1, 3].map(
      (at) =>
        plan.days[at].slots.find((s) => s.exerciseId === "romanian-deadlift")!
          .sets,
    );
    expect(sets).toEqual([3, 4]);
  });

  it("offers and applies the same changes, then the same lighter week", () => {
    let offered = 0;
    const end = both((state) =>
      trainBlock(state, new Clock(), thriving, (now) => {
        offered += volumeOffers(now).length;
        return takeOffers(now);
      }),
    );
    expect(offered).toBeGreaterThan(0);
    expect(end.blockComplete).toBe(true);
    expect(end.history.some((session) => session.deload)).toBe(true);
    both((state) =>
      nextBlock(trainBlock(state, new Clock(), thriving), T0 + 1e10),
    );
  });

  it("swaps the same lift from now on", () => {
    const swapped = both((state) =>
      open(
        swapFromNowOn(
          trainPass(state, new Clock()),
          "barbell-bench-press",
          "machine-chest-press",
        ),
        T0 + 1e10,
      ),
    );
    expect(swapped.plan.days[0].slots[0].exerciseId).toBe(
      "machine-chest-press",
    );
    expect(swapped.plan.days[2].slots[0].exerciseId).toBe(
      "incline-dumbbell-press",
    );
  });

  it("survives a backup, and trains on as if it had never left", () => {
    const state = trainPass(begin(built), new Clock());
    const back = importData(exportData(state));
    expect(back).toEqual(JSON.parse(JSON.stringify(state)));
    const rest = (from: State) =>
      trainBlock(freeze(from), new Clock(T0 + 1e10), thriving);
    expect(rest(back)).toEqual(rest(state));
  });
});
