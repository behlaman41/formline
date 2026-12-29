import { dayLimit, exercise, hasExercise } from "../model";
import type { Day, Muscle, Plan, Slot } from "../model";
import { directMuscles, isCompound, isMain } from "../movements";
import {
  ARMS,
  DELTS,
  LEGS,
  MAX_SLOT_SETS,
  TORSO,
  dayMinutes,
  priorityOf,
  directSets,
} from "../planning/dose";
import { addSlot, muscleNames, patchSlot, same } from "../setup/edit";
import { orderNote } from "../setup/order";
import { blocked } from "./lifts";
import { addLift, counted, moveLift, swapLift, type Draft } from "./model";
import { compareMoves, type Change } from "./moves";
import { cheapestCut, sideEffects } from "./observations";
import { listed, lower, muscleOrder, plural } from "./week-facts";

/* Where more work for one muscle could go, within a time that someone tries
   out. Every choice is a whole plan, made with the edits a thumb can make, and
   everything said about it is read off that plan. Nothing here changes a
   draft or a setting. */

export interface Ask {
  muscle: Muscle;
  exerciseId: string;
  /** The day that should train it. */
  dayId: string;
  /** Only for this comparison. The limits in the settings stay. */
  minutes: number;
  /** Whether every day has to fit it. Otherwise the others keep their limit. */
  every: boolean;
}

export interface LiftChange {
  slot: Slot;
  /** The lift that was in its place. */
  replaces?: string;
  /** Kilograms per step, when the replaced lift had a step of its own. */
  step?: Change;
  sets: Change;
  /** The day it comes from, when that is another one. */
  from?: Day;
  /** Where it is afterwards. */
  day: Day;
  /** Its number in training order there, and whether it is the last one. */
  place: number;
  last: boolean;
}
export interface DayChange {
  day: Day;
  minutes: Change;
  /** What it is compared with here, and what the settings say. */
  cap: number;
  limit: number;
  over: Change;
  changed: boolean;
}
export interface MuscleChange {
  muscle: Muscle;
  sets: Change;
}
export interface Choice {
  plan: Plan;
  title: string;
  /** What Week says once it is done. */
  done: string;
  /** The lift that was asked for comes first. */
  lifts: LiftChange[];
  /** Days that change, and with "every day" all of them. */
  days: DayChange[];
  muscles: MuscleChange[];
  /** What else someone would want to know before agreeing. */
  notes: string[];
  /** Minutes past what was asked for, over all of `days`. */
  over: number;
}
export interface Room {
  ask: Ask;
  /** The week it is about. For any other one it is out of date. */
  plan: Plan;
  /** Lifts without a match. No total is sure while there are any. */
  uncounted: number;
  fits: Choice[];
  /** The closest ones that do not fit. */
  misses: Choice[];
  /** Why there is nothing to compare. */
  problem?: string;
}

/** More than this is another week, not room in this one. */
const MOST_MOVES = 3;
/** Lifts of the day that are tried. This keeps the work bounded. */
const MOST_TRIED = 6;
/** With moves as well, cuts are only tried on the closest weeks. */
const MOST_CUT = 40;
/** What a lift keeps, and the smallest number of sets to add. */
const FEWEST = 2;
const MOST_FITS = 4;
const MOST_MISSES = 3;

const known = (slot: Slot) => hasExercise(slot.exerciseId);
const muscleOf = (slot: Slot) => exercise(slot.exerciseId).muscleGroup;
/** Whether its sets count for this muscle, which can be its second one. */
const trains = (slot: Slot, muscle: Muscle) =>
  directMuscles(slot.exerciseId).includes(muscle);
const isFocus = (plan: Plan, slot: Slot) =>
  directMuscles(slot.exerciseId).some(
    (muscle) => priorityOf(plan.profile, muscle) === "emphasize",
  );
const nameOf = (slot: Slot) => exercise(slot.exerciseId).name;
const dayIn = (plan: Plan, id: string) => plan.days.find((d) => d.id === id)!;
const stepOf = (slot: Slot) =>
  slot.increment ?? exercise(slot.exerciseId).loadIncrement;
const totalSets = (plan: Plan) => directSets(counted(plan).days);

const regionOf = (muscle: Muscle) =>
  [LEGS, TORSO, ARMS, DELTS].findIndex((region) => region.includes(muscle));
/** How much of a workout rests on a lift. Small lifts give way first. */
const weightOf = ({ exerciseId }: Slot) =>
  isMain(exerciseId) ? 4 : isCompound(exerciseId) ? 2 : 1;

/** Lexical, lower first. */
const byScore = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

function dayChanges(plan: Plan, next: Plan, ask: Ask): DayChange[] {
  const [before, after] = [counted(plan), counted(next)];
  return next.days.flatMap((day, i) => {
    const here = day.id === ask.dayId;
    const changed = day !== plan.days[i];
    if (!changed && !here && !ask.every) return [];
    const limit = dayLimit(plan, day);
    const cap = here || ask.every ? ask.minutes : limit;
    const minutes = {
      was: dayMinutes(before.days[i]),
      now: dayMinutes(after.days[i]),
    };
    return {
      day,
      minutes,
      cap,
      limit,
      over: {
        was: Math.max(0, minutes.was - cap),
        now: Math.max(0, minutes.now - cap),
      },
      changed,
    };
  });
}

function muscleChanges(plan: Plan, next: Plan): MuscleChange[] {
  const [before, after] = [totalSets(plan), totalSets(next)];
  return muscleOrder
    .map((muscle) => ({
      muscle,
      sets: { was: before[muscle] ?? 0, now: after[muscle] ?? 0 },
    }))
    .filter(({ sets }) => sets.was !== sets.now);
}

/** What a week gives up: focus work first, then a muscle's last sets. */
function losses(plan: Plan, muscles: MuscleChange[]) {
  const less = muscles.filter(({ sets }) => sets.now < sets.was);
  const lost = (all: MuscleChange[]) =>
    all.reduce((sum, { sets }) => sum + sets.was - sets.now, 0);
  const level = ({ muscle }: MuscleChange) => priorityOf(plan.profile, muscle);
  return {
    focus: lost(less.filter((x) => level(x) === "emphasize")),
    gaps: less.filter((x) => !x.sets.now && level(x) !== "off").length,
    sets: lost(less),
  };
}

/* Looking for them */

interface Try {
  plan: Plan;
  /** Fewer sets than usual, so that nothing else has to change. */
  short?: boolean;
  /** The size of the lifts that were moved or replaced. */
  weight: number;
  /** What the moves would add to the checks of their new days. */
  effects: number;
}
interface Scored extends Try {
  over: number;
  /** How it compares with others of its kind, and with other kinds. */
  score: number[];
  rank: number[];
}

function scored(plan: Plan, ask: Ask, x: Try): Scored {
  const days = dayChanges(plan, x.plan, ask);
  const lost = losses(plan, muscleChanges(plan, x.plan));
  const over = days.reduce((sum, day) => sum + day.over.now, 0);
  const touched = days.filter((day) => day.changed).length;
  const slack = Math.min(...days.map(({ cap, minutes }) => cap - minutes.now));
  const short = x.short ? 1 : 0;
  const first = [lost.focus, lost.gaps];
  const last = [x.effects, touched, -slack];
  return {
    ...x,
    over,
    score: [over, ...first, x.weight, lost.sets, ...last],
    rank: [...first, lost.sets, short, x.weight, ...last],
  };
}
const byFit = (a: Scored, b: Scored) => byScore(a.score, b.score);
const best = (all: Scored[]): Scored | undefined => [...all].sort(byFit)[0];
/** One that fits, or else the one that makes most sense by itself. */
const likely = (all: Scored[]): Scored | undefined =>
  best(all.filter(({ over }) => !over)) ??
  [...all].sort((a, b) => byScore(a.score.slice(1), b.score.slice(1)))[0];

/** Every way to pick one, two or three. */
const subsets = <T>(items: readonly T[], most = MOST_MOVES): T[][] =>
  most < 1
    ? []
    : items.flatMap((item, i) => [
        [item],
        ...subsets(items.slice(i + 1), most - 1).map((rest) => [item, ...rest]),
      ]);

/** The lift and its sets on the day, before anything makes room for it. */
function additions(draft: Draft, { dayId, exerciseId }: Ask) {
  const { plan } = draft;
  const day = dayIn(plan, dayId);
  const there = day.slots.find((s) => s.exerciseId === exerciseId);
  const withSets = (from: Plan, slotId: string, sets: number) =>
    patchSlot(from, dayId, slotId, { sets });
  // As many sets as this lift gets from the list.
  const empty = { ...plan, days: [{ ...day, slots: [] }] };
  const [{ sets: usual }] = addSlot(empty, dayId, exerciseId).days[0].slots;
  if (there) {
    const most = Math.min(usual, MAX_SLOT_SETS - there.sets);
    const more = (by: number) => withSets(plan, there.id, there.sets + by);
    return most < 1
      ? null
      : { full: more(most), short: most > 1 ? more(1) : undefined };
  }
  const full = addLift({ ...draft, dayId }, exerciseId).plan;
  const slot = dayIn(full, dayId).slots.at(-1)!;
  return {
    full,
    short: usual > FEWEST ? withSets(full, slot.id, FEWEST) : undefined,
  };
}

/** The lift in the place of another one, from the same region first. */
function replacements(draft: Draft, ask: Ask): Try[] {
  const { plan } = draft;
  const cost = (slot: Slot) =>
    weightOf(slot) +
    (regionOf(muscleOf(slot)) === regionOf(ask.muscle) ? 0 : 1);
  const focus = (slot: Slot) => (isFocus(plan, slot) ? 1 : 0);
  return dayIn(plan, ask.dayId)
    .slots.filter((slot) => known(slot) && !trains(slot, ask.muscle))
    .reverse()
    .sort((a, b) => focus(a) - focus(b) || cost(a) - cost(b))
    .slice(0, MOST_TRIED)
    .map((slot) => ({
      slot,
      plan: swapLift(draft, slot.id, ask.exerciseId).plan,
    }))
    .filter((x) => x.plan !== plan)
    .map((x) => ({ plan: x.plan, weight: cost(x.slot), effects: 0 }));
}

/** The same with one to three lifts of the day on other days. */
function relocations(draft: Draft, ask: Ask, starts: Try[]): Try[] {
  const { plan } = draft;
  const open = new Map(
    dayIn(plan, ask.dayId)
      .slots.filter((s) => known(s) && s.exerciseId !== ask.exerciseId)
      .reverse()
      .sort((a, b) => weightOf(a) - weightOf(b))
      .slice(0, MOST_TRIED)
      .map((slot) => [
        slot.id,
        new Map(
          compareMoves(draft, draft, slot.id)!
            .to.filter(({ taken }) => !taken)
            .map(({ day, effects }) => [day.id, effects.length]),
        ),
      ]),
  );
  const roomOn = (from: Plan, dayId: string) => {
    const day = dayIn(from, dayId);
    const cap = ask.every ? ask.minutes : dayLimit(plan, day);
    return cap - dayMinutes(dayIn(counted(from), dayId));
  };
  return starts.flatMap((start) => {
    const movable = dayIn(start.plan, ask.dayId).slots.filter(
      // The new lift can be in the slot of the one it replaced. It stays.
      (s) => open.has(s.id) && s.exerciseId !== ask.exerciseId,
    );
    return subsets(movable.reverse()).flatMap((picked): Try[] => {
      // Later lifts give way first, and arrive in training order.
      const slots = picked.reverse();
      /** `to` picks a day for one lift, as the week is by then. */
      const move = (to: (from: Plan, days: string[]) => string | undefined) => {
        let next: Plan | null = start.plan;
        let effects = start.effects;
        for (const slot of slots) {
          const days: Map<string, number> = open.get(slot.id)!;
          const dayId = to(next, [...days.keys()]);
          if (dayId === undefined || !days.has(dayId)) return [];
          next = moveLift({ ...draft, plan: next }, slot.id, dayId).plan;
          effects += days.get(dayId)!;
        }
        const weight = slots.reduce((sum, s) => sum + weightOf(s), 0);
        return [{ plan: next, effects, weight: start.weight + weight }];
      };
      return [
        // Together on one day, and each to whichever has the most time left.
        ...plan.days.flatMap(({ id }) => move(() => id)),
        ...(slots.length > 1
          ? move((from, days) =>
              days.reduce<string | undefined>(
                (a, b) =>
                  a !== undefined && roomOn(from, a) >= roomOn(from, b) ? a : b,
                undefined,
              ),
            )
          : []),
      ];
    });
  });
}

/** The same with fewer sets, or null when that is not enough or not needed. */
function reduced(ask: Ask, start: Try): Try | null {
  let { plan } = start;
  for (const { id } of plan.days) {
    if (id !== ask.dayId && !ask.every) continue;
    // Direct work for the muscle, so also the lift that was asked for, focus
    // work and short lifts all stay as they are.
    const stays = (slot: Slot) =>
      slot.sets <= FEWEST || trains(slot, ask.muscle) || isFocus(plan, slot);
    for (;;) {
      const day = dayIn(counted(plan), id);
      if (dayMinutes(day) <= ask.minutes) break;
      const cut = cheapestCut(day, stays);
      if (!cut || stays(cut.slot)) return null;
      plan = patchSlot(plan, id, cut.slot.id, { sets: cut.slot.sets - 1 });
    }
  }
  return plan === start.plan ? null : { ...start, plan };
}

function search(draft: Draft, ask: Ask, added: { full: Plan; short?: Plan }) {
  const look = (all: Try[]) => all.map((x) => scored(draft.plan, ask, x));
  const start = (plan: Plan): Try => ({ plan, weight: 0, effects: 0 });
  const add = start(added.full);
  const swaps = replacements(draft, ask);
  const [whole] = look([add]);
  const swap = likely(look(swaps));
  if (!whole.over) return { add: whole, swap };
  const short =
    added.short && look([{ ...start(added.short), short: true }])[0];
  const move = look(relocations(draft, ask, [add]));
  const both = look(relocations(draft, ask, swaps));
  const cut = (all: Try[]) =>
    best(
      look(all.flatMap((x) => reduced(ask, x) ?? [])).filter((x) => !x.over),
    );
  const closest = [...move, ...both].sort(byFit).slice(0, MOST_CUT);
  return {
    add: whole,
    short,
    swap,
    move: best(move),
    // With the swap alone there would be nothing to move for.
    both: swap?.over === 0 ? undefined : best(both),
    cut: cut([add, ...swaps]) ?? cut(closest),
  };
}

/* Saying what they are */

function liftChanges(plan: Plan, next: Plan, ask: Ask): LiftChange[] {
  const was = new Map(
    plan.days.flatMap((day) =>
      day.slots.map((slot) => [slot.id, { day, slot }]),
    ),
  );
  const all = next.days.flatMap((day) =>
    day.slots.flatMap((slot, i): LiftChange[] => {
      const old = was.get(slot.id);
      const moved = !!old && old.day.id !== day.id;
      const other = !!old && old.slot.exerciseId !== slot.exerciseId;
      if (old && !moved && !other && old.slot.sets === slot.sets) return [];
      return [
        {
          slot,
          replaces: other ? old.slot.exerciseId : undefined,
          step:
            other && old.slot.increment !== undefined
              ? { was: stepOf(old.slot), now: stepOf(slot) }
              : undefined,
          sets: { was: old?.slot.sets ?? 0, now: slot.sets },
          from: moved ? old.day : undefined,
          day,
          place: i + 1,
          last: i === day.slots.length - 1,
        },
      ];
    }),
  );
  const asked = ({ slot, day }: LiftChange) =>
    day.id === ask.dayId && slot.exerciseId === ask.exerciseId;
  return [...all.filter(asked), ...all.filter((x) => !asked(x))];
}

function wordsFor([target, ...rest]: LiftChange[], short = false) {
  const { slot, sets, day, replaces } = target;
  const name = nameOf(slot);
  const by = sets.now - sets.was;
  const [title, done] = replaces
    ? [
        `Replace ${exercise(replaces).name}`,
        `${name} replaced ${exercise(replaces).name}`,
      ]
    : sets.was
      ? [
          `Add ${short ? "only " : ""}${plural(by, "set")} of ${name}`,
          `${plural(by, "set")} of ${name} added`,
        ]
      : [
          short ? `Add only ${plural(by, "set")} of ${name}` : `Add ${name}`,
          `${name} added to ${day.name}`,
        ];
  const moved = rest.filter((x) => x.from);
  const cut = rest.reduce((sum, x) => sum + x.sets.was - x.sets.now, 0);
  const only = moved.length === 1 && nameOf(moved[0].slot);
  return {
    title: listed([
      title,
      ...(moved.length ? [`move ${only || `${moved.length} lifts`}`] : []),
      ...(cut ? [`do ${plural(cut, "fewer set")}`] : []),
    ]),
    done: [
      done,
      ...(moved.length ? [`${only || `${moved.length} lifts`} moved`] : []),
      ...(cut ? [plural(cut, "fewer set")] : []),
    ].join(", "),
  };
}

function notesFor(
  plan: Plan,
  next: Plan,
  lifts: LiftChange[],
  days: DayChange[],
  muscles: MuscleChange[],
): string[] {
  const [before, after] = [counted(plan), counted(next)];
  return [
    ...new Set([
      ...muscles.flatMap(({ muscle, sets }) => {
        if (sets.now >= sets.was) return [];
        const level = priorityOf(plan.profile, muscle);
        const name = muscleNames[muscle];
        return [
          ...(level === "emphasize"
            ? [
                `${name} is set to Focus and loses ${plural(sets.was - sets.now, "set")}.`,
              ]
            : []),
          ...(!sets.now && level !== "off"
            ? [`Nothing would train ${lower(muscle)} directly any more.`]
            : []),
        ];
      }),
      ...days
        .filter(
          ({ changed, minutes, limit, cap }) =>
            changed && minutes.now > limit && cap > limit,
        )
        .map(
          ({ day, minutes, limit }) =>
            `${day.name} would be ${minutes.now - limit} min past the ${limit} in your settings.`,
        ),
      ...days
        .filter(({ changed }) => changed)
        .flatMap(({ day }) => {
          const note = orderNote(dayIn(after, day.id));
          return note && note !== orderNote(dayIn(before, day.id))
            ? [`${day.name}: ${note}`]
            : [];
        }),
      ...lifts
        .filter((x) => x.from || x.replaces || x.sets.now > x.sets.was)
        .flatMap(({ day, slot }) =>
          sideEffects(plan, next, day.id, muscleOf(slot)).map(
            (text) => `${day.name}: ${text}`,
          ),
        ),
    ]),
  ];
}

function choiceOf(plan: Plan, ask: Ask, { plan: next, short }: Try): Choice {
  const lifts = liftChanges(plan, next, ask);
  const days = dayChanges(plan, next, ask);
  const muscles = muscleChanges(plan, next);
  return {
    plan: next,
    ...wordsFor(lifts, short),
    lifts,
    days,
    muscles,
    notes: notesFor(plan, next, lifts, days, muscles),
    over: days.reduce((sum, day) => sum + day.over.now, 0),
  };
}

/** "Lower A would still be 15 min over. Also over: Upper B by 11." */
export function whyNot({ days }: Choice, { dayId }: Ask): string {
  const over = days.filter((day) => day.over.now > 0);
  // The day itself and those that change first, then what was over anyway.
  const place = (x: DayChange) => (x.day.id === dayId ? 0 : x.changed ? 1 : 2);
  const [first, ...rest] = over.sort((a, b) => place(a) - place(b));
  if (!first) return "";
  const { day, minutes } = first;
  return [
    ...(day.id === dayId && minutes.now === minutes.was
      ? ["Saves no time."]
      : []),
    `${day.name} would ${first.over.was ? "still " : ""}be ${first.over.now} min over.`,
    ...(rest.length
      ? [
          `Also over: ${listed(rest.map((x) => `${x.day.name} by ${x.over.now}`))}.`,
        ]
      : []),
  ].join(" ");
}

/** What a week trains, whatever the IDs of new lifts are. */
const shapeOf = (plan: Plan) =>
  plan.days
    .map(({ slots }) => slots.map((s) => `${s.exerciseId}x${s.sets}`).join())
    .join("|");

/**
 * A few ways to give a muscle more direct work on one day, the ones that keep
 * the most first. Takes a moment, so ask only when someone does.
 */
export function findRoom(draft: Draft, ask: Ask): Room {
  const { plan } = draft;
  const slots = (p: Plan) => p.days.reduce((n, d) => n + d.slots.length, 0);
  const room = {
    ask,
    plan,
    uncounted: slots(plan) - slots(counted(plan)),
    fits: [],
    misses: [],
  };
  const out = blocked(plan.profile, ask.exerciseId);
  if (out)
    return { ...room, problem: `${exercise(ask.exerciseId).name}: ${out}.` };
  if (!directMuscles(ask.exerciseId).includes(ask.muscle))
    return {
      ...room,
      problem: `${exercise(ask.exerciseId).name} does not train ${lower(ask.muscle)} directly.`,
    };
  const added = additions(draft, ask);
  if (!added)
    return {
      ...room,
      problem: `${exercise(ask.exerciseId).name} already has ${MAX_SLOT_SETS} sets or more on ${dayIn(plan, ask.dayId).name}. Choose another lift for ${lower(ask.muscle)}.`,
    };
  /** Only the first of those that make the same week. */
  const once = () => {
    const seen = new Set<string>();
    return (x: Scored) => {
      const shape = shapeOf(x.plan);
      return !seen.has(shape) && !!seen.add(shape);
    };
  };
  const found = search(draft, ask, added);
  const all = Object.values(found).filter((x) => x !== undefined);
  const fits = all
    .filter(({ over }) => !over)
    .sort((a, b) => byScore(a.rank, b.rank))
    .filter(once())
    .slice(0, MOST_FITS);

  // What works for the day alone shows best what "every day" runs into.
  const alone = { ...ask, every: false };
  const local = ask.every
    ? Object.values(search(draft, alone, added))
        .filter((x) => x !== undefined && !x.over)
        .map((x) => scored(plan, ask, x!))
    : [];
  const here = ({ plan: next }: Scored) =>
    dayChanges(plan, next, ask).find(({ day }) => day.id === ask.dayId)!.over
      .now;
  const misses = [
    ...local,
    ...[found.add, found.swap].filter((x) => x !== undefined),
    ...(fits.length ? [] : all),
  ]
    .filter(({ over }) => over)
    .filter(once())
    .sort((a, b) => here(a) - here(b) || a.over - b.over)
    .slice(0, MOST_MISSES);
  const say = (x: Try) => choiceOf(plan, ask, x);
  return { ...room, fits: fits.map(say), misses: misses.map(say) };
}

/** Null when the week is not the one that was compared. */
export const applyRoom = (
  draft: Draft,
  room: Room,
  { plan }: Choice,
): Draft | null =>
  draft.plan === room.plan || same(draft.plan, room.plan)
    ? { ...draft, plan }
    : null;
