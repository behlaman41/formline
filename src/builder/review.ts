import {
  exercise,
  type Day,
  type Muscle,
  type Plan,
  type Slot,
} from "../model";
import {
  available,
  directMuscles,
  helpedMuscles,
  movement,
  mustPrecede,
  pattern,
} from "../movements";
import { readSchedule } from "../planning/calendar";
import {
  LEGS,
  TRANSITION,
  UNLOADED,
  askedSets,
  dayMinutes,
  directSets,
  eligibleExercises,
  priorityOf,
  targetSets,
} from "../planning/dose";
import { dayCap } from "../planning/levels";
import {
  addSlot,
  exampleWeek,
  muscleNames,
  patchSlot,
  same,
} from "../setup/edit";
import { orderNote, suggestedOrder } from "../setup/order";
import { counted, removeLift, swapLift, type Draft } from "./model";
import { cheapestCut, observe } from "./observations";
import { placeSlot, suggestedSlots, withSlots } from "./slot-edits";
import {
  capital,
  dayFacts,
  guideFor,
  isComplete,
  listed,
  lower,
  muscleFacts,
  muscleOrder,
  plural,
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
  /** A growing muscle that is short and trained on one day at most. */
  | "second-day"
  | "off-muscle"
  | "time"
  | "order"
  | "crowded"
  | "ceiling"
  | "stray"
  | "hard-to-load"
  | "bent-knee";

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
 *  2. what gives time back: first work they said they do not want, then work
 *     that repeats,
 *  3. what spends time on a growing muscle, the shortest first,
 *  4. what only tidies up. A long day waits, because 2 often solves it.
 */
const RANK: Record<FindingKind, number> = {
  hinge: 0,
  "off-muscle": 1,
  "same-job": 2,
  "second-day": 3,
  time: 4,
  order: 5,
  crowded: 6,
  ceiling: 7,
  stray: 8,
  "hard-to-load": 9,
  "bent-knee": 10,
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
  const cap = dayCap(profile);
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

/** Growing muscles below the sets this week is held to, the shortest first. */
function shortMuscles({ plan, complete }: Week) {
  if (!complete) return [];
  return muscleFacts(plan)
    .filter(({ muscle }) => grows(plan, muscle))
    .map(({ muscle, sets, days, work }) => ({
      muscle,
      sets,
      days,
      work,
      target: askedSets(plan.profile, muscle, days),
    }))
    .filter(({ sets, target }) => sets < target)
    .sort((a, b) => a.sets / a.target - b.sets / b.target);
}

const hinge: Check = (week) => {
  const { plan } = week;
  const { profile } = plan;
  const short = shortMuscles(week).find((x) => x.muscle === "hamstrings");
  const back = setsOf(plan.days, "back");
  if (!short || back < targetSets(profile, "back")) return [];
  return plan.days.flatMap((day) =>
    day.slots
      .filter((slot) => slot.exerciseId === "deadlift")
      .flatMap((slot): Finding[] => {
        const to = eligibleExercises(profile, "hamstrings").find(
          (x) =>
            pattern(x.id) === "hinge" &&
            !day.slots.some((s) => s.exerciseId === x.id),
        );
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

const sameJob: Check = (week) => {
  const { plan } = week;
  const { profile } = plan;
  const enough = Math.max(FULL_DAY, dayCap(profile));
  const outgrown = (s: Slot) =>
    profile.experience !== "beginner" && HARD_TO_LOAD.has(s.exerciseId);
  return plan.days.flatMap((day) => {
    const groups = new Map<string, Slot[]>();
    for (const slot of day.slots) {
      const job = jobOf(slot.exerciseId);
      groups.set(job, [...(groups.get(job) ?? []), slot]);
    }
    return [...groups.values()].flatMap((group): Finding[] => {
      if (group.length < 2) return [];
      const muscle = muscleOf(group[0].exerciseId);
      const elsewhere = (s: Slot) =>
        plan.days.some(
          (d) =>
            d !== day && d.slots.some((x) => x.exerciseId === s.exerciseId),
        );
      // Lower goes first: what cannot be used, or not be loaded, then what
      // another day has as well, then the later one.
      const rank = (s: Slot) =>
        (available(profile, s.exerciseId) ? 4 : 0) +
        (outgrown(s) ? 0 : 2) +
        (elsewhere(s) ? 0 : 1);
      const weak = group.reduce((a, b) => (rank(b) <= rank(a) ? b : a));
      const stays = group.filter((s) => s !== weak);
      const full = setsOf([day], muscle) > enough;
      const stuck = outgrown(weak) && !stays.every(outgrown);
      if (!full && !stuck) return [];

      const name = nameOf(weak.exerciseId);
      const left = setsOf(plan.days, muscle) - weak.sets;
      const remove = safely(
        week,
        [{ kind: "remove", slotId: weak.id }],
        `Remove ${name}`,
        `${name} removed from day ${numberOf(week, day)}`,
      );
      // Without it the muscle is short, so its sets go to another movement.
      const moves = new Set(day.slots.map((s) => pattern(s.exerciseId)));
      const other = remove
        ? undefined
        : eligibleExercises(profile, muscle).find(
            (x) =>
              !moves.has(pattern(x.id)) &&
              !HARD_TO_LOAD.has(x.id) &&
              movement(x.id).demand < 3 &&
              directMuscles(x.id).includes(muscle),
          );
      const change =
        remove ??
        (other &&
          safely(
            week,
            [{ kind: "swap", slotId: weak.id, exerciseId: other.id }],
            `Swap for ${other.name}`,
            `${other.name} replaced ${name}`,
          ));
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
          text: [
            `${listed([...stays, weak].map((s) => nameOf(s.exerciseId)))} do the same job on ${dayName(week, day)}${stuck ? `, and ${name} is hard to make heavier` : ""}.`,
            remove
              ? `Without ${name}, ${lower(muscle)} ${verb(muscle, "keeps", "keep")} ${plural(left, "direct set")} a week.`
              : change
                ? `${other!.name} would work the ${lower(muscle)} another way for the same sets.`
                : "Keep both if that is your plan.",
          ].join(" "),
          sure: full ? "moderate" : "rule of thumb",
          why: full
            ? `Each extra set adds less, and past about ${FULL_DAY} for one muscle in a workout more growth is hard to measure. That these lifts can replace each other is coaching judgment.`
            : "Hard sets build muscle with any load, but a lift you can’t make heavier turns into very long sets.",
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
 * Where a new lift goes: its suggested place on a day that follows the suggested
 * order. Any other order is someone's own, so there it goes last, or before the
 * first lift that it would otherwise come too late for.
 */
function placeFor(plan: Plan, day: Day, exerciseId: string): number {
  const id = "new";
  if (day.slots.length > 1 && !suggestedOrder(day, plan.profile)) {
    const slots = [...day.slots, { id, exerciseId, sets: FEWEST }];
    const next = suggestedOrder({ ...day, slots }, plan.profile);
    const rest = next?.slots.filter((s) => s.id !== id);
    if (rest?.every((s, i) => s.id === day.slots[i].id))
      return next!.slots.findIndex((s) => s.id === id);
  }
  const first = day.slots.findIndex((s) =>
    mustPrecede(exerciseId, s.exerciseId),
  );
  return first < 0 ? day.slots.length : first;
}

/** Room for more of a muscle on a day that does not train it, best first. */
function roomFor(week: Week, muscle: Muscle, need: number) {
  const { plan } = week;
  const { profile } = plan;
  const options = eligibleExercises(profile, muscle).filter(
    ({ id }) =>
      !HARD_TO_LOAD.has(id) &&
      movement(id).demand < 2 &&
      directMuscles(id).includes(muscle),
  );
  const facts = dayFacts(plan);
  const trains = plan.days.flatMap((d, i) => (setsOf([d], muscle) ? [i] : []));
  const jobs = new Set(
    plan.days.flatMap((d) => d.slots.map((s) => jobOf(s.exerciseId))),
  );
  return facts
    .flatMap(({ day, limit }, i) => {
      if (trains.includes(i)) return [];
      const gap = Math.min(7, ...trains.map((j) => apart(plan, i, j)));
      if (gap < 2) return [];
      // Legs can join any day, but arms and shoulders do not suit a leg day.
      const legs = day.slots.filter((s) =>
        LEGS.includes(muscleOf(s.exerciseId)),
      );
      if (!LEGS.includes(muscle) && legs.length * 2 > day.slots.length)
        return [];
      // A new movement when there is one, or else the usual first choice.
      const lift = options.find((x) => !jobs.has(jobOf(x.id))) ?? options[0];
      if (!lift || day.slots.some((s) => s.exerciseId === lift.id)) return [];
      const at = placeFor(plan, day, lift.id);
      for (let sets = need; sets >= FEWEST; sets--) {
        const slots = [...day.slots, { id: "", exerciseId: lift.id, sets }];
        const minutes = dayMinutes({ ...day, slots });
        if (minutes <= limit - SPARE)
          return [{ day, lift, at, sets, minutes, gap }];
      }
      return [];
    })
    .sort((a, b) => b.gap - a.gap || b.sets - a.sets || a.minutes - b.minutes);
}

/**
 * Only when there is a lift and a day for it. `observe` says what is low, and
 * its button finds room by moving other lifts.
 */
const secondDay: Check = (week) => {
  const { profile, days: all } = week.plan;
  if (all.length < 2) return [];
  // The app adds nothing for someone in a deficit until they allow it.
  if (profile.cutting && !profile.allowCutAdditions) return [];
  return shortMuscles(week)
    .filter(({ days }) => days < 2)
    .flatMap(({ muscle, sets: now, days, work, target }): Finding[] => {
      const need = Math.min(MOST, Math.max(FEWEST, Math.ceil(target - now)));
      const level =
        priorityOf(profile, muscle) === "emphasize" ? "Focus" : "Grow";
      return roomFor(week, muscle, need)
        .flatMap(({ day, lift, at, sets, minutes }): Finding[] => {
          const change = safely(
            week,
            [{ kind: "add", dayId: day.id, exerciseId: lift.id, sets, at }],
            `Add ${plural(sets, "set")}`,
            `${lift.name} added to day ${numberOf(week, day)}`,
          );
          if (!change) return [];
          return [
            {
              id: `second-day:${muscle}`,
              kind: "second-day",
              place: muscleNames[muscle],
              muscle,
              dayIds: [day.id],
              slotIds: work.map((x) => x.slotId),
              exerciseIds: [lift.id],
              severity: now * 2 < target ? "high" : "medium",
              text: `${muscleNames[muscle]} ${verb(muscle, "has", "have")} ${now ? `${plural(now, "direct set")} on ${days} day` : "no direct sets"}, set to ${level}. The usual start is ${target}. ${heading(week, day)} has room for ${plural(sets, "set")} of ${lift.name} and would take ~${minutes} min.`,
              sure: "strong",
              why: "More weekly sets build more muscle on average, and each one adds less than the last. The exact number to start from is coaching judgment.",
              change,
            },
          ];
        })
        .slice(0, 1);
    });
};

const offMuscle: Check = (week) => {
  const { plan } = week;
  const { profile } = plan;
  const short = shortMuscles(week).length > 0;
  const isOff = (m: Muscle) => priorityOf(profile, m) === "off";
  const found = new Map<Muscle, { day: Day; slot: Slot }[]>();
  for (const day of plan.days)
    for (const slot of day.slots) {
      const direct = directMuscles(slot.exerciseId);
      if (direct.length && direct.every(isOff))
        found.set(direct[0], [...(found.get(direct[0]) ?? []), { day, slot }]);
    }
  return Array.from(found, ([muscle, all]): Finding => {
    // Off can be only the default, so a change needs a reason: another muscle
    // wants the time, and this lift does nothing for one that grows.
    const pick = !short
      ? undefined
      : dayFacts(plan)
          .filter(({ minutes, limit }) => minutes + ONE_LIFT > limit)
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
    .map(({ day, minutes, limit, over }): Finding => {
      const { profile } = week.plan;
      const label = dayName(week, day);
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
      const change = solved
        ? safely(
            week,
            edits,
            `Do ${plural(cuts, "fewer set")}`,
            `${plural(cuts, "fewer set")} on day ${numberOf(week, day)}`,
          )
        : undefined;
      return {
        id: `time:${day.id}`,
        kind: "time",
        place: heading(week, day),
        dayIds: [day.id],
        slotIds: change
          ? edits.flatMap((e) => ("slotId" in e ? e.slotId : []))
          : [],
        exerciseIds: [],
        severity: "medium",
        text: `${capital(label)} takes ~${minutes} min, ${over} over your limit. ${change ? `${plural(cuts, "fewer set")} of ${from} would bring it to ~${dayMinutes(today())}.` : "Move a lift to another day, or allow more time."}`,
        sure: "your setting",
        why: "The limit is yours. The minutes are an estimate, not a measurement.",
        change,
      };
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

/** Facts that `observe` has already, with its counting and its limits. */
const tooMuch: Check = (week) =>
  observe(week.plan).flatMap((item): Finding[] => {
    const { id, muscle, dayIds, text } = item;
    if (!muscle) return [];
    const about = { muscle, slotIds: [], exerciseIds: [] };
    if (id.startsWith("most:"))
      return [
        {
          ...about,
          id: `ceiling:${muscle}`,
          kind: "ceiling",
          place: muscleNames[muscle],
          dayIds: [],
          severity: "medium",
          text: `${muscleNames[muscle]}: ${text}`,
          sure: "rule of thumb",
          why: "Many experienced lifters do more and do well. If your lifts still go up, trust that.",
        },
      ];
    const day = week.plan.days.find((d) => d.id === dayIds[0]);
    if (!day || !id.startsWith("day:")) return [];
    return [
      {
        ...about,
        id: `crowded:${day.id}:${muscle}`,
        kind: "crowded",
        place: heading(week, day),
        dayIds: [day.id],
        severity: "low",
        text: `${capital(dayName(week, day))} has ${setsOf([day], muscle)} direct sets for ${lower(muscle)}. Formline plans up to ${dayCap(week.plan.profile)}.`,
        sure: "moderate",
        why: "Each extra set in a workout adds less. Nobody has found one number where it stops.",
      },
    ];
  });

const stray: Check = (week) => {
  const { plan } = week;
  const { days } = plan;
  return days.flatMap((day, i) =>
    BIG.flatMap((muscle): Finding[] => {
      const work = day.slots.filter((s) =>
        directMuscles(s.exerciseId).includes(muscle),
      );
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
        !eligibleExercises(profile, muscle).some((x) => !HARD_TO_LOAD.has(x.id))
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

const CHECKS: Check[] = [
  hinge,
  sameJob,
  secondDay,
  offMuscle,
  longDay,
  tiring,
  tooMuch,
  stray,
  hardToLoad,
  bentKnee,
];

/** Says a thing once: what a finding with more to offer covers is left out. */
function once(all: Finding[]): Finding[] {
  const repeats = all.filter((x) => x.kind === "same-job");
  return all.filter((x) => {
    if (x.kind === "crowded")
      return !repeats.some(
        (r) => r.muscle === x.muscle && r.dayIds[0] === x.dayIds[0],
      );
    if (x.kind === "hard-to-load")
      return !x.slotIds.every((id) =>
        repeats.some((r) => r.change && r.slotIds.includes(id)),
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
    .filter((m) => findings.some((x) => x.muscle === m && !full.includes(m)));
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
  const week: Week = {
    draft,
    plan: counted(draft.plan),
    complete: isComplete(draft.plan),
  };
  const all = once(CHECKS.flatMap((check) => check(week)))
    .map((x, i) => ({ x, i }))
    .sort(
      (a, b) =>
        Number(!a.x.change) - Number(!b.x.change) ||
        RANK[a.x.kind] - RANK[b.x.kind] ||
        a.i - b.i,
    )
    .map(({ x }) => x);
  const away = new Set(draft.kept);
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
  return now?.change && same(now.change, finding.change)
    ? now.change.edits.reduce(edit, draft)
    : draft;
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
