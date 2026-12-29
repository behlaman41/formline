import { describe, expect, it } from "vitest";
import { exercise, type Muscle } from "../model";
import { directMuscles } from "../movements";
import { eligibleExercises } from "../planning/dose";
import { patchSlot } from "../setup/edit";
import {
  acceptFocus,
  addLift,
  addUnknown,
  counted,
  createDraft,
  missingFocus,
  saveProblem,
  settle,
  type Draft,
} from "./model";
import { compareMoves } from "./moves";
import { directOptions } from "./observations";
import { applyRoom, findRoom, whyNot, type Ask, type Choice } from "./room";
import { changeOf, undoChange } from "./slot-edits";
import { dayFacts, muscleFacts, muscleOrder } from "./week-facts";

const ARMS = ["db-lateral-raise", "cable-curl", "triceps-pushdown"];
const PULLS = ["seated-cable-row", "lat-pulldown"];
const NAMES = ["Upper A", "Lower A", "Upper B", "Lower B"];
const UPPER = ["barbell-bench-press", ...PULLS, ...ARMS];
const LOWER = [
  "back-squat",
  "romanian-deadlift",
  "leg-extension",
  "seated-leg-curl",
  "standing-calf-raise",
];
const build = (...days: string[][]): Draft =>
  days.reduce<Draft>(
    (draft, lifts, i) =>
      lifts.reduce(addLift, { ...draft, dayId: draft.plan.days[i].id }),
    createDraft(days.length, null),
  );
const withProfile = (
  draft: Draft,
  profile: Partial<Draft["plan"]["profile"]>,
): Draft => ({
  ...draft,
  plan: { ...draft.plan, profile: { ...draft.plan.profile, ...profile } },
});
const withFocus = (draft: Draft, ...focus: Muscle[]): Draft =>
  withProfile(draft, {
    goal: "specialize",
    priorities: {
      ...draft.plan.profile.priorities,
      ...Object.fromEntries(focus.map((m) => [m, "emphasize"])),
    },
  });
/** The week that design/builder/proposal.md builds. */
function proposal(names = NAMES): Draft {
  const four = build(
    UPPER,
    LOWER,
    ["incline-dumbbell-press", ...PULLS, ...ARMS],
    [
      "romanian-deadlift",
      "back-squat",
      "leg-extension",
      "lying-leg-curl",
      "standing-calf-raise",
    ],
  );
  const { days } = four.plan;
  const plan = patchSlot(four.plan, days[3].id, days[3].slots[0].id, {
    sets: 4,
  });
  return {
    ...four,
    plan: {
      ...plan,
      days: plan.days.map((d, i) => ({ ...d, name: names[i] })),
    },
  };
}
const ask = (draft: Draft, day: number, how: Partial<Ask> = {}): Ask => ({
  muscle: "rear_delts",
  exerciseId: "reverse-pec-deck",
  dayId: draft.plan.days[day].id,
  minutes: 45,
  every: false,
  ...how,
});
const find = (draft: Draft, how: Partial<Ask> = {}, day = 0) =>
  findRoom(draft, ask(draft, day, how));
const minutesOf = ({ days }: Choice) =>
  days.map(({ day, minutes }) => [day.name, minutes.was, minutes.now]);
const setsOf = ({ muscles }: Choice) =>
  Object.fromEntries(muscles.map((x) => [x.muscle, x.sets.now - x.sets.was]));
const SWAP_AND_MOVE = "Replace Dumbbell Lateral Raise and move 2 lifts";
const titled = (all: Choice[], title: string) =>
  all.find((x) => x.title === title)!;
const frozen = <T>(value: T): T => {
  if (value && typeof value === "object" && !Object.isFrozen(value))
    Object.values(Object.freeze(value)).forEach(frozen);
  return value;
};
const lifts = (draft: Draft) =>
  draft.plan.days.map((d) => d.slots.map((s) => `${s.exerciseId}x${s.sets}`));

describe("rear delts on Upper A in 45 minutes, in the week of the proposal", () => {
  const draft = frozen(proposal());
  const room = find(draft);

  it("keeps all work first, then gives up the least", () => {
    expect(room.fits.map(({ title }) => title)).toEqual([
      "Add Reverse Pec Deck and move 3 lifts",
      SWAP_AND_MOVE,
      "Replace Dumbbell Lateral Raise and do 4 fewer sets",
    ]);
    expect(setsOf(room.fits[0])).toEqual({ rear_delts: 3 });
    expect(setsOf(room.fits[2])).toEqual({
      rear_delts: 3,
      side_delts: -3,
      chest: -1,
      back: -2,
      triceps: -1,
    });
    for (const { over } of room.fits) expect(over).toBe(0);
  });

  it("finds that the raise makes way and two lifts go to Lower A", () => {
    const choice = titled(room.fits, SWAP_AND_MOVE);
    expect(minutesOf(choice)).toEqual([
      ["Upper A", 56, 42],
      ["Lower A", 46, 60],
    ]);
    expect(setsOf(choice)).toEqual({ side_delts: -3, rear_delts: 3 });
    expect(
      choice.lifts.map((x) => [
        x.slot.exerciseId,
        x.replaces,
        x.from?.name,
        x.day.name,
        x.place,
        x.sets.now,
      ]),
    ).toEqual([
      ["reverse-pec-deck", "db-lateral-raise", undefined, "Upper A", 4, 3],
      ["cable-curl", undefined, "Upper A", "Lower A", 6, 3],
      ["triceps-pushdown", undefined, "Upper A", "Lower A", 7, 3],
    ]);
  });

  it("says that the swap alone saves no time", () => {
    const swap = titled(room.misses, "Replace Dumbbell Lateral Raise");
    expect(minutesOf(swap)).toEqual([["Upper A", 56, 56]]);
    expect(whyNot(swap, room.ask)).toBe(
      "Saves no time. Upper A would still be 11 min over.",
    );
  });

  it("rejects the moves when every day has to fit, and names each day over", () => {
    const every = find(draft, { every: true });
    expect(titled(every.fits, SWAP_AND_MOVE)).toBeUndefined();
    const choice = titled(every.misses, SWAP_AND_MOVE);
    expect(choice.over).toBe(15 + 11 + 4);
    expect(minutesOf(choice)).toEqual([
      ["Upper A", 56, 42],
      ["Lower A", 46, 60],
      ["Upper B", 56, 56],
      ["Lower B", 49, 49],
    ]);
    expect(whyNot(choice, every.ask)).toBe(
      "Lower A would still be 15 min over. Also over: Upper B by 11 and Lower B by 4.",
    );
    // What is left is fewer sets, on every day that is over.
    expect(every.fits).toHaveLength(1);
    for (const { minutes } of every.fits[0].days)
      expect(minutes.now).toBeLessThanOrEqual(45);
    expect(every.fits[0].days).toHaveLength(4);
  });

  it("goes by the lifts and not by the names or the last answer", () => {
    const plain = (all: Choice[]) =>
      all.map((x) => [x.title, x.days.map((d) => d.minutes), setsOf(x)]);
    const other = find(proposal(["Legs", "Upper", "Rest", "x"]));
    for (const again of [find(draft), other]) {
      expect(plain(again.fits)).toEqual(plain(room.fits));
      expect(plain(again.misses)).toEqual(plain(room.misses));
    }
  });
});

describe("every choice, for any muscle, time and week", () => {
  const six = build(UPPER, LOWER, UPPER, LOWER, UPPER.slice(0, 3), LOWER);
  const weeks = {
    four: proposal(),
    six,
    focus: withFocus(proposal(), "side_delts", "back"),
    dates: withProfile(proposal(), {
      schedule: [60, 30, 75, 50].map((minutes, i) => ({
        weekday: i * 2,
        minutes,
      })),
    }),
    open: addUnknown(
      { ...build(UPPER, LOWER, []), dayId: "none" },
      "Belt squat",
    ),
  };
  for (const [name, made] of Object.entries(weeks))
    it(`is exact, once per day and nothing else in the ${name} week`, () => {
      const draft = frozen(made);
      const { plan } = draft;
      let seen = 0;
      for (const muscle of muscleOrder)
        for (const minutes of [30, 45, 60, 90])
          for (const every of [false, true]) {
            const day = (seen + minutes) % plan.days.length;
            const exerciseId = eligibleExercises(plan.profile, muscle)[0].id;
            const room = find(
              draft,
              { muscle, exerciseId, minutes, every },
              day,
            );
            expect(room.fits.length).toBeLessThanOrEqual(4);
            expect(room.misses.length).toBeLessThanOrEqual(3);
            for (const choice of [...room.fits, ...room.misses]) {
              seen++;
              const next = applyRoom(draft, room, choice)!;
              const known = counted(next.plan);
              // The preview is the result.
              const facts = dayFacts(known);
              for (const x of choice.days) {
                const i = next.plan.days.findIndex((d) => d.id === x.day.id);
                expect(facts[i].minutes).toBe(x.minutes.now);
                expect(x.over.now).toBe(Math.max(0, facts[i].minutes - x.cap));
                expect(x.cap).toBe(every || i === day ? minutes : x.limit);
              }
              const before = muscleFacts(counted(plan));
              for (const [i, fact] of muscleFacts(known).entries())
                expect(fact.sets - before[i].sets).toBe(
                  setsOf(choice)[fact.muscle] ?? 0,
                );
              expect(setsOf(choice)[muscle]).toBeGreaterThan(0);
              // It fits or it is said why not.
              expect(room.fits.includes(choice)).toBe(!choice.over);
              expect(whyNot(choice, room.ask) === "").toBe(!choice.over);
              // Nothing else changes.
              const { plan: _, ...rest } = next;
              const { plan: __, ...kept } = draft;
              expect(rest).toEqual(kept);
              expect(next.plan.profile).toBe(plan.profile);
              const told = new Set(choice.lifts.map((x) => x.slot.id));
              const was = new Map(
                plan.days.flatMap((d) => d.slots.map((s) => [s.id, s])),
              );
              const now = next.plan.days.flatMap((d) => d.slots);
              const ids = new Set(now.map((s) => s.id));
              expect(ids.size).toBe(now.length);
              for (const id of was.keys()) expect(ids.has(id)).toBe(true);
              for (const s of now) {
                if (!told.has(s.id)) expect(s).toEqual(was.get(s.id));
                const old = was.get(s.id)?.sets ?? 0;
                if (s.sets < old) expect(s.sets).toBeGreaterThanOrEqual(2);
              }
              for (const d of next.plan.days) {
                const lifts = d.slots.map((s) => s.exerciseId).filter(Boolean);
                expect(new Set(lifts).size).toBe(lifts.length);
              }
            }
          }
      expect(seen).toBeGreaterThan(100);
    }, 30_000);

  it("stays quick with six long days", () => {
    const long = [...UPPER, ...LOWER, "leg-press", "pec-deck", "face-pull"];
    const draft = build(long, long, long, LOWER, UPPER, LOWER);
    const since = performance.now();
    find(draft, { minutes: 60, every: true });
    expect(performance.now() - since).toBeLessThan(1_000);
  });
});

describe("what it respects", () => {
  it("needs nothing else to change while there is time", () => {
    const { fits, misses } = find(proposal(), { minutes: 70 });
    expect(fits[0].title).toBe("Add Reverse Pec Deck");
    expect(fits[0].lifts).toHaveLength(1);
    expect(misses).toEqual([]);
    // The settings still say 60, and nothing changes them.
    expect(fits[0].notes).toEqual([
      "Upper A would be 3 min past the 60 in your settings.",
    ]);
  });

  it("offers two sets where three are too many", () => {
    const draft = build(UPPER, LOWER);
    const { fits } = find(draft, { minutes: 61 });
    const short = titled(fits, "Add only 2 sets of Reverse Pec Deck");
    expect(minutesOf(short)).toEqual([["Day 1", 56, 61]]);
  });

  it("keeps the limit of each other day, and none over it takes a lift", () => {
    const draft = withProfile(proposal(), {
      schedule: [60, 50, 60, 55].map((minutes, i) => ({
        weekday: i * 2,
        minutes,
      })),
    });
    const room = find(draft);
    for (const { days } of room.fits)
      for (const { day, minutes, limit } of days)
        if (day.name !== "Upper A")
          expect(minutes.now).toBeLessThanOrEqual(limit);
    // Lower A has 4 minutes left and Lower B 6, and the smallest lift takes 7.
    expect(room.fits.map(({ title }) => title)).toEqual([
      "Replace Dumbbell Lateral Raise and do 4 fewer sets",
    ]);
  });

  it("spares focus work, and says so where it cannot", () => {
    const draft = withFocus(proposal(), "side_delts", "back");
    const { fits } = find(draft);
    for (const choice of fits) {
      expect(setsOf(choice).side_delts).toBeUndefined();
      expect(setsOf(choice).back).toBeUndefined();
    }
    const only = withFocus(
      build(["db-lateral-raise", "machine-lateral-raise"], LOWER),
      "side_delts",
    );
    const { misses, fits: rest } = find(only, { minutes: 20 });
    const swap = [...rest, ...misses].find((x) => setsOf(x).side_delts)!;
    expect(swap.notes).toContain(
      "Side delts is set to Focus and loses 3 sets.",
    );
  });

  it("gives more sets to a lift that is there, up to six", () => {
    const draft = proposal();
    const more = {
      muscle: "side_delts",
      exerciseId: "db-lateral-raise",
    } as const;
    const { fits } = find(draft, { ...more, minutes: 65 });
    expect(fits[0].title).toBe("Add 3 sets of Dumbbell Lateral Raise");
    expect(fits[0].lifts[0].slot.id).toBe(draft.plan.days[0].slots[3].id);
    expect(fits[0].lifts[0].sets).toEqual({ was: 3, now: 6 });
    const full = find({ ...draft, plan: fits[0].plan }, more);
    expect(full.fits).toEqual([]);
    expect(full.problem).toMatch(/already has 6 sets or more on Upper A/);
  });

  it("adds two sets while a muscle is only held", () => {
    const draft = withProfile(proposal(), {
      priorities: {
        ...proposal().plan.profile.priorities,
        rear_delts: "maintain",
      },
    });
    expect(find(draft, { minutes: 90 }).fits[0].lifts[0].sets.now).toBe(2);
  });

  it("does not use a lift without its equipment or on the avoid list", () => {
    const draft = proposal();
    const avoids = withProfile(draft, { excluded: ["reverse-pec-deck"] });
    expect(find(avoids)).toMatchObject({
      fits: [],
      misses: [],
      problem: "Reverse Pec Deck: On your avoid list.",
    });
    const home = withProfile(draft, { equipment: ["dumbbell", "cable"] });
    expect(find(home).problem).toBe("Reverse Pec Deck: Needs machines.");
  });

  it("says that nothing fits, with the closest first", () => {
    const { fits, misses, ask } = find(proposal(), {
      minutes: 20,
      every: true,
    });
    expect(fits).toEqual([]);
    expect(misses.length).toBeGreaterThan(0);
    for (const x of misses) expect(whyNot(x, ask)).toMatch(/min over/);
  });

  it("offers each week once, and never fewer sets that cut nothing", () => {
    // Too short to cut anything, so only a swap or a move makes room.
    const short = (draft: Draft): Draft => ({
      ...draft,
      plan: {
        ...draft.plan,
        days: draft.plan.days.map((day) => ({
          ...day,
          slots: day.slots.map((slot) => ({ ...slot, sets: 2 })),
        })),
      },
    });
    const draft = short(build(UPPER, LOWER));
    let options = 0;
    for (let minutes = 25; minutes <= 60; minutes++) {
      const { fits } = find(draft, { minutes });
      options += fits.length;
      const weeks = fits.map(({ plan }) =>
        JSON.stringify(
          plan.days.map((d) => d.slots.map((s) => [s.exerciseId, s.sets])),
        ),
      );
      expect(new Set(weeks).size, `${minutes} min`).toBe(weeks.length);
    }
    expect(options).toBeGreaterThan(0);
  });

  it("gives the place of a week that is there already to another one", () => {
    const { fits } = find(build(UPPER, LOWER), { minutes: 40 });
    expect(fits.map(({ title }) => title)).toEqual([
      "Replace Lat Pulldown and move 2 lifts",
      "Replace Lat Pulldown, move Seated Cable Row and do 1 fewer set",
    ]);
  });

  it("counts what has no match as unknown, and leaves it alone", () => {
    const base = proposal();
    const draft = addUnknown(
      { ...base, dayId: base.plan.days[0].id },
      "Belt squat",
    );
    const room = find(draft);
    expect(room.uncounted).toBe(1);
    const slot = draft.plan.days[0].slots.at(-1)!;
    for (const { plan } of room.fits)
      expect(plan.days[0].slots).toContain(slot);
  });

  it("can start an empty day", () => {
    const draft = build(UPPER, LOWER, []);
    const { fits } = find(draft, {}, 2);
    expect(minutesOf(fits[0])).toEqual([["Day 3", 0, 12]]);
    expect(fits).toHaveLength(1);
  });
});

describe("three presses on a day, where another day already has three", () => {
  const PRESSES = [
    "barbell-bench-press",
    "incline-dumbbell-press",
    "machine-chest-press",
  ];
  const text = "Three chest presses, 9 sets.";

  it("is worth knowing in Find room", () => {
    const draft = build(PRESSES, PRESSES.slice(0, 2));
    const { fits } = find(
      draft,
      { muscle: "chest", exerciseId: PRESSES[2], minutes: 90 },
      1,
    );
    expect(fits[0].title).toBe("Add Machine Chest Press");
    expect(fits[0].notes).toContain(`Day 2: ${text}`);
  });

  it("is worth knowing before a move", () => {
    const draft = build(PRESSES, PRESSES.slice(0, 2), [PRESSES[2]]);
    const { to } = compareMoves(draft, draft, draft.plan.days[2].slots[0].id)!;
    expect(to.map(({ taken }) => taken)).toEqual([true, false]);
    expect(to[1].effects).toContain(text);
  });
});

describe("lifts that train a second muscle directly", () => {
  const DAY = [
    "barbell-bench-press",
    ...PULLS,
    "db-lateral-raise",
    "triceps-pushdown",
  ];
  const at = (draft: Draft, exerciseId: string, sets: number): Draft => {
    const day = draft.plan.days[0];
    const slot = day.slots.find((s) => s.exerciseId === exerciseId)!;
    return { ...draft, plan: patchSlot(draft.plan, day.id, slot.id, { sets }) };
  };
  const setsIn = ({ plan }: Choice, id: string) =>
    plan.days[0].slots.find((s) => s.exerciseId === id)?.sets;
  const cuts = ({ title }: Choice) => /fewer set/.test(title);

  for (const sets of [2, 3])
    it(`never takes sets from the Hammer Curl it adds to, with ${sets} there`, () => {
      const draft = frozen(
        at(build([...DAY, "hammer-curl"], LOWER), "hammer-curl", sets),
      );
      const how = { muscle: "biceps", exerciseId: "hammer-curl" } as const;
      let cut = 0;
      for (let minutes = 30; minutes <= 60; minutes++)
        for (const every of [false, true]) {
          const { fits, misses } = find(draft, { ...how, minutes, every });
          for (const choice of [...fits, ...misses]) {
            const now = setsIn(choice, "hammer-curl")!;
            expect(now).toBeGreaterThan(sets);
            expect(setsOf(choice).biceps).toBe(now - sets);
            expect(choice.lifts[0].sets).toEqual({ was: sets, now });
            const by = `${now - sets} set${now - sets > 1 ? "s" : ""}`;
            expect(choice.title).toMatch(
              new RegExp(`^Add (only )?${by} of Hammer Curl`),
            );
            expect(choice.done).toMatch(`${by} of Hammer Curl added`);
          }
          cut += fits.filter(cuts).length;
        }
      // Other lifts still give up sets for it.
      expect(cut).toBeGreaterThan(0);
    });

  it("neither cuts nor replaces a Dip to make room for chest", () => {
    const draft = frozen(
      at(build(["dip", ...PULLS, ...ARMS], LOWER), "dip", 4),
    );
    const how = { muscle: "chest", exerciseId: "cable-fly" } as const;
    let cut = 0;
    for (let minutes = 30; minutes <= 60; minutes++) {
      const { fits, misses } = find(draft, { ...how, minutes });
      for (const choice of [...fits, ...misses]) {
        const dips = choice.plan.days.flatMap((d) =>
          d.slots.filter((s) => s.exerciseId === "dip"),
        );
        expect(dips.map((s) => s.sets)).toEqual([4]);
        expect(setsOf(choice).chest).toBe(choice.lifts[0].sets.now);
      }
      cut += fits.filter(cuts).length;
    }
    expect(cut).toBeGreaterThan(0);
  });

  it("keeps the sets of a lift whose second muscle is set to Focus", () => {
    const week = build(["hammer-curl", ...PULLS, "leg-extension"], LOWER);
    const draft = frozen(withFocus(at(week, "hammer-curl", 5), "biceps"));
    let cut = 0;
    for (let minutes = 25; minutes <= 60; minutes++) {
      const { fits } = find(draft, { minutes });
      for (const choice of fits.filter(cuts)) {
        cut++;
        expect(setsOf(choice).biceps).toBeUndefined();
      }
    }
    expect(cut).toBeGreaterThan(0);
  });

  it("tries every other lift before it replaces such a focus lift", () => {
    // Only chest has work on the other day, so only the press leaves no gap. It
    // is the heaviest of seven, and six are tried.
    const day = [
      "barbell-bench-press",
      "db-lateral-raise",
      "triceps-pushdown",
      ...LOWER.slice(2),
      "hammer-curl",
    ];
    const week = build(day, ["machine-chest-press"]);
    const { fits } = find(withFocus(week, "biceps"), { minutes: 120 });
    expect(fits.map(({ title }) => title)).toContain(
      "Replace Barbell Bench Press",
    );
  });

  it("offers more direct work with every lift that trains a muscle", () => {
    const draft = frozen(
      build(
        ["dip", "close-grip-bench", ...PULLS, "hammer-curl"],
        ["bulgarian-split-squat", "deadlift", ...LOWER.slice(2)],
      ),
    );
    for (const muscle of muscleOrder)
      for (const { id } of directOptions(draft.plan.profile, muscle))
        for (const day of [0, 1])
          for (const minutes of [30, 45]) {
            const how = { muscle, exerciseId: id, minutes, every: day > 0 };
            const room = find(draft, how, day);
            for (const choice of [...room.fits, ...room.misses]) {
              const [{ sets, replaces }] = choice.lifts;
              // For a replaced lift, these are the sets that one had.
              const was = replaces ? 0 : sets.was;
              const label = `${id} for ${muscle}: ${choice.title}`;
              expect(sets.now, label).toBeGreaterThan(was);
              expect(setsOf(choice)[muscle], label).toBe(sets.now - was);
              expect(choice.title).not.toMatch(/-\d/);
              const next = applyRoom(draft, room, choice)!;
              const change = changeOf(draft, next, {
                text: choice.done,
                at: choice.lifts[0].slot.id,
                dayId: draft.plan.days[day].id,
              });
              expect(undoChange(next, change), label).toEqual(draft);
            }
          }
  }, 30_000);

  it("says so when a lift gives the muscle no direct work", () => {
    expect(directMuscles("deadlift")).toEqual([]);
    const how = { muscle: "back", exerciseId: "deadlift" } as const;
    expect(find(build(UPPER, LOWER), how)).toMatchObject({
      fits: [],
      misses: [],
      problem: "Deadlift does not train back directly.",
    });
  });
});

describe("applying one", () => {
  const pick = (draft: Draft) => {
    const room = find(draft);
    const choice = titled(room.fits, SWAP_AND_MOVE);
    return { room, choice, next: applyRoom(draft, room, choice)! };
  };

  it("does not apply to a week that has changed since", () => {
    const draft = proposal();
    const { room, choice, next } = pick(draft);
    expect(applyRoom(structuredClone(draft), room, choice)).not.toBeNull();
    expect(applyRoom(next, room, choice)).toBeNull();
    const other = addLift(draft, "leg-press");
    expect(applyRoom(other, room, choice)).toBeNull();
    const limit = withProfile(draft, { minutes: 50 });
    expect(applyRoom(limit, room, choice)).toBeNull();
  });

  it("is taken back as one, with a gap that had been accepted", () => {
    const draft = acceptFocus(withFocus(proposal(), "rear_delts"));
    expect(missingFocus(draft)).toEqual(["rear_delts"]);
    const { choice, next } = pick(draft);
    const change = changeOf(draft, next, {
      text: choice.done,
      at: choice.lifts[0].slot.id,
      dayId: next.plan.days[0].id,
    });
    const kept = settle(draft, next);
    expect(kept.acceptedFocus).toBeUndefined();
    expect(settle(kept, undoChange(kept, change)!)).toEqual(draft);
  });

  it("tells of the weight step a replaced lift had, and Undo brings it back", () => {
    const base = proposal();
    const [{ id: dayId, slots }] = base.plan.days;
    const step = (slot: number, increment: number) => (draft: Draft) => ({
      ...draft,
      plan: patchSlot(draft.plan, dayId, slots[slot].id, { increment }),
    });
    // The raise is replaced. The curl only moves, and keeps its own.
    const draft = step(3, 1.25)(step(4, 0.5)(base));
    const { choice, next } = pick(draft);
    expect(choice.lifts.map((x) => x.step)).toEqual([
      { was: 1.25, now: 2.5 },
      undefined,
      undefined,
    ]);
    const slotIn = (from: Draft, id: string) =>
      from.plan.days.flatMap((d) => d.slots).find((s) => s.id === id)!;
    expect(slotIn(next, slots[3].id).increment).toBeUndefined();
    expect(slotIn(next, slots[4].id).increment).toBe(0.5);
    const change = changeOf(draft, next, {
      text: choice.done,
      at: slots[3].id,
      dayId,
    });
    expect(undoChange(next, change)).toEqual(draft);
    // The library's own step is no news.
    expect(pick(base).choice.lifts[0].step).toBeUndefined();
  });

  it("asks again about focus work that goes away", () => {
    const base = withFocus(
      build([...UPPER], LOWER, LOWER),
      "side_delts",
      "glutes",
    );
    const draft = acceptFocus(base);
    expect(draft.acceptedFor).toEqual(["glutes"]);
    const { slots } = draft.plan.days[0];
    const plan = patchSlot(draft.plan, draft.plan.days[0].id, slots[3].id, {
      exerciseId: "reverse-pec-deck",
    });
    const next = settle(draft, { ...draft, plan });
    expect(next.acceptedFocus).toBeUndefined();
    expect(saveProblem({ ...next, unknown: {} })).toMatch(/side delts/i);
  });

  it("leaves the draft it was asked about as it was", () => {
    const draft = proposal();
    const before = structuredClone(draft);
    const { next } = pick(draft);
    expect(draft).toEqual(before);
    expect(lifts(next)[0]).toEqual([
      "barbell-bench-pressx3",
      "seated-cable-rowx3",
      "lat-pulldownx3",
      "reverse-pec-deckx3",
    ]);
    expect(lifts(next)[1].slice(-2)).toEqual([
      "cable-curlx3",
      "triceps-pushdownx3",
    ]);
    // A moved lift is the same one, so its history goes along.
    expect(next.plan.days[1].slots.slice(-2)).toEqual(
      draft.plan.days[0].slots.slice(-2),
    );
    expect(exercise(next.plan.days[0].slots[3].exerciseId).muscleGroup).toBe(
      "rear_delts",
    );
  });
});
