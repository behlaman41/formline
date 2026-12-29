import {
  exercise,
  exercises,
  hasExercise,
  type Day,
  type Exercise,
  type Muscle,
  type Plan,
  type Profile,
  type Slot,
} from "../model";
import { available, directMuscles, missing, pattern } from "../movements";
import { neighbours, readSchedule } from "../planning/calendar";
import {
  MAX_SLOT_SETS,
  dayMinutes,
  directSets,
  eligibleExercises,
  priorityOf,
  targetSets,
} from "../planning/dose";
import {
  accessoryNames,
  equipmentNames,
  rankSwaps,
  restores,
} from "../setup/equipment";
import { orderNote, suggestedOrder } from "../setup/order";
import { weekdays } from "../setup/schedule";
import {
  capital,
  dayFacts,
  dayFor,
  dayMost,
  guideFor,
  guideText,
  isComplete,
  listed,
  lower,
  muscleFacts,
  plural,
  rangeText,
} from "./week-facts";
import { muscleNames } from "../setup/edit";
import { counted } from "./model";

/* What is worth a look in a week someone built. Each one names a fact about
   the lifts that are there and one place to act on it. None of them changes
   anything, and none of them grades the split. */

export type Fix =
  /** `move` opens the other days for it. */
  | { kind: "lift"; dayId: string; slotId: string; move?: true }
  | { kind: "day"; dayId: string }
  | { kind: "order"; dayId: string }
  | { kind: "add"; dayId: string; muscle: Muscle }
  | { kind: "muscle"; muscle: Muscle }
  /** By the ID of what `repeats` found. */
  | { kind: "repeat"; id: string }
  | { kind: "settings" };

export interface Observation {
  /** Changes with the facts, so keeping one does not hide a later one. */
  id: string;
  /** The day or muscle it is about, as a heading. */
  place: string;
  dayIds: string[];
  muscle?: Muscle;
  text: string;
  detail?: string;
  fix: Fix;
  /** What the button says. */
  action: string;
  /** Saving waits for it, so it cannot be waved away. */
  blocks?: boolean;
}

/** Lower comes first. */
const RANK = {
  unmatched: 0,
  equipment: 1,
  time: 2,
  focusGap: 3,
  gap: 4,
  order: 5,
  most: 6,
  repeat: 7,
  dated: 8,
  focusLow: 9,
  low: 10,
  undated: 11,
} as const;
type Ranked = Observation & {
  rank: number;
  /** What two days in a row have in common, in the words of `text`. */
  shared?: string[];
};

const nameOf = (slot: Slot) => exercise(slot.exerciseId).name;

/** The set whose removal gives the most time back. Later lifts give way first. */
export function cheapestCut(
  day: Day,
  protects: (slot: Slot) => boolean = () => false,
): { slot: Slot; saves: number } | null {
  const now = dayMinutes(day);
  return day.slots
    .filter((slot) => slot.sets > 1)
    .map((slot) => ({
      slot,
      saves:
        now -
        dayMinutes({
          ...day,
          slots: day.slots.map((s) =>
            s === slot ? { ...s, sets: s.sets - 1 } : s,
          ),
        }),
    }))
    .reduce<{ slot: Slot; saves: number } | null>((best, next) => {
      if (!best) return next;
      const [kept, keeps] = [protects(best.slot), protects(next.slot)];
      if (kept !== keeps) return kept ? next : best;
      return next.saves >= best.saves ? next : best;
    }, null);
}

function unmatched(plan: Plan, unknown: Record<string, string>): Ranked[] {
  return plan.days.flatMap((day) =>
    day.slots
      .filter((slot) => !hasExercise(slot.exerciseId))
      .map((slot) => ({
        rank: RANK.unmatched,
        id: `unmatched:${slot.id}`,
        place: day.name,
        dayIds: [day.id],
        text: `“${unknown[slot.id] ?? "A lift"}” isn’t counted yet.`,
        detail: "Match it to a library lift, or remove it.",
        fix: { kind: "lift" as const, dayId: day.id, slotId: slot.id },
        action: "Choose a lift",
        blocks: true,
      })),
  );
}

function conflicts(plan: Plan): Ranked[] {
  const { profile } = plan;
  const uses = new Map<string, { day: Day; slot: Slot }[]>();
  for (const day of plan.days)
    for (const slot of day.slots)
      if (!available(profile, slot.exerciseId))
        uses.set(slot.exerciseId, [
          ...(uses.get(slot.exerciseId) ?? []),
          { day, slot },
        ]);
  return Array.from(uses, ([id, all]) => {
    const { name, type } = exercise(id);
    const avoided = profile.excluded.includes(id);
    const absent = profile.equipment.includes(type)
      ? missing(profile, id).map((a) => accessoryNames[a].toLowerCase())
      : [equipmentNames[type].toLowerCase()];
    return {
      rank: RANK.equipment,
      id: `equipment:${id}:${avoided}:${absent}`,
      place: listed(all.map(({ day }) => day.name)),
      dayIds: all.map(({ day }) => day.id),
      text: avoided
        ? `${name} is on your avoid list.`
        : `${name} needs something you left out.`,
      detail: avoided ? undefined : `Missing: ${absent.join(", ")}.`,
      fix: { kind: "lift", dayId: all[0].day.id, slotId: all[0].slot.id },
      action: "See alternatives",
    };
  });
}

function overtime(plan: Plan): Ranked[] {
  return dayFacts(plan)
    .filter(({ over }) => over > 0)
    .map(({ day, minutes, over }) => {
      const cut = cheapestCut(day, ({ exerciseId }) =>
        directMuscles(exerciseId).some(
          (muscle) => priorityOf(plan.profile, muscle) === "emphasize",
        ),
      );
      const left = cut ? over - cut.saves : over;
      return {
        rank: RANK.time,
        id: `time:${day.id}:${minutes}:${over}`,
        place: day.name,
        dayIds: [day.id],
        text: `~${minutes} min, ${over} over your limit.`,
        detail: cut
          ? `One fewer ${nameOf(cut.slot)} set saves ~${cut.saves} min${left > 0 ? ` and leaves ${left} over` : ""}.`
          : "Move a lift to another day, or allow more time.",
        fix: cut
          ? { kind: "lift", dayId: day.id, slotId: cut.slot.id }
          : { kind: "day", dayId: day.id },
        action: cut ? "Adjust this lift" : "Open day",
      };
    });
}

function tiring(plan: Plan): Ranked[] {
  return plan.days.flatMap((day) => {
    const text = orderNote(day);
    if (!text || !suggestedOrder(day, plan.profile)) return [];
    return {
      rank: RANK.order,
      id: `order:${day.id}:${day.slots.map((s) => s.exerciseId)}`,
      place: day.name,
      dayIds: [day.id],
      text,
      fix: { kind: "order" as const, dayId: day.id },
      action: "See suggested order",
    };
  });
}

/**
 * A lift that can fill a gap, one from the muscle's own group first. The list of
 * lifts has each under one muscle, and some train another one directly too.
 */
function filler(profile: Profile, muscle: Muscle): Exercise | undefined {
  const direct = eligibleExercises(profile).filter(({ id }) =>
    directMuscles(id).includes(muscle),
  );
  return direct.find((x) => x.muscleGroup === muscle) ?? direct[0];
}

/** What to add for direct work. A lift that gives its own muscle none is no answer. */
const toAdd = (profile: Profile, muscle: Muscle) =>
  restores(
    {
      ...profile,
      excluded: [
        ...profile.excluded,
        ...exercises
          .filter(({ id }) => !directMuscles(id).includes(muscle))
          .map(({ id }) => id),
      ],
    },
    muscle,
  );

function volume(plan: Plan, complete: boolean): Ranked[] {
  const { profile } = plan;
  return muscleFacts(plan).flatMap((fact): Ranked[] => {
    const { muscle, sets, days, work, also } = fact;
    const guide = guideFor(profile, muscle, days);
    if (!guide) return [];
    const focus = priorityOf(profile, muscle) === "emphasize";
    const about = { place: muscleNames[muscle], muscle };
    const high = guide.range?.[1] ?? Infinity;
    if (sets > high)
      return [
        {
          ...about,
          rank: RANK.most,
          id: `most:${muscle}:${sets}:${high}`,
          dayIds: [],
          text: `${sets} direct sets. The planning range ends at ${high}.`,
          fix: { kind: "muscle", muscle },
          action: `See ${lower(muscle)} lifts`,
        },
      ];
    if (!complete || !targetSets(profile, muscle)) return [];
    if (!sets) {
      const lift = filler(profile, muscle);
      const usable = !!lift;
      const elsewhere = lift && lift.muscleGroup !== muscle ? lift : undefined;
      const day = dayFor(plan, muscle);
      const need = usable ? null : toAdd(profile, muscle);
      const indirect = [
        ...new Set(also.map((x) => exercise(x.exerciseId).name)),
      ];
      return [
        {
          ...about,
          rank: focus ? RANK.focusGap : RANK.gap,
          id: `gap:${muscle}:${usable}`,
          dayIds: [],
          text: usable
            ? "No direct sets yet."
            : "No lift you can use trains it directly.",
          detail: elsewhere
            ? `${elsewhere.name} trains it directly. Find it under ${muscleNames[elsewhere.muscleGroup]}.`
            : usable
              ? indirect.length
                ? `${listed(indirect.slice(0, 2))} also ${indirect.length === 1 ? "trains" : "train"} it.`
                : undefined
              : need
                ? `Add ${need}, or allow a lift you avoid.`
                : "Allow a lift you avoid, or set it to Off.",
          // The list opens on the muscle that has the lift.
          fix: lift
            ? { kind: "add", dayId: day.id, muscle: lift.muscleGroup }
            : { kind: "settings" },
          action: usable ? `Add to ${day.name}` : "Open settings",
        },
      ];
    }
    if (sets >= guide.start) return [];
    const spread = [...new Set(work.map((x) => x.day))];
    return [
      {
        ...about,
        rank: focus ? RANK.focusLow : RANK.low,
        id: `low:${muscle}:${sets}:${guide.start}`,
        dayIds: [],
        text: `${plural(sets, "direct set")}. ${guideText(guide)}`,
        detail: `${rangeText(guide)} Trained on ${listed(spread)}.`.trim(),
        fix: { kind: "muscle", muscle },
        action: `See ${lower(muscle)} lifts`,
      },
    ];
  });
}

/**
 * A lot of one thing in one workout, on the same days as `crowded` in ./review.
 * A dip or a close-grip bench counts for the chest, but it is there for the
 * triceps, so it makes no day too full of chest work.
 */
function crowded(plan: Plan): Ranked[] {
  const cap = dayMost(plan.profile);
  const most =
    plan.profile.experience === "beginner"
      ? `For a beginner, up to ${cap} is enough.`
      : `Formline plans up to ${cap}.`;
  return plan.days.flatMap((day): Ranked[] => [
    ...muscleFacts({ ...plan, days: [day] })
      .filter(({ sets }) => sets > cap)
      .map((fact) => ({
        ...fact,
        main: fact.work.filter(
          ({ exerciseId }) =>
            fact.muscle !== "chest" ||
            exercise(exerciseId).muscleGroup !== "triceps",
        ),
      }))
      .filter(({ main }) => main.reduce((sum, x) => sum + x.sets, 0) > cap)
      .map(({ muscle, sets, main }): Ranked => {
        // Later lifts give way first. The only one stays.
        const last = main.length > 1 ? main[main.length - 1] : undefined;
        const moves =
          last &&
          plan.days.some(
            ({ slots }) => !slots.some((s) => s.exerciseId === last.exerciseId),
          );
        return {
          rank: RANK.most,
          id: `day:${day.id}:${muscle}:${sets}`,
          place: day.name,
          dayIds: [day.id],
          muscle,
          text: `${sets} ${lower(muscle)} sets in one workout.`,
          detail: `${most} Another day could take ${moves ? exercise(last.exerciseId).name : "some"}.`,
          fix: moves
            ? { kind: "lift", dayId: day.id, slotId: last.slotId, move: true }
            : { kind: "muscle", muscle },
          action: moves ? "Compare days" : `See ${lower(muscle)} lifts`,
        };
      }),
    ...day.slots
      .filter((slot) => slot.sets > MAX_SLOT_SETS)
      .map((slot): Ranked => ({
        rank: RANK.most,
        id: `sets:${slot.id}:${slot.sets}`,
        place: day.name,
        dayIds: [day.id],
        text: `${slot.sets} sets of ${nameOf(slot)}.`,
        detail: "A second lift for this muscle could share the work.",
        fix: { kind: "lift", dayId: day.id, slotId: slot.id },
        action: "Adjust this lift",
      })),
  ]);
}

/** From here on several lifts that do the same job are worth a look. */
const MANY = 3;
const NUMBERS = ["Three", "Four", "Five", "Six", "Seven"];
/** What lifts with one primary muscle and one movement pattern are called. */
const KINDS: Record<string, string> = {
  "chest:horizontal_push": "chest presses",
  "back:row": "rows",
  "quads:squat": "squat movements",
  "hamstrings:hinge": "hip hinges",
  "hamstrings:knee_flexion": "leg-curl movements",
  "glutes:hip_extension": "hip extensions",
  "side_delts:lateral_raise": "lateral raises",
  "rear_delts:reverse_fly": "reverse flyes",
  "front_delts:vertical_push": "shoulder presses",
  "biceps:elbow_flexion": "biceps curls",
  "triceps:elbow_extension": "triceps extensions",
  "calves:calf_raise": "calf raises",
  "traps:shrug": "shrugs",
};

export interface Repeat {
  /** Changes with the lifts and their sets, but not with their order. */
  id: string;
  day: Day;
  muscle: Muscle;
  /** Such as "Three chest presses". */
  title: string;
  sets: number;
  /** In training order. */
  slots: Slot[];
  /** Lifts for the muscle that move another way, the closest first. */
  others: Exercise[];
}

/**
 * Lifts on one day that share a primary muscle and a movement pattern. A day
 * with a name that still needs a match waits, because that may be one more.
 */
export function repeats(plan: Plan): Repeat[] {
  return plan.days
    .filter((day) => isComplete({ ...plan, days: [day] }))
    .flatMap((day) => {
      const groups = new Map<string, Slot[]>();
      for (const slot of day.slots) {
        const id = slot.exerciseId;
        const kind = `${exercise(id).muscleGroup}:${pattern(id)}`;
        groups.set(kind, [...(groups.get(kind) ?? []), slot]);
      }
      return Array.from(groups, ([kind, slots]) => ({ kind, slots }))
        .filter(({ slots }) => slots.length >= MANY)
        .map(({ kind, slots }): Repeat => {
          const { muscleGroup: muscle } = exercise(slots[0].exerciseId);
          const count = NUMBERS[slots.length - MANY] ?? `${slots.length}`;
          const work = slots.map((s) => `${s.exerciseId}x${s.sets}`).sort();
          return {
            id: `repeat:${day.id}:${work}`,
            day,
            muscle,
            title: `${count} ${KINDS[kind] ?? `${lower(muscle)} lifts with one movement`}`,
            sets: slots.reduce((sum, s) => sum + s.sets, 0),
            slots,
            others: rankSwaps(
              slots[0].exerciseId,
              eligibleExercises(plan.profile, muscle),
            )
              .filter(
                ({ close, exercise: x }) =>
                  !close && !day.slots.some((s) => s.exerciseId === x.id),
              )
              .map((swap) => swap.exercise),
          };
        });
    });
}

const repeated = (plan: Plan): Ranked[] =>
  repeats(plan).map(({ id, day, muscle, title, sets, slots, others }) => ({
    rank: RANK.repeat,
    id,
    place: day.name,
    dayIds: [day.id],
    text: `${title}, ${plural(sets, "set")}.`,
    detail: `${listed(slots.map(nameOf))}. Keep them if that is your plan.`,
    fix: { kind: "repeat", id },
    action: others.length
      ? `See other ${lower(muscle)} lifts`
      : "See these lifts",
  }));

const HINGES = "hip hinges";
const isHinge = ({ exerciseId }: Slot) => pattern(exerciseId) === "hinge";
const trained = (day: Day) => ({
  sets: directSets([day]),
  hinges: day.slots.filter(isHinge),
});
type Trained = ReturnType<typeof trained>;

/**
 * What two days both train directly. A deadlift has no direct sets, so next to
 * rows it says nothing, but it makes its day a hinge day. Two days with another
 * hinge have the hamstrings in common already.
 */
function inCommon(a: Trained, b: Trained): string[] {
  const muscles = (Object.keys(a.sets) as Muscle[]).filter(
    (m) => a.sets[m] && b.sets[m],
  );
  const hinged =
    a.hinges.length > 0 &&
    b.hinges.length > 0 &&
    ![a, b].every(({ hinges }) =>
      hinges.some((s) => directMuscles(s.exerciseId).length),
    );
  return [...muscles.map(lower), ...(hinged ? [HINGES] : [])];
}

/** Days in a row that train the same muscles, also into the next week. */
function spacing(plan: Plan): Ranked[] {
  const { days, profile } = plan;
  if (days.length < 2) return [];
  const work = days.map(trained);
  const shared = ([a, b]: [number, number]) => inCommon(work[a], work[b]);
  const schedule = readSchedule(profile, days.length);
  const fix = { kind: "settings" as const };

  if (schedule) {
    const on = (i: number) => weekdays[schedule[i].weekday][2];
    const pairs = neighbours(
      schedule,
      days.map((_, i) => i),
    );
    return pairs.flatMap((pair) => {
      const both = shared(pair);
      const [a, b] = pair;
      return both.length
        ? {
            rank: RANK.dated,
            shared: both,
            id: `dated:${on(a)}:${on(b)}:${both}`,
            place: listed([days[a].name, days[b].name]),
            dayIds: [days[a].id, days[b].id],
            text: `${capital(listed(both))} on ${on(a)} and ${on(b)}.`,
            detail: "Those are back-to-back days, with no rest day between.",
            fix,
            action: "Review weekdays",
          }
        : [];
    });
  }

  // Without dates nobody knows what is next to what, so one line is enough.
  const pairs = days
    .map((_, i): [number, number] => [i, (i + 1) % days.length])
    // Two days are the same pair both ways round.
    .slice(0, days.length === 2 ? 1 : days.length)
    .map((pair) => ({ pair, both: shared(pair) }))
    .filter(({ both }) => both.length);
  if (!pairs.length) return [];
  const [{ pair, both }] = pairs;
  const more = pairs.length - 1;
  return [
    {
      rank: RANK.undated,
      id: `undated:${pairs.map((p) => `${p.pair}:${p.both}`)}`,
      place: "Rest days",
      dayIds: [],
      text: `Days ${pair[0] + 1} and ${pair[1] + 1} both train ${listed(both)}.`,
      detail: `${more ? `So ${more === 1 ? "does" : "do"} ${plural(more, "other pair")} of days in a row. ` : ""}Rest days are unknown until you choose weekdays.`,
      fix,
      action: "Choose weekdays",
    },
  ];
}

/**
 * What would be worth a look on a day once more work for a muscle is on it, and
 * is not now. Its time and its order are for whoever asks.
 */
export function sideEffects(
  before: Plan,
  after: Plan,
  dayId: string,
  muscle: Muscle,
): string[] {
  // Another day can have the same words, and that says nothing about this one.
  const local = (plan: Plan) => {
    const known = counted(plan);
    return [...crowded(known), ...repeated(plan), ...spacing(known)].filter(
      ({ dayIds }) => dayIds.includes(dayId),
    );
  };
  const old = local(before);
  const said = new Set(old.map(({ text }) => text));
  const slotsOf = (plan: Plan) =>
    counted(plan).days.find(({ id }) => id === dayId)?.slots ?? [];
  /** What the new lifts train, which can be more than the muscle asked for. */
  const added = () => {
    const there = new Set(slotsOf(before).map((s) => s.exerciseId));
    return slotsOf(after)
      .filter((s) => !there.has(s.exerciseId))
      .flatMap((s) => [
        ...directMuscles(s.exerciseId).map(lower),
        ...(isHinge(s) ? [HINGES] : []),
      ]);
  };
  // Two days in a row can also say something new because they share less.
  const adds = ({ shared, dayIds }: Ranked) => {
    const had = old.find((x) => x.shared && `${x.dayIds}` === `${dayIds}`);
    const more = shared?.filter((x) => !had?.shared?.includes(x)) ?? [];
    return (
      more.includes(lower(muscle)) || added().some((x) => more.includes(x))
    );
  };
  return local(after)
    .filter((x) => !said.has(x.text) && (x.rank !== RANK.dated || adds(x)))
    .map(({ text }) => text);
}

/**
 * Everything worth a look, the most useful first. Gaps and low counts wait
 * until every day has lifts. Takes the plan with its unmatched lifts.
 */
export function observe(
  plan: Plan,
  unknown: Record<string, string> = {},
): Observation[] {
  const known = counted(plan);
  return [
    ...unmatched(plan, unknown),
    ...conflicts(known),
    ...overtime(known),
    ...tiring(known),
    ...crowded(known),
    ...repeated(plan),
    ...volume(known, isComplete(plan)),
    ...spacing(known),
  ]
    .map((item, i) => ({ item, i }))
    .sort((a, b) => a.item.rank - b.item.rank || a.i - b.i)
    .map(({ item: { rank: _, shared: __, ...observation } }) => observation);
}
