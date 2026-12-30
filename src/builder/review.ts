import {
  exercise,
  type Day,
  type Exercise,
  type Muscle,
  type Plan,
  type Slot,
} from "../model";
import {
  available,
  directMuscles,
  helpedMuscles,
  isCompound,
  isFor,
  movement,
  mustPrecede,
  pattern,
} from "../movements";
import { neighbours, readSchedule } from "../planning/calendar";
import {
  LEGS,
  PULL,
  PUSH,
  TRANSITION,
  UNLOADED,
  askedSets,
  dayMinutes,
  directSets,
  eligibleExercises,
  priorityOf,
  setsFor,
  targetSets,
} from "../planning/dose";
import {
  addSlot,
  exampleWeek,
  muscleNames,
  patchSlot,
  same,
} from "../setup/edit";
import { orderNote, suggestedOrder } from "../setup/order";
import {
  counted,
  removeLift,
  swapLift,
  withoutEmptyMarks,
  type Draft,
} from "./model";
import { cheapestCut } from "./cheapest-cut";
import { placeSlot, suggestedSlots, withSlots } from "./slot-edits";
import {
  capital,
  dayFacts,
  dayMost,
  guideFor,
  isComplete,
  listed,
  lower,
  muscleFacts,
  muscleOrder,
  plural,
  type DayFact,
  type MuscleFact,
} from "./week-facts";

/* A second opinion on a week someone built, for when they ask for one. Unlike
   `observe`, which names single facts, it joins too much here with too little
   there, and offers changes. It counts with the same functions.

   Applying one finding changes the others, and another order of taps gives
   another good week. So there is no "fix everything" here: apply one, call
   `review` again, and never call where it ends the right week.

   A screen that shows this can leave out what `observe` says with the IDs
   `day:`, `most:`, `time:` and `order:`, which are all here. Only `observe` has
   lifts without a match, missing equipment, gaps and low counts, three or more
   repeats, and days in a row.

   Rules and wording: "suggestions", not "science". Most thresholds are
   coaching judgment. A check whose own threshold is a rule of thumb gives
   advice and offers no change. */

export { isFor };

/** One edit of the builder. A finding can need a few, in this order. */
export type Edit =
  | { kind: "remove"; slotId: string }
  | { kind: "swap"; slotId: string; exerciseId: string }
  | { kind: "sets"; slotId: string; sets: number }
  /** `at` is its place in that day, from 0. */
  | { kind: "add"; dayId: string; exerciseId: string; sets: number; at: number }
  | { kind: "order"; dayId: string };

export type FindingKind =
  /** A deadlift counted as back work while hamstrings are short. */
  | "hinge"
  /** Two lifts with one job on one day. */
  | "same-job"
  /**
   * A growing muscle that is short and trained on one day at most. The change
   * adds a lift, or swaps one that can go. Advice when neither is possible.
   */
  | "second-day"
  | "off-muscle"
  | "time"
  | "order"
  | "crowded"
  | "ceiling"
  | "stray"
  | "hard-to-load"
  | "bent-knee"
  /** A day of mostly arms right before a day that presses and pulls. */
  | "back-to-back";

export interface Finding {
  /** The same for as long as it is about the same thing, whatever the counts. */
  id: string;
  kind: FindingKind;
  /** The day or muscle it is about, as a heading. */
  place: string;
  muscle?: Muscle;
  dayIds: string[];
  slotIds: string[];
  /** The lifts it names, by exercise ID. */
  exerciseIds: string[];
  /** How much it matters. The list is in the order to act, not in this one. */
  severity: "high" | "medium" | "low";
  /** What a person reads. It stands without the heading. */
  text: string;
  /** How sure the science is, and about what. */
  sure: "strong" | "moderate" | "rule of thumb" | "your setting";
  why: string;
  /** Only on a suggested change. Without it this is advice. */
  change?: {
    edits: Edit[];
    /** What the button says. */
    action: string;
    /** What to say afterwards, next to Undo. */
    done: string;
  };
}

export interface Review {
  /** One sentence over the list, or null when there is nothing to join up. */
  headline: string | null;
  /** Suggested changes first, then advice. */
  findings: Finding[];
  /** What someone chose to keep as it is, and would be said otherwise. */
  kept: Finding[];
}

/*
 * The order of the list. Changes come before advice. Among them:
 *  1. a swap that feeds a short muscle and costs no time,
 *  2. what gives time back: first work that repeats, then work they said they
 *     do not want, because Off is often only the default,
 *  3. what spends time on a growing muscle, the big ones first,
 *  4. what only tidies up. A long day waits, because 2 often solves it.
 */
const RANK: Record<FindingKind, number> = {
  hinge: 0,
  "same-job": 1,
  "off-muscle": 2,
  "second-day": 3,
  time: 4,
  order: 5,
  crowded: 6,
  ceiling: 7,
  stray: 8,
  "hard-to-load": 9,
  "bent-knee": 10,
  "back-to-back": 11,
};

/** Hard to make heavier for someone past the first months. */
const HARD_TO_LOAD = new Set([
  ...UNLOADED,
  "push-up",
  "goblet-squat",
  "hamstring-walkout",
]);
/** Past about this many sets in one workout, more growth is hard to measure. */
const FULL_DAY = 10;
/** Sets for one muscle that make a day its big day. A rule of thumb. */
const BIG_DAY = 6;
/** A day with less than this left has no room for one more lift of three sets. */
const ONE_LIFT = TRANSITION + 3 * 3;
/** The time is an estimate, so an added lift leaves this much. */
const SPARE = 2;
const [FEWEST, MOST] = [2, 4];
/** Fewer sets than this solve a long day, or it needs another look. */
const MOST_CUTS = 3;
/** The part of the minutes over the limit that a first step has to give back. */
const WORTH = 0.25;
/** Movements that nobody needs while the muscle gets its main one. */
const SECOND_CHOICE = new Set(["upright_row", "front_raise"]);
/** This many pressing sets a week give the front delts all they need. */
const PRESSING_SETS = 15;
/** A muscle with this many times the sets it needs can spare a lift. */
const PLENTY = 1.5;
/** The part of its sets that leaves a muscle with little to miss. */
const NEARLY = 0.75;
/** Direct sets that are only a small session. */
const SMALL = 4;
/** Sets for biceps and triceps that make an arm day. */
const ARM_DAY = 12;
const BIG: Muscle[] = ["chest", "back", "quads", "hamstrings"];

const nameOf = (id: string) => exercise(id).name;
const muscleOf = (id: string) => exercise(id).muscleGroup;
const setsOf = (days: Day[], muscle: Muscle) => directSets(days)[muscle] ?? 0;
/** "chest keeps", but "quads keep". */
const verb = (m: Muscle, one: string, many: string) =>
  m === "chest" || m === "back" ? one : many;
/** Lifts with one job can stand in for each other. An incline press is another. */
const jobOf = (id: string) =>
  `${muscleOf(id)}:${pattern(id)}:${movement(id).variant ?? ""}`;
const grows = (plan: Plan, m: Muscle) =>
  ["grow", "emphasize"].includes(priorityOf(plan.profile, m));

/* Edits */

function edit(draft: Draft, step: Edit): Draft {
  switch (step.kind) {
    case "remove":
      return removeLift(draft, step.slotId);
    case "swap":
      return swapLift(draft, step.slotId, step.exerciseId);
    case "sets": {
      const { slotId, sets } = step;
      const day = draft.plan.days.find((d) =>
        d.slots.some((s) => s.id === slotId),
      );
      return day
        ? { ...draft, plan: patchSlot(draft.plan, day.id, slotId, { sets }) }
        : draft;
    }
    case "add": {
      const { dayId, exerciseId, sets, at } = step;
      const plan = addSlot(draft.plan, dayId, exerciseId);
      const slot = plan.days.find((d) => d.id === dayId)?.slots.at(-1);
      return slot
        ? {
            ...draft,
            plan: placeSlot(
              patchSlot(plan, dayId, slot.id, { sets }),
              slot.id,
              at,
            ),
          }
        : draft;
    }
    case "order": {
      const slots = suggestedSlots(draft.plan, step.dayId);
      return slots
        ? { ...draft, plan: withSlots(draft.plan, step.dayId, slots) }
        : draft;
    }
  }
}

/** An early lift tires a later one, and another order is suggested. */
const isTiring = ({ profile }: Plan, day: Day) =>
  !!orderNote(day) && !!suggestedOrder(day, profile);

/** What nobody should get from a change they did not ask about. */
function harms(before: Plan, after: Plan): boolean {
  const { profile } = before;
  const cap = dayMost(profile);
  const over = (plan: Plan) =>
    new Map(plan.days.map((d) => [d.id, dayMinutes(d)]));
  const was = over(before);
  const old = new Map(before.days.map((d) => [d.id, d]));
  /** The end of the usual range, as `observe` reads it. */
  const ceilings = (plan: Plan) =>
    new Set(
      muscleFacts(plan)
        .filter(
          ({ muscle, sets, days }) =>
            sets > (guideFor(profile, muscle, days)?.range?.[1] ?? Infinity),
        )
        .map(({ muscle }) => muscle),
    );
  const high = ceilings(before);
  const totals = { was: directSets(before.days), now: directSets(after.days) };
  return (
    muscleOrder.some((m) => {
      const now = totals.now[m] ?? 0;
      return now < (totals.was[m] ?? 0) && now < targetSets(profile, m);
    }) ||
    [...ceilings(after)].some((m) => !high.has(m)) ||
    dayFacts(after).some(({ day, minutes, over }) => {
      const past = old.get(day.id)!;
      if (past.slots === day.slots) return false;
      const [now, then] = [directSets([day]), directSets([past])];
      return (
        (!day.slots.length && past.slots.length > 0) ||
        (over > 0 && minutes > was.get(day.id)!) ||
        muscleOrder.some(
          (m) => (now[m] ?? 0) > cap && (now[m] ?? 0) > (then[m] ?? 0),
        ) ||
        (isTiring(after, day) && !isTiring(before, past))
      );
    })
  );
}

/* Checks */

interface Week {
  draft: Draft;
  /** Without lifts that still need a match. */
  plan: Plan;
  /** What is short can only be known once every day is filled in. */
  complete: boolean;
  /** Changes on offer that give time back on a day. */
  frees: Finding[];
}
type Check = (week: Week) => Finding[];

const numberOf = ({ plan }: Week, day: Day) =>
  plan.days.findIndex((d) => d.id === day.id) + 1;
/** By number, because two days can have the same name. */
function dayName(week: Week, day: Day): string {
  const n = `day ${numberOf(week, day)}`;
  return day.name.toLowerCase() === n ? n : `${n} (${day.name})`;
}
const heading = (week: Week, day: Day) => capital(dayName(week, day));

/** The edits as a change, or nothing if they would make something else worse. */
function safely(
  { draft, plan }: Week,
  edits: Edit[],
  action: string,
  done: string,
): Finding["change"] {
  const after = edits.reduce(edit, draft);
  return after === draft || harms(plan, counted(after.plan))
    ? undefined
    : { edits, action, done };
}

interface Short extends Pick<MuscleFact, "muscle" | "sets" | "days" | "work"> {
  target: number;
}

/**
 * What compound lifts do for a muscle that they help, in direct sets. Half a set
 * for each fits the studies best. At most half of what a muscle needs, so that
 * presses alone never pass for arm work. Front delts work in every press, so
 * they have no such limit. Only decides what is short. No screen counts it.
 */
function helpFor(
  { muscle, also, sets: direct, days }: MuscleFact,
  target: number,
): number {
  const sets = also
    .filter((x) => isCompound(x.exerciseId))
    .reduce((sum, x) => sum + x.sets, 0);
  if (muscle === "front_delts") return sets < PRESSING_SETS ? sets / 2 : target;
  // Rows and presses do not make up for one small session.
  if (days < 2 && direct <= SMALL) return 0;
  return Math.min(sets, target) / 2;
}

/** Growing muscles below the sets this week is held to, the shortest first. */
function shortMuscles({ plan, complete }: Pick<Week, "plan" | "complete">) {
  if (!complete) return [];
  return muscleFacts(plan)
    .filter(({ muscle }) => grows(plan, muscle))
    .flatMap((fact): Short[] => {
      const { muscle, sets, days, work } = fact;
      const target = askedSets(plan.profile, muscle, days);
      return sets + helpFor(fact, target) < target
        ? [{ muscle, sets, days, work, target }]
        : [];
    })
    .sort((a, b) => a.sets / a.target - b.sets / b.target);
}

/** Nothing at all, or one small session. Nobody should have to find that. */
const isGlaring = ({ sets, days, target }: Short) =>
  days < 2 && sets * 2 <= target;

const hinge: Check = (week) => {
  const { plan } = week;
  const { profile } = plan;
  const short = shortMuscles(week).find((x) => x.muscle === "hamstrings");
  const back = setsOf(plan.days, "back");
  if (!short) return [];
  // Hamstrings with nothing at all do not wait for the last sets of back work.
  const enough = targetSets(profile, "back") * (short.sets ? 1 : NEARLY);
  if (back < enough) return [];
  return plan.days.flatMap((day) =>
    day.slots
      .filter((slot) => slot.exerciseId === "deadlift")
      .flatMap((slot): Finding[] => {
        const to = eligibleExercises(profile, "hamstrings").find(
          (x) =>
            pattern(x.id) === "hinge" &&
            !day.slots.some((s) => s.exerciseId === x.id),
        );
        // One hinge for another, so it can keep the place.
        const change =
          to &&
          safely(
            week,
            [{ kind: "swap", slotId: slot.id, exerciseId: to.id }],
            `Swap for ${to.name}`,
            `${to.name} replaced Deadlift`,
          );
        if (!change) return [];
        return [
          {
            id: `hinge:${slot.id}`,
            kind: "hinge",
            place: heading(week, day),
            muscle: "hamstrings",
            dayIds: [day.id],
            slotIds: [slot.id],
            exerciseIds: [slot.exerciseId, to.id],
            severity: "high",
            text: `Your back has ${plural(back, "direct set")} without the Deadlift, and hamstrings have ${short.sets} of ${short.target}. ${to.name} would put those sets on the hamstrings.`,
            sure: "moderate",
            why: "Hamstrings need work of their own. Which hinge is best for them is coaching judgment, so keep the Deadlift if you train it on purpose.",
            change,
          },
        ];
      }),
  );
};

/**
 * Lifts so close that one day hardly needs both, however few the sets are. Said
 * by name, because no rule on pattern or equipment tells these from pairs that
 * people combine on purpose, such as a barbell row with a cable row, or a squat
 * with a leg press.
 */
const TWINS = [
  ["barbell-bench-press", "dumbbell-bench-press"],
  ["overhead-press", "db-shoulder-press"],
  ["db-lateral-raise", "cable-lateral-raise"],
];
/** The planner itself gives two lateral raises up to this many sets in a day. */
const SHARED = 8;
/** Alike as well, but only worth a word on a full day. */
const SAME = [...TWINS, ["pull-up", "lat-pulldown"]];
/** Such a pair on its own, without a third lift that is like them. */
const twinsIn = (group: Slot[]) =>
  TWINS.map((pair) => group.filter((s) => pair.includes(s.exerciseId))).find(
    (found) => found.length > 1,
  ) ?? [];
const pairIn = (pairs: string[][], group: Slot[]) =>
  pairs.some((pair) =>
    pair.every((id) => group.some((s) => s.exerciseId === id)),
  );

const sameJob: Check = (week) => {
  const { plan } = week;
  const { profile } = plan;
  const beginner = profile.experience === "beginner";
  const enough = beginner
    ? dayMost(profile)
    : Math.max(FULL_DAY, dayMost(profile));
  const outgrown = (s: Slot) => !beginner && HARD_TO_LOAD.has(s.exerciseId);
  return plan.days.flatMap((day) => {
    const groups = new Map<string, Slot[]>();
    for (const slot of day.slots) {
      const job = jobOf(slot.exerciseId);
      groups.set(job, [...(groups.get(job) ?? []), slot]);
    }
    return [...groups.values()].flatMap((alike): Finding[] => {
      if (alike.length < 2) return [];
      let group = alike;
      const muscle = muscleOf(group[0].exerciseId);
      const today = setsOf([day], muscle);
      const counts = setsFor([day], muscle);
      const elsewhere = (s: Slot) =>
        plan.days.some(
          (d) =>
            d !== day && d.slots.some((x) => x.exerciseId === s.exerciseId),
        );
      const full = counts > enough;
      if (!full) {
        // A focus can want a second one, because one lift only holds so many sets.
        const twins =
          priorityOf(profile, muscle) === "emphasize" ? [] : twinsIn(alike);
        const work = twins.reduce((sum, s) => sum + s.sets, 0);
        if (twins.length && (muscle !== "side_delts" || work > SHARED))
          group = twins;
        else if (alike.every(outgrown) || !alike.some(outgrown)) return [];
      }
      // Lower goes first: what cannot be used, or not be loaded, then what
      // another day has as well, then the later one.
      const rank = (s: Slot) =>
        (available(profile, s.exerciseId) ? 4 : 0) +
        (outgrown(s) ? 0 : 2) +
        (elsewhere(s) ? 0 : 1);
      const weak = group.reduce((a, b) => (rank(b) <= rank(a) ? b : a));
      const stays = group.filter((s) => s !== weak);
      const stuck = outgrown(weak) && !stays.every(outgrown);
      if (!full && !stuck && group === alike) return [];

      const name = nameOf(weak.exerciseId);
      const n = numberOf(week, day);
      const total = setsOf(plan.days, muscle);
      const remove = () =>
        safely(
          week,
          [{ kind: "remove", slotId: weak.id }],
          `Remove ${name}`,
          `${name} removed from day ${n}`,
        );
      // Without it the muscle is short, so its sets go to another movement.
      const moves = new Set(day.slots.map((s) => pattern(s.exerciseId)));
      const others = eligibleExercises(profile, muscle).filter(
        (x) =>
          !day.slots.some((s) => s.exerciseId === x.id) &&
          !HARD_TO_LOAD.has(x.id) &&
          !SECOND_CHOICE.has(pattern(x.id)) &&
          movement(x.id).demand < 3 &&
          directMuscles(x.id).includes(muscle),
      );
      // One that can take weight is reason enough when the old one cannot.
      const other =
        others.find((x) => !moves.has(pattern(x.id))) ??
        (stuck ? others[0] : undefined);
      const swap = () =>
        other &&
        safely(
          week,
          replacing(plan, day, weak, other.id),
          `Swap for ${other.name}`,
          `${other.name} replaced ${name}`,
        );
      const extra = counts - enough;
      const trim = () =>
        full && !stuck && weak.sets - extra >= FEWEST
          ? safely(
              week,
              [{ kind: "sets", slotId: weak.id, sets: weak.sets - extra }],
              `Do ${plural(extra, "fewer set")}`,
              `${plural(extra, "fewer set")} of ${name} on day ${n}`,
            )
          : undefined;
      const same = pairIn(SAME, group) || stuck || !full;
      // A focus wants the work, so there a day only comes down to a full one.
      const gentle = !same && priorityOf(profile, muscle) === "emphasize";
      const ways = [
        {
          make: remove,
          says: `Without ${name}, ${lower(muscle)} ${verb(muscle, "goes", "go")} from ${today} to ${plural(today - weak.sets, "direct set")} that day and from ${total} to ${total - weak.sets} in the week.`,
        },
        {
          make: swap,
          says: stuck
            ? `${other?.name} would keep the sets, and you can add weight.`
            : `${other?.name} would work the ${lower(muscle)} another way for the same sets.`,
        },
        {
          make: trim,
          says: `${plural(extra, "fewer set")} of ${name} would bring that to ${today - extra}.`,
        },
      ];
      if (gentle) ways.unshift(ways.pop()!);
      let change: Finding["change"];
      let says = stuck
        ? "A vest or a belt would change that."
        : `Keep ${group.length > 2 ? "them" : "both"} if that is your plan.`;
      for (const way of ways) {
        change = way.make();
        if (!change) continue;
        says = way.says;
        break;
      }
      const names = listed([...stays, weak].map((s) => nameOf(s.exerciseId)));
      return [
        {
          id: `same-job:${day.id}:${group.map((s) => s.exerciseId).sort()}`,
          kind: "same-job",
          place: heading(week, day),
          muscle,
          dayIds: [day.id],
          slotIds: group.map((s) => s.id),
          exerciseIds: group.map((s) => s.exerciseId),
          severity: full ? "medium" : "low",
          text: `${
            same
              ? `${names} do the same job on ${dayName(week, day)}${stuck ? `, and ${name} is hard to make heavier` : ""}.`
              : `${capital(dayName(week, day))} has ${plural(today, "direct set")} for ${lower(muscle)}, and ${names} are a similar movement.`
          } ${says}`,
          sure: full ? "moderate" : "rule of thumb",
          why: full
            ? `Each extra set adds less, and past about ${enough} for one muscle in a workout more growth is hard to measure. That one of these lifts can go is coaching judgment.`
            : stuck
              ? "Hard sets build muscle with any load, but a lift you can’t make heavier turns into very long sets."
              : "Two lifts that move the same way add time to set up and little else. If you like both, that is a good reason to keep them.",
          change,
        },
      ];
    });
  });
};

/** Days between two workouts, by the weekdays or else an example week. */
function apart(plan: Plan, a: number, b: number): number {
  const count = plan.days.length;
  const dates =
    readSchedule(plan.profile, count)?.map((d) => d.weekday) ??
    exampleWeek(count);
  const days = Math.abs(dates[a] - dates[b]);
  return Math.min(days, 7 - days);
}

/**
 * Where a new lift goes. One for the thighs alone joins the other work for the
 * legs, so never after the calves that a day ends its leg work with.
 */
function placeFor(plan: Plan, day: Day, exerciseId: string): number {
  const at = turnOf(plan, day, exerciseId);
  if (isCompound(exerciseId) || !THIGHS.includes(muscleOf(exerciseId)))
    return at;
  const before = day.slots.reduce(
    (n, { exerciseId: id }, i) =>
      isCompound(id) || THIGHS.includes(muscleOf(id)) ? i + 1 : n,
    0,
  );
  const calves = day.slots.findIndex(
    (s, i) => i >= before && muscleOf(s.exerciseId) === "calves",
  );
  return calves < 0 ? at : Math.min(at, calves);
}

/**
 * Its suggested place on a day that follows the suggested order. Any other order
 * is someone's own, so there it goes last, a compound lift after the other
 * compounds, or before the first lift that it would otherwise come too late for.
 */
function turnOf(plan: Plan, day: Day, exerciseId: string): number {
  const id = "new";
  if (day.slots.length > 1 && !suggestedOrder(day, plan.profile)) {
    const slots = [...day.slots, { id, exerciseId, sets: FEWEST }];
    const next = suggestedOrder({ ...day, slots }, plan.profile);
    const rest = next?.slots.filter((s) => s.id !== id);
    if (rest?.every((s, i) => s.id === day.slots[i].id))
      return next!.slots.findIndex((s) => s.id === id);
  }
  const { length } = day.slots;
  const first = day.slots.findIndex((s) =>
    mustPrecede(exerciseId, s.exerciseId),
  );
  // A compound lift never waits for the isolation work.
  const last = isCompound(exerciseId)
    ? Math.max(
        0,
        ...day.slots.map((s, i) => (isCompound(s.exerciseId) ? i + 1 : 0)),
      )
    : length;
  return first < 0 ? last : Math.min(first, last);
}

/** Nothing in the rules on order tells two such lifts apart. */
const sameTurn = (a: string, b: string) =>
  muscleOf(a) === muscleOf(b) &&
  pattern(a) === pattern(b) &&
  isCompound(a) === isCompound(b);

/** Another lift for the same sets, in the old place only if it belongs there. */
function replacing(
  plan: Plan,
  day: Day,
  old: Slot,
  exerciseId: string,
): Edit[] {
  const { id: slotId, sets } = old;
  if (sameTurn(old.exerciseId, exerciseId))
    return [{ kind: "swap", slotId, exerciseId }];
  const rest = { ...day, slots: day.slots.filter((s) => s !== old) };
  const at = placeFor(plan, rest, exerciseId);
  return [
    { kind: "remove", slotId },
    { kind: "add", dayId: day.id, exerciseId, sets, at },
  ];
}

/**
 * What a muscle shares its work or its recovery with. Nothing is added for it
 * on the day before or after one that trains any of these.
 */
const PRESSING: Muscle[] = ["chest", "front_delts", "triceps"];
const THIGHS: Muscle[] = ["quads", "hamstrings", "glutes"];
const CHAIN: Partial<Record<Muscle, Muscle[]>> = {
  chest: PRESSING,
  front_delts: PRESSING,
  triceps: PRESSING,
  back: ["back", "rear_delts", "traps", "biceps"],
  rear_delts: ["back", "rear_delts"],
  traps: ["back", "rear_delts", "traps"],
  biceps: ["back", "biceps"],
  forearms: ["back", "forearms"],
  quads: THIGHS,
  hamstrings: THIGHS,
  glutes: THIGHS,
};
/** Has no direct set to show for it, but tires the whole back of the body. */
const pullsHeavy = (day: Day) =>
  day.slots.some((s) => s.exerciseId === "deadlift");

/** Whether the day before or after this one trains what the muscle needs. */
function crowdsIn(plan: Plan, at: number, muscle: Muscle): boolean {
  const chain = CHAIN[muscle] ?? [muscle];
  const hinged = chain === THIGHS || chain.includes("back");
  return plan.days.some(
    (day, i) =>
      i !== at &&
      apart(plan, at, i) < 2 &&
      ((hinged && pullsHeavy(day)) || chain.some((m) => setsOf([day], m) > 0)),
  );
}

/**
 * How well a day suits work for a muscle, 0 best. Pulling goes with pulling. A
 * thigh lift goes with legs, or else on a pull day without a deadlift. Side
 * delts, calves and abs are light enough for any day.
 */
function strangeOn(day: Day, muscle: Muscle): number {
  const count = (group: Muscle[]) =>
    day.slots.filter((s) => group.includes(muscleOf(s.exerciseId))).length;
  const pulls = count(PULL) >= count(PUSH);
  if (THIGHS.includes(muscle))
    return count(LEGS) * 2 >= day.slots.length
      ? 0
      : pulls && !pullsHeavy(day)
        ? 1
        : 2;
  if (PULL.includes(muscle)) return pulls ? 0 : 1;
  if (PRESSING.includes(muscle)) return count(PUSH) >= count(PULL) ? 0 : 1;
  return 0;
}

/** Arms and shoulders do not suit a leg day. A deadlift counts as legs here. */
function isLegDay(day: Day): boolean {
  const legs = day.slots.filter(
    (s) => s.exerciseId === "deadlift" || LEGS.includes(muscleOf(s.exerciseId)),
  );
  return legs.length * 2 > day.slots.length;
}

const hasLift = (plan: Plan, is: (id: string) => boolean) =>
  plan.days.some((d) => d.slots.some((s) => is(s.exerciseId)));

/**
 * The lifts to add for a muscle, best first: its main movement, even when
 * another day has that too. A lesser movement is never offered for the sake of
 * variety.
 */
function liftsFor(plan: Plan, muscle: Muscle): Exercise[] {
  const all = eligibleExercises(plan.profile, muscle).filter(
    ({ id }) => !HARD_TO_LOAD.has(id) && directMuscles(id).includes(muscle),
  );
  const light = all.filter(({ id }) => movement(id).demand < 2);
  if (!BIG.includes(muscle)) {
    const [first] = light;
    return light.filter((x) => pattern(x.id) === pattern(first.id));
  }
  const curls = (id: string) => pattern(id) === "knee_flexion";
  const hinges = (id: string) => pattern(id) === "hinge";
  // Leg curls alone leave out the other half of what hamstrings do.
  if (muscle === "hamstrings" && hasLift(plan, curls) && !hasLift(plan, hinges))
    light.unshift(...all.filter((x) => hinges(x.id)).slice(0, 1));
  else light.sort((a, b) => +isCompound(b.id) - +isCompound(a.id));
  // Where the first does not fit, only a movement that the week does not have.
  return light.filter(
    (x, i) => !i || !hasLift(plan, (id) => jobOf(id) === jobOf(x.id)),
  );
}

/** Room for more of a muscle, best day first. `spare` minutes stay free. */
function roomFor(week: Week, short: Short, spare: number) {
  const { plan } = week;
  const { muscle, sets: now, target } = short;
  const lifts = liftsFor(plan, muscle);
  const [first] = lifts;
  const facts = dayFacts(plan);
  const trains = plan.days.flatMap((d, i) => (setsOf([d], muscle) ? [i] : []));
  // Three sets of leg extensions want a leg press beside them first.
  const alone =
    BIG.includes(muscle) &&
    isGlaring(short) &&
    !short.work.some((x) => isCompound(x.exerciseId));
  return facts
    .flatMap(({ day, limit }, i) => {
      const here = trains.includes(i);
      if (here && !(alone && first && isCompound(first.id))) return [];
      if (!here && crowdsIn(plan, i, muscle)) return [];
      if (!LEGS.includes(muscle) && muscle !== "abs" && isLegDay(day))
        return [];
      const gap = Math.min(7, ...trains.map((j) => apart(plan, i, j)));
      for (const lift of here ? [first] : lifts) {
        if (day.slots.some((s) => s.exerciseId === lift.id)) continue;
        // Two sets of a heavy lift are hardly worth the warm-up.
        const least = movement(lift.id).demand > 1 ? FEWEST + 1 : FEWEST;
        const need = Math.min(MOST, Math.max(least, Math.ceil(target - now)));
        for (let sets = need; sets >= least; sets--) {
          const slots = [...day.slots, { id: "", exerciseId: lift.id, sets }];
          const minutes = dayMinutes({ ...day, slots });
          if (minutes <= limit - spare)
            return [
              {
                day,
                lift,
                at: placeFor(plan, day, lift.id),
                sets,
                minutes,
                gap,
                strange: here ? -1 : strangeOn(day, muscle),
              },
            ];
        }
      }
      return [];
    })
    .sort(
      (a, b) =>
        a.strange - b.strange ||
        b.gap - a.gap ||
        b.sets - a.sets ||
        a.minutes - b.minutes,
    );
}

/**
 * A lift that can make way: a repeat that could go anyway, then work for a
 * muscle that is off, then work that a muscle has far more of than it needs.
 * The new lift goes where it would go on a day without the old one, with the
 * sets that fit there.
 */
function swapsFor(week: Week, short: Short, spare: number) {
  const { plan } = week;
  const { profile } = plan;
  const { muscle, sets: now, target } = short;
  const [lift] = liftsFor(plan, muscle);
  if (!lift) return [];
  const freeing = week.frees.flatMap((x) => x.change!.edits);
  const pending = new Set(
    freeing.flatMap((x) => ("slotId" in x ? x.slotId : [])),
  );
  const repeats = new Set(
    week.frees
      .filter((x) => x.kind === "same-job")
      .map((x) => x.change!.edits)
      // One that another lift replaces still has its sets to do.
      .filter((edits) => edits.every((e) => e.kind !== "add"))
      .flat()
      .flatMap((x) => (x.kind === "remove" ? x.slotId : [])),
  );
  const isOff = (m: Muscle) => priorityOf(profile, m) === "off";
  const least = movement(lift.id).demand > 1 ? FEWEST + 1 : FEWEST;
  /** 0 goes first. None when the lift should stay. */
  const costOf = (slot: Slot): number | null => {
    const { id, exerciseId } = slot;
    const direct = directMuscles(exerciseId);
    if (repeats.has(id)) return 0;
    if (direct.length && direct.every(isOff)) return 1;
    // The main lifts of the others only move for a big muscle with nothing.
    if (!BIG.includes(muscle) && isCompound(exerciseId)) return null;
    if (isCompound(exerciseId) && now) return null;
    const plenty = direct.every(
      (m) =>
        priorityOf(profile, m) === "grow" &&
        setsOf(plan.days, m) - slot.sets >= PLENTY * targetSets(profile, m),
    );
    return direct.length && plenty ? (isCompound(exerciseId) ? 3 : 2) : null;
  };
  return dayFacts(plan)
    .flatMap(({ day, minutes, limit }, i) => {
      if (setsOf([day], muscle) || crowdsIn(plan, i, muscle)) return [];
      if (!LEGS.includes(muscle) && muscle !== "abs" && isLegDay(day))
        return [];
      // A day that is too long loses its repeats first, without a new lift.
      if (minutes > limit && day.slots.some((s) => pending.has(s.id)))
        return [];
      const most = minutes > limit ? minutes : limit - spare;
      return day.slots.flatMap((slot) => {
        const cost = costOf(slot);
        if (cost === null) return [];
        const rest = {
          ...day,
          slots: day.slots.filter((s) => s.id !== slot.id),
        };
        if (rest.slots.some((s) => s.exerciseId === lift.id)) return [];
        const need = Math.min(MOST, Math.max(least, Math.ceil(target - now)));
        for (let sets = need; sets >= least; sets--) {
          const slots = [...rest.slots, { id: "", exerciseId: lift.id, sets }];
          if (dayMinutes({ ...day, slots }) <= most)
            return [
              {
                day,
                slot,
                lift,
                sets,
                cost,
                at: placeFor(plan, rest, lift.id),
              },
            ];
        }
        return [];
      });
    })
    .sort((a, b) => a.cost - b.cost || b.sets - a.sets);
}

type Room = ReturnType<typeof roomFor>[number];
type Way = ReturnType<typeof swapsFor>[number];

/**
 * Only when there is a lift and a day for it, or a lift that can make way.
 * Without either, only a muscle with nothing at all is said, as advice.
 */
const secondDay: Check = (week) => {
  const { plan } = week;
  const { profile, days: all } = plan;
  if (all.length < 2) return [];
  // The app adds nothing for someone in a deficit until they allow it.
  if (profile.cutting && !profile.allowCutAdditions) return [];
  return shortMuscles(week)
    .filter(({ days }) => days < 2)
    .sort(
      (a, b) =>
        Number(!BIG.includes(a.muscle)) - Number(!BIG.includes(b.muscle)),
    )
    .flatMap((short): Finding[] => {
      const { muscle, sets: now, days, work, target } = short;
      const level =
        priorityOf(profile, muscle) === "emphasize" ? "Focus" : "Grow";
      const about = {
        id: `second-day:${muscle}`,
        kind: "second-day" as const,
        place: muscleNames[muscle],
        muscle,
        slotIds: work.map((x) => x.slotId),
        severity: now * 2 < target ? ("high" as const) : ("medium" as const),
        sure: "strong" as const,
        why: "More weekly sets build more muscle on average, and each one adds less than the last. The exact number to start from is coaching judgment.",
      };
      const facts = `${muscleNames[muscle]} ${verb(muscle, "has", "have")} ${now ? `${plural(now, "direct set")} on ${days} day` : "no direct sets"}, set to ${level}. The usual start is ${target}.`;
      const add = ({ day, lift, at, sets, minutes }: Room) => {
        const change = safely(
          week,
          [{ kind: "add", dayId: day.id, exerciseId: lift.id, sets, at }],
          `Add ${plural(sets, "set")}`,
          `${lift.name} added to day ${numberOf(week, day)}`,
        );
        return (
          change && {
            ...about,
            dayIds: [day.id],
            exerciseIds: [lift.id],
            text: `${facts} ${heading(week, day)} has room for ${plural(sets, "set")} of ${lift.name} and would take ~${minutes} min.`,
            change,
          }
        );
      };
      const swap = ({ day, slot, lift, at, sets, cost }: Way) => {
        const name = nameOf(slot.exerciseId);
        const change = safely(
          week,
          [
            { kind: "remove", slotId: slot.id },
            { kind: "add", dayId: day.id, exerciseId: lift.id, sets, at },
          ],
          `Swap for ${lift.name}`,
          `${lift.name} replaced ${name}`,
        );
        return (
          change && {
            ...about,
            dayIds: [day.id],
            slotIds: [slot.id],
            exerciseIds: [slot.exerciseId, lift.id],
            text: `${facts} ${cost ? "No day has room for more, but" : "The best place is taken by a repeat:"} ${name} on ${dayName(week, day)} could make way for ${plural(sets, "set")} of ${lift.name}.`,
            change,
          }
        );
      };
      const firstOf = <T>(
        list: T[],
        make: (x: T) => Finding | undefined,
      ): Finding | undefined => {
        for (const x of list) {
          const found = make(x);
          if (found) return found;
        }
        return undefined;
      };
      const glaring = isGlaring(short);
      const rooms = roomFor(week, short, SPARE);
      // Where a repeat stands in the way of a better place, it goes first. So
      // the week ends the same whichever of the two someone taps.
      const better = glaring
        ? swapsFor(week, short, SPARE).filter(
            (x) => !x.cost && x.sets > (rooms[0]?.sets ?? 0),
          )
        : [];
      const found =
        firstOf(better, swap) ??
        firstOf(rooms, add) ??
        // Such a gap is worth the last minutes of a day, but a big muscle that
        // has some work already needs more than those.
        (glaring && !(now && BIG.includes(muscle))
          ? firstOf(roomFor(week, short, 0), add)
          : undefined) ??
        (glaring || BIG.includes(muscle)
          ? firstOf(swapsFor(week, short, 0), swap)
          : undefined);
      if (found) return [found];
      if (now || !liftsFor(plan, muscle).length) return [];
      return [
        {
          ...about,
          dayIds: [],
          exerciseIds: [],
          text: `${facts} No day has the time and the rest around it for more, so something else would have to make way.`,
        },
      ];
    });
};

const offMuscle: Check = (week) => {
  const { plan } = week;
  const { profile } = plan;
  const short = shortMuscles(week).length > 0;
  /** Removing something needs a reason: the day is long, or a muscle is short. */
  const wanted = ({ minutes, limit }: DayFact) =>
    minutes > limit || (short && minutes + ONE_LIFT > limit);
  const isOff = (m: Muscle) => priorityOf(profile, m) === "off";
  const found = new Map<Muscle, { day: Day; slot: Slot }[]>();
  for (const day of plan.days)
    for (const slot of day.slots) {
      const direct = directMuscles(slot.exerciseId);
      if (direct.length && direct.every(isOff))
        found.set(direct[0], [...(found.get(direct[0]) ?? []), { day, slot }]);
    }
  return Array.from(found, ([muscle, all]): Finding => {
    // Off can be only the default, so a change needs the time to be wanted, and
    // a lift that does nothing for a muscle that grows.
    const pick = dayFacts(plan)
      .filter(wanted)
      .flatMap(({ day }) => all.filter((x) => x.day === day))
      .find(
        ({ slot }) =>
          !helpedMuscles(slot.exerciseId).some((m) => grows(plan, m)),
      );
    const { day, slot } = pick ?? all[0];
    const name = nameOf(slot.exerciseId);
    const n = numberOf(week, day);
    const change =
      pick &&
      safely(
        week,
        [{ kind: "remove", slotId: slot.id }],
        `Remove ${name}`,
        `${name} removed from day ${n}`,
      );
    const saves =
      dayMinutes(day) -
      dayMinutes({ ...day, slots: day.slots.filter((s) => s !== slot) });
    const names = [...new Set(all.map((x) => nameOf(x.slot.exerciseId)))];
    return {
      id: `off-muscle:${muscle}`,
      kind: "off-muscle",
      place: muscleNames[muscle],
      muscle,
      dayIds: [...new Set(all.map((x) => x.day.id))],
      slotIds: all.map((x) => x.slot.id),
      exerciseIds: [...new Set(all.map((x) => x.slot.exerciseId))],
      severity: "low",
      text: change
        ? `${name} trains ${lower(muscle)}, which you set to Off. Removing it frees ~${saves} min on ${dayName(week, day)}.`
        : `${listed(names)} ${names.length > 1 ? "train" : "trains"} ${lower(muscle)}, which you set to Off.`,
      sure: "your setting",
      why: "This goes by your own settings. If you want this work, set the muscle to Hold or Grow.",
      change,
    };
  });
};

const longDay: Check = (week) =>
  dayFacts(week.plan)
    .filter(({ over }) => over > 0)
    .flatMap(({ day, minutes, limit, over }): Finding[] => {
      const { profile } = week.plan;
      const label = dayName(week, day);
      // A repeat or unwanted lift goes before sets of anything else. Then this
      // day is looked at again, so the order of taps does not matter.
      // One that gives back little of the time is no first step.
      const freed = week.frees.flatMap((x) => {
        const { edits } = x.change!;
        if (
          !edits.some(
            (e) => "slotId" in e && day.slots.some((s) => s.id === e.slotId),
          )
        )
          return [];
        const { plan } = edits.reduce(edit, week.draft);
        const left = dayMinutes(
          counted(plan).days.find((d) => d.id === day.id)!,
        );
        return minutes - left >= over * WORTH ? [{ x, left }] : [];
      });
      const after = Math.min(minutes, ...freed.map(({ left }) => left));
      if (after <= limit) return [];
      /** One set at a time, never from a muscle that has none to spare. */
      let plan = week.plan;
      const today = () => plan.days.find((d) => d.id === day.id)!;
      const spares = (slot: Slot) =>
        slot.sets > FEWEST &&
        directMuscles(slot.exerciseId).every(
          (m) => setsOf(plan.days, m) > targetSets(profile, m),
        );
      let cuts = 0;
      while (cuts <= MOST_CUTS && dayMinutes(today()) > limit) {
        const cut = cheapestCut(today(), (s) => !spares(s));
        if (!cut || !spares(cut.slot)) break;
        const sets = cut.slot.sets - 1;
        plan = patchSlot(plan, day.id, cut.slot.id, { sets });
        cuts++;
      }
      const solved = cuts <= MOST_CUTS && dayMinutes(today()) <= limit;
      const edits = today().slots.flatMap((s, i): Edit[] =>
        s.sets === day.slots[i].sets
          ? []
          : [{ kind: "sets", slotId: s.id, sets: s.sets }],
      );
      const from = listed(
        today()
          .slots.filter((s, i) => s.sets !== day.slots[i].sets)
          .map((s) => nameOf(s.exerciseId)),
      );
      const change =
        solved && !freed.length
          ? safely(
              week,
              edits,
              `Do ${plural(cuts, "fewer set")}`,
              `${plural(cuts, "fewer set")} on day ${numberOf(week, day)}`,
            )
          : undefined;
      const other = freed.length
        ? `${freed[0].x.change!.action} first, then look at this day again.`
        : "Move a lift to another day, or allow more time.";
      return [
        {
          id: `time:${day.id}`,
          kind: "time",
          place: heading(week, day),
          dayIds: [day.id],
          slotIds: change
            ? edits.flatMap((e) => ("slotId" in e ? e.slotId : []))
            : [],
          exerciseIds: [],
          severity: "medium",
          text: `${capital(label)} takes ~${minutes} min, ${over} over your limit. ${change ? `${plural(cuts, "fewer set")} of ${from} would bring it to ~${dayMinutes(today())}.` : other}`,
          sure: "your setting",
          why: "The limit is yours. The minutes are an estimate, not a measurement.",
          change,
        },
      ];
    });

const tiring: Check = (week) =>
  week.plan.days.flatMap((day): Finding[] => {
    if (!isTiring(week.plan, day)) return [];
    return [
      {
        id: `order:${day.id}`,
        kind: "order",
        place: heading(week, day),
        dayIds: [day.id],
        slotIds: [],
        exerciseIds: [],
        severity: "low",
        text: `On ${dayName(week, day)}, ${orderNote(day)}`,
        sure: "strong",
        why: "You do more on the lifts you start with. For growth the order matters little.",
        change: safely(
          week,
          [{ kind: "order", dayId: day.id }],
          "Use the suggested order",
          `Day ${numberOf(week, day)} reordered`,
        ),
      },
    ];
  });

/** The top of the usual range for a week, and what fits in one workout. */
const tooMuch: Check = (week) => {
  const { plan } = week;
  const { profile } = plan;
  const beginner = profile.experience === "beginner";
  const cap = dayMost(profile);
  const crowded = plan.days.flatMap((day) =>
    muscleFacts({ ...plan, days: [day] })
      .filter(({ muscle }) => setsFor([day], muscle) > cap)
      .map(({ muscle, sets }): Finding => ({
        id: `crowded:${day.id}:${muscle}`,
        kind: "crowded",
        place: heading(week, day),
        muscle,
        dayIds: [day.id],
        slotIds: [],
        exerciseIds: [],
        severity: "low",
        text: `${capital(dayName(week, day))} has ${sets} direct sets for ${lower(muscle)}. Formline plans up to ${cap}.`,
        sure: "moderate",
        why: "Each extra set in a workout adds less. Nobody has found one number where it stops.",
      })),
  );
  const high = muscleFacts(plan).flatMap(
    ({ muscle, sets, days }): Finding[] => {
      const top = guideFor(profile, muscle, days)?.range?.[1] ?? Infinity;
      if (setsFor(plan.days, muscle) <= top) return [];
      return [
        {
          id: `ceiling:${muscle}`,
          kind: "ceiling",
          place: muscleNames[muscle],
          muscle,
          dayIds: [],
          slotIds: [],
          exerciseIds: [],
          severity: "medium",
          text: `${muscleNames[muscle]}: ${sets} direct sets. The planning range ends at ${top}.`,
          sure: "rule of thumb",
          why: beginner
            ? "In the first months fewer sets build as much, and they leave more time for the muscles that get little now."
            : "Many experienced lifters do more and do well. If your lifts still go up, trust that.",
        },
      ];
    },
  );
  return [...crowded, ...high];
};

const stray: Check = (week) => {
  const { plan } = week;
  const { days } = plan;
  return days.flatMap((day, i) =>
    BIG.flatMap((muscle): Finding[] => {
      const work = day.slots.filter((s) => isFor(s, muscle));
      const trained = days.filter((d) => setsOf([d], muscle)).length;
      if (work.length !== 1 || trained < 3) return [];
      const big = days.find(
        (d, j) =>
          j !== i && apart(plan, i, j) === 1 && setsOf([d], muscle) >= BIG_DAY,
      );
      if (!big) return [];
      const [slot] = work;
      return [
        {
          id: `stray:${slot.id}`,
          kind: "stray",
          place: heading(week, day),
          muscle,
          dayIds: [day.id, big.id],
          slotIds: [slot.id],
          exerciseIds: [slot.exerciseId],
          severity: "low",
          text: `${nameOf(slot.exerciseId)} is the only ${lower(muscle)} lift on ${dayName(week, day)}, right next to ${dayName(week, big)}. It may fit better there.`,
          sure: "rule of thumb",
          why: "This is about a tidier week and shorter days, not about growth.",
        },
      ];
    }),
  );
};

const hardToLoad: Check = ({ plan }) => {
  const { profile } = plan;
  if (profile.experience === "beginner") return [];
  const uses = plan.days.flatMap((day) =>
    day.slots
      .filter((s) => HARD_TO_LOAD.has(s.exerciseId))
      .map((slot) => ({ day, slot })),
  );
  return [...new Set(uses.map((x) => x.slot.exerciseId))].flatMap(
    (id): Finding[] => {
      // Nobody has to hear it without a lift that can take its place.
      const muscle = muscleOf(id);
      if (
        !eligibleExercises(profile).some(
          (x) => !HARD_TO_LOAD.has(x.id) && isFor({ exerciseId: x.id }, muscle),
        )
      )
        return [];
      const all = uses.filter((x) => x.slot.exerciseId === id);
      return [
        {
          id: `hard-to-load:${id}`,
          kind: "hard-to-load",
          place: nameOf(id),
          muscle,
          dayIds: all.map((x) => x.day.id),
          slotIds: all.map((x) => x.slot.id),
          exerciseIds: [id],
          severity: "low",
          text: `${nameOf(id)} is hard to make heavier. If you get past ${exercise(id).repHigh} reps, use a lift you can load.`,
          sure: "moderate",
          why: "It builds muscle for as long as the sets are hard. With a vest or a belt this does not apply.",
        },
      ];
    },
  );
};

/** Only when all of them are. The planner itself mixes both kinds. */
const bentKnee: Check = ({ plan }) => {
  const all = plan.days.flatMap((day) =>
    day.slots
      .filter((s) => muscleOf(s.exerciseId) === "calves")
      .map((slot) => ({ day, slot })),
  );
  const bent = all.filter(
    ({ slot }) => movement(slot.exerciseId).variant === "bent_knee",
  );
  if (!grows(plan, "calves") || !bent.length || bent.length < all.length)
    return [];
  return [
    {
      id: "bent-knee",
      kind: "bent-knee",
      place: muscleNames.calves,
      muscle: "calves",
      dayIds: [...new Set(bent.map((x) => x.day.id))],
      slotIds: bent.map((x) => x.slot.id),
      exerciseIds: [...new Set(bent.map((x) => x.slot.exerciseId))],
      severity: "low",
      text: "All your calf sets are done with bent knees, which mostly miss the larger calf muscle.",
      sure: "moderate",
      why: "One small study found much more growth there with straight knees.",
    },
  ];
};

/**
 * Only the clear case: mostly arms on one date, and a day of presses and pulls
 * on the next. `observe` says which muscles share two days in a row.
 */
const backToBack: Check = ({ plan, ...week }) => {
  const { days, profile } = plan;
  const sets = (slots: Slot[]) => slots.reduce((sum, s) => sum + s.sets, 0);
  const isArms = (s: Slot) =>
    !isCompound(s.exerciseId) &&
    directMuscles(s.exerciseId).some((m) => m === "biceps" || m === "triceps");
  return neighbours(
    readSchedule(profile, days.length),
    days.map((_, i) => i),
  ).flatMap(([a, b]): Finding[] => {
    const [day, next] = [days[a], days[b]];
    const arms = sets(day.slots.filter(isArms));
    const leads = (group: Muscle[]) =>
      next.slots.some(
        (s) =>
          isCompound(s.exerciseId) && group.includes(muscleOf(s.exerciseId)),
      );
    if (arms < ARM_DAY || arms * 2 <= sets(day.slots)) return [];
    if (!leads(["chest"]) || !leads(["back"])) return [];
    const [first, second] = [day, next].map((d) =>
      dayName({ plan, ...week }, d),
    );
    return [
      {
        id: `back-to-back:${day.id}:${next.id}`,
        kind: "back-to-back",
        place: heading({ plan, ...week }, day),
        dayIds: [day.id, next.id],
        slotIds: [],
        exerciseIds: [],
        severity: "low",
        text: `${capital(first)} has ${arms} arm sets, and ${second} presses and pulls the day after. Tired arms may hold those lifts back. If you can, put a leg day or a rest day between them.`,
        sure: "rule of thumb",
        why: "This is about how fresh you are for the big lifts. If they still go up, leave it.",
      },
    ];
  });
};

/** What gives time back on a day. The others have to know it is on offer. */
const FREES: Check[] = [sameJob, offMuscle];
const CHECKS: Check[] = [
  hinge,
  secondDay,
  longDay,
  tiring,
  tooMuch,
  stray,
  hardToLoad,
  bentKnee,
  backToBack,
];

/** Says a thing once: what a finding with more to offer covers is left out. */
function once(all: Finding[]): Finding[] {
  const repeats = all.filter((x) => x.kind === "same-job");
  const swapped = all
    .filter((x) => x.kind === "second-day")
    .flatMap((x) => x.change?.edits ?? [])
    .flatMap((x) => (x.kind === "remove" ? x.slotId : []));
  return all.filter((x) => {
    if (x.kind === "crowded")
      return !repeats.some(
        (r) => r.muscle === x.muscle && r.dayIds[0] === x.dayIds[0],
      );
    if (x.kind === "off-muscle" && !x.change)
      return !x.slotIds.every((id) => swapped.includes(id));
    if (x.kind === "second-day" && !x.change)
      return !all.some((y) => y.kind === "hinge" && y.muscle === x.muscle);
    if (x.kind === "hard-to-load")
      return !x.slotIds.every((id) =>
        repeats.some(
          (r) =>
            r.slotIds.includes(id) &&
            r.exerciseIds.some((lift) => !HARD_TO_LOAD.has(lift)),
        ),
      );
    return true;
  });
}

function headlineFor(week: Week, findings: Finding[]): string | null {
  const full = muscleOrder.filter((m) =>
    findings.some(
      (x) =>
        x.muscle === m &&
        (x.kind === "ceiling" ||
          x.kind === "crowded" ||
          (x.kind === "same-job" && x.severity === "medium")),
    ),
  );
  const short = shortMuscles(week)
    .map((x) => x.muscle)
    .filter(
      (m) =>
        !full.includes(m) &&
        findings.some(
          (x) =>
            x.muscle === m && (x.kind === "second-day" || x.kind === "hinge"),
        ),
    );
  const say = (list: Muscle[], one: string, many: string) =>
    `${capital(listed(list.map(lower)))} ${list.length > 1 ? many : verb(list[0], one, many)}`;
  if (full.length && short.length)
    return `${say(full, "gets", "get")} plenty of work, while ${say(short, "is", "are").replace(/^./, (c) => c.toLowerCase())} short.`;
  if (short.length) return `${say(short, "is", "are")} short on sets.`;
  if (full.length) return `${say(full, "gets", "get")} plenty of work.`;
  return null;
}

/* What the screen calls */

/**
 * What a coach might suggest for this week, with the settings in its profile.
 * The same draft always gives the same list in the same order. Ask again after
 * every change. Lifts without a match are left out, and what is short goes
 * unsaid until every day is filled in.
 */
export function review(draft: Draft): Review {
  const away = new Set(draft.kept);
  const week: Week = {
    draft,
    plan: counted(draft.plan),
    complete: isComplete(draft.plan),
    frees: [],
  };
  const frees = FREES.flatMap((check) => check(week));
  // What someone keeps will not free any time.
  week.frees = frees.filter((x) => x.change && !away.has(x.id));
  const all = once([...frees, ...CHECKS.flatMap((check) => check(week))])
    .map((x, i) => ({ x, i }))
    .sort(
      (a, b) =>
        Number(!a.x.change) - Number(!b.x.change) ||
        RANK[a.x.kind] - RANK[b.x.kind] ||
        a.i - b.i,
    )
    .map(({ x }) => x);
  const findings = all.filter((x) => !away.has(x.id));
  return {
    headline: headlineFor(week, findings),
    findings,
    kept: all.filter((x) => away.has(x.id)),
  };
}

/**
 * The draft with the change of one finding. The same draft when it is advice,
 * or when the week is no longer the one that the finding was about. To undo,
 * use `changeOf` and `undoChange`, or put the old draft back.
 */
export function applyFinding(draft: Draft, finding: Finding): Draft {
  const { findings, kept } = review(draft);
  const now = [...findings, ...kept].find((x) => x.id === finding.id);
  if (!now?.change || !same(now.change, finding.change)) return draft;
  const next = now.change.edits.reduce(edit, draft);
  // One lift out and another in can empty a finished day for a moment. It was
  // finished all the same, so only a day that ends up empty loses its mark.
  return draft.done ? withoutEmptyMarks({ ...next, done: draft.done }) : next;
}

/** "Keep it as it is". Silences this finding and no other. */
export const keepFinding = (draft: Draft, id: string): Draft =>
  draft.kept?.includes(id)
    ? draft
    : { ...draft, kept: [...(draft.kept ?? []), id] };

/** Lets it be said again. */
export const unkeepFinding = (draft: Draft, id: string): Draft =>
  draft.kept?.includes(id)
    ? { ...draft, kept: draft.kept.filter((x) => x !== id) }
    : draft;
