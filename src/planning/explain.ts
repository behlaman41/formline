import { dayLimit } from "../model";
import type { Accessory, Day, Muscle, Plan, Profile, Slot } from "../model";
import {
  isCompound,
  directMuscles,
  isFor,
  missing,
  mustPrecede,
  overlaps,
  pattern,
  satisfiedBy,
} from "../movements";
import { dayName, neighbours, readSchedule } from "./calendar";
import {
  ARMS,
  DELTS,
  LARGE,
  MAX_SLOT_SETS,
  ORDER,
  PULL,
  PUSH,
  SKILLED,
  THIGHS,
  TORSO,
  byId,
  askedSets,
  capital,
  countFor,
  dayMinutes,
  eligibleExercises,
  isSpecialized,
  label,
  list,
  loadOn,
  muscleOf,
  optionsBy,
  plural,
  priorityOf,
  recentOf,
  setMinutes,
  setsByMuscle,
  shareHinge,
  shortfall,
  sum,
  targetSets,
  validSets,
  withPriority,
} from "./dose";
import { dayCap, levelOf } from "./levels";
import { FOCUSED_DAY_MUSCLES } from "./focused";
import { anotherDayHelps, fitOf } from "./fit";
import { prepare, solve } from "./solve";
import { isFocused } from "./solve";
import { MAIN_PATTERNS } from "./search";
import type { Criterion } from "./search";

const APPARATUS: Record<Accessory, string> = {
  bench: "a bench",
  incline_bench: "an incline bench",
  rack: "a rack",
  support: "a stable support",
  pullup_bar: "a pull-up bar",
  dip_bars: "dip bars",
  ab_wheel: "an ab wheel",
  two_pulleys: "two pulleys",
  ankle_cuff: "an ankle cuff",
  pulldown_station: "a pulldown station",
  row_station: "a cable row station",
};
const MOVEMENT_NAMES: Record<string, string> = {
  horizontal_push: "chest press",
  vertical_pull: "pulldown or pull-up",
  row: "row",
  squat: "squat or leg press",
  hinge: "hip hinge",
};
const nameOf = (id: string) => byId.get(id)?.name ?? "";
const known = (day: Day) =>
  day.slots.filter((s) => validSets(s) > 0 && byId.has(s.exerciseId));
const trains = (day: Day, m: Muscle) =>
  known(day).some((s) => muscleOf(s.exerciseId) === m);

/**
 * What a lift is there for. In someone's own week that is what it trains
 * directly, without a muscle they left Off when it trains another one too.
 */
function purposes(plan: Plan, { exerciseId }: Slot): Muscle[] {
  if (countFor(plan) === setsByMuscle) return [muscleOf(exerciseId)!];
  const all = directMuscles(exerciseId).filter((m) => isFor({ exerciseId }, m));
  const wanted = all.filter((m) => priorityOf(plan.profile, m) !== "off");
  return wanted.length ? wanted : all;
}
/** The same as `trains`, by what the lifts are there for. */
const serves = (plan: Plan, day: Day, m: Muscle) =>
  known(day).some((s) => purposes(plan, s).includes(m));

export { isFocused };

/** Push, pull or legs only when true, then anything that visits that day. */
function focusedName(present: Muscle[]): string {
  const has = (m: Muscle) => present.includes(m);
  const title = (parts: string[]) => {
    const [first, ...rest] = parts;
    return capital(
      rest.length
        ? `${[first, ...rest.slice(0, -1)].join(", ")} + ${rest[rest.length - 1]}`
        : first,
    );
  };
  const others = (group: Muscle[]) => {
    const rest = present.filter((m) => !group.includes(m) && m !== "abs");
    const parts: string[] = [];
    const arms = has("biceps") && has("triceps");
    for (const m of rest) {
      const name = DELTS.includes(m)
        ? "shoulders"
        : arms && (m === "biceps" || m === "triceps")
          ? "arms"
          : label(m);
      if (!parts.includes(name)) parts.push(name);
    }
    return parts;
  };
  if (present.length === 1) return capital(label(present[0]));
  const legs = THIGHS.some(has);
  if (has("chest") && has("back"))
    return legs
      ? "Full body"
      : present.length > 3
        ? title(["Upper", ...others([...PUSH, ...PULL])])
        : title(["chest", "back", ...others(TORSO)]);
  if (legs && !TORSO.some(has))
    return title(["Legs", ...others([...THIGHS, "calves"])]);
  if (legs) return title(others([]));
  if (has("chest")) return title(["Push", ...others(PUSH)]);
  if (has("back")) return title(["Pull", ...others(PULL)]);
  return title(others([]).length ? others([]) : present.map(label));
}

/** Name each day after what is really in it. */
export function nameDays(profile: Profile, days: Day[]): Day[] {
  const names = days.map((day) => {
    if (isFocused(profile)) {
      const totals = setsByMuscle([day]);
      return focusedName(ORDER.filter((m) => totals[m]));
    }
    const present = ORDER.filter((m) =>
      day.slots.some((s) => byId.get(s.exerciseId)?.muscleGroup === m),
    );
    const has = (group: Muscle[]) => present.filter((m) => group.includes(m));
    const legs = has(THIGHS);
    const torso = has(TORSO);
    const calves = present.includes("calves");
    const focus = (found: Muscle[]) =>
      found.length === 1 && priorityOf(profile, found[0]) === "emphasize";
    const both = capital(present.map(label).join(" + "));
    if (present.length === 1) return both;
    // Two muscles are not a full body, and calves are not a lower-body day.
    if (
      present.length === 2 &&
      ((torso.length && legs.length) || (calves && !legs.length))
    )
      return both;
    if (legs.length && torso.length) {
      if (legs.length + (calves ? 1 : 0) > 1 && focus(torso))
        return `Lower + ${label(torso[0])}`;
      if (torso.length > 1 && !calves && focus(legs))
        return `Upper + ${label(legs[0])}`;
      return "Full body";
    }
    if (legs.length) {
      if (has(ARMS).length) return "Lower + arms";
      return has(DELTS).length ? "Lower + shoulders" : "Lower";
    }
    const only = (group: Muscle[]) =>
      present.every((m) => [...group, "abs", "calves"].includes(m));
    const parts =
      torso.length === 1 && only(PUSH)
        ? ["Push"]
        : torso.length === 1 && only(PULL)
          ? ["Pull"]
          : torso.length
            ? ["Upper"]
            : [
                ...(has(ARMS).length ? ["arms"] : []),
                ...(has(DELTS).length ? ["shoulders"] : []),
              ];
    // Calves alone do not make a lower-body day.
    if (calves && parts.length) parts.push("calves");
    if (!parts.length) return "Accessories";
    return capital(
      [parts.slice(0, -1).join(", "), parts[parts.length - 1]]
        .filter(Boolean)
        .join(" + "),
    );
  });
  return days.map((day, i) => {
    const same = names.filter((n) => n === names[i]).length > 1;
    const nth = names.slice(0, i).filter((n) => n === names[i]).length;
    return {
      ...day,
      name: same ? `${names[i]} ${String.fromCharCode(65 + nth)}` : names[i],
    };
  });
}

// --- Warnings --------------------------------------------------------------

/** The smallest confirmed changes that would give a muscle something to do. */
function restore(plan: Plan, muscle: Muscle): string {
  const { profile } = plan;
  const count = countFor(plan);
  const main = MAIN_PATTERNS[muscle] ?? [];
  const options = optionsBy(count)(
    {
      ...profile,
      equipment: [...new Set([...byId.values()].map((x) => x.type))],
      accessories: undefined,
    },
    muscle,
  )
    .map((x) => {
      const type = profile.equipment.includes(x.type) ? null : x.type;
      const absent = missing(profile, x.id);
      return {
        name: x.name,
        needs: [
          ...(type === "bodyweight"
            ? ["bodyweight exercises"]
            : type
              ? [`${type} equipment`]
              : []),
          ...absent.map((need) =>
            list(
              satisfiedBy(need)
                .filter((x) => x === need || x !== "incline_bench")
                .map((x) => APPARATUS[x]),
              "or",
            ),
          ),
        ],
        cost:
          absent.length +
          (type ? 2 : 0) +
          (main.length && !main.includes(pattern(x.id)) ? 0.5 : 0) +
          (profile.experience === "beginner" && SKILLED.has(x.id) ? 0.25 : 0),
      };
    })
    .sort((a, b) => a.cost - b.cost);
  if (!options.length)
    return count === setsByMuscle
      ? `Every ${label(muscle)} exercise is on your avoid list.`
      : `Every lift that trains ${label(muscle)} directly is on your avoid list.`;
  const best = options[0];
  // A focus is worth a second way out.
  const second =
    priorityOf(profile, muscle) === "emphasize"
      ? options.find(
          (x) => x.cost <= best.cost && list(x.needs) !== list(best.needs),
        )
      : undefined;
  return `For ${label(muscle)}, ${[best, ...(second ? [second] : [])]
    .map((x) => `${list(x.needs)} would allow ${x.name}`)
    .join(", or ")}.`;
}

/** Main movements the setup allows that appear nowhere in the week. */
function missingMovements(plan: Plan): string[] {
  const { profile, days } = plan;
  const count = countFor(plan);
  const slots = days.flatMap(known);
  return (Object.keys(MAIN_PATTERNS) as Muscle[]).flatMap((m) => {
    const now = slots.filter((s) => count([{ ...days[0], slots: [s] }])[m]);
    if (!now.length || !targetSets(profile, m)) return [];
    return MAIN_PATTERNS[m]!.flatMap((p) => {
      if (slots.some((s) => pattern(s.exerciseId) === p)) return [];
      const option = eligibleExercises(profile, m).find(
        (x) => pattern(x.id) === p,
      );
      if (!option) return [];
      const used = [...new Set(now.map((s) => nameOf(s.exerciseId)))];
      return [
        `No ${MOVEMENT_NAMES[p]} this week. Your direct ${label(m)} work comes from ${list(used)}. Swap in ${option.name} if you want that movement.`,
      ];
    });
  });
}

/** Days that fit only if every changeover goes to plan. */
function tightDays(plan: Plan): string[] {
  const tight = plan.days.filter((day) => {
    const minutes = dayMinutes(day);
    const limit = dayLimit(plan, day);
    return minutes <= limit && minutes + known(day).length > limit;
  });
  if (!tight.length) return [];
  const sample = tight.reduce((a, b) =>
    dayLimit(plan, b) - dayMinutes(b) < dayLimit(plan, a) - dayMinutes(a)
      ? b
      : a,
  );
  // The last smaller lift outside the focus costs the least to leave out.
  const drop = known(sample).findLast(
    (s) =>
      !isCompound(s.exerciseId) &&
      purposes(plan, s).every(
        (m) => priorityOf(plan.profile, m) !== "emphasize",
      ),
  );
  const shorter =
    drop && known(sample).length > 1
      ? ` Leaving out ${nameOf(drop.exerciseId)} on ${sample.name} brings it to about ${dayMinutes({ ...sample, slots: sample.slots.filter((s) => s !== drop) })} min.`
      : "";
  return [
    `Little time to spare on ${list(tight.map((d) => d.name))}. One more minute per exercise would go over.${shorter}`,
  ];
}

const ONE_EXERCISE: [string, string][] = [
  ["lateral_raise", "lateral raise"],
  ["elbow_flexion", "curl"],
  ["calf_raise", "calf"],
];

/** Whether a day could hold two more sets of a lift it may already have. */
function hasRoom(plan: Plan, day: Day, id: string, m: Muscle): boolean {
  const count = countFor(plan);
  const sets = count([day])[m] ?? 0;
  // Curls do not suit a push day, or triceps a pull day.
  const [press, pull] = [serves(plan, day, "chest"), serves(plan, day, "back")];
  if (
    press !== pull &&
    !(press ? PUSH : PULL).includes(m) &&
    m !== "side_delts"
  )
    return false;
  const small = [...ARMS, ...DELTS].includes(m);
  const most = small ? MAX_SLOT_SETS : dayCap(plan.profile);
  const change = sets ? 0 : 1;
  return (
    sets + 2 <= most &&
    dayMinutes(day) + change + 2 * setMinutes(id) <= dayLimit(plan, day)
  );
}

/** Arms or shoulders on a leg day, and why. Older plans never had this note. */
function legGuests(plan: Plan): string[] {
  const { profile, days } = plan;
  if (!profile.volume) return [];
  const legs = (day: Day) => THIGHS.some((m) => serves(plan, day, m));
  const others = days.filter((d) => !legs(d));
  const small = [...ARMS, ...DELTS];
  const purpose = (slot: Slot) =>
    purposes(plan, slot).filter((m) => small.includes(m));
  return days.filter(legs).flatMap((day) => {
    const slots = known(day).filter((s) => purpose(s).length);
    if (!slots.length) return [];
    const names = [...new Set(slots.flatMap(purpose).map(label))];
    const free = others.filter((d) =>
      slots.some((s) =>
        purpose(s).some((m) => hasRoom(plan, d, s.exerciseId, m)),
      ),
    );
    const why = !others.length
      ? "Every day this week trains legs."
      : free.length
        ? `${list(free.map((d) => d.name))} ${free.length > 1 ? "have" : "has"} room if you want legs on their own.`
        : "No other day suits that work and has room for it.";
    return [`${day.name} puts ${list(names)} on a leg day. ${why}`];
  });
}

/** Where the week, as it stands, falls short of one clear job per day. */
function focusedCompromises(plan: Plan): string[] {
  const { profile, days } = plan;
  const warnings = days.flatMap((day) => {
    const slots = known(day);
    const today = ORDER.filter((m) => serves(plan, day, m));
    const job = (group: Muscle[]) => today.some((m) => group.includes(m));
    const mixed =
      today.length > FOCUSED_DAY_MUSCLES ||
      (job(TORSO) &&
        job(THIGHS) &&
        // Two big priorities sharing a day is what the user asked for.
        today.some(
          (m) => LARGE.includes(m) && priorityOf(profile, m) !== "emphasize",
        ));
    return [
      ...(mixed
        ? [
            `${day.name} mixes ${list(today.map(label))}. That is broader than a focused day.`,
          ]
        : []),
      ...ONE_EXERCISE.flatMap(([kind, name]) => {
        const same = slots.filter((s) => pattern(s.exerciseId) === kind);
        const count = same.length;
        // A higher volume level can need a second one to hold the day's sets.
        const needed =
          levelOf(profile) !== "lean" &&
          count === 2 &&
          sum(same.map((s) => s.sets)) > MAX_SLOT_SETS;
        return count > 1 && !needed
          ? [
              `${day.name} has ${count} ${name} exercises. One is usually enough.`,
            ]
          : [];
      }),
    ];
  });
  warnings.push(...legGuests(plan));
  const all = (group: Muscle[]) =>
    days.some((day) => group.some((m) => serves(plan, day, m)));
  if (days.length === 2 && all(["chest"]) && all(["back"]) && all(THIGHS))
    warnings.push(
      "Two days can’t give push, pull and legs a day each, so some work shares a day. A third day would separate them.",
    );
  return warnings;
}

/** What falls short and only the changes that would really help. */
function shortNote(plan: Plan): string[] {
  const { profile, days } = plan;
  const short = shortfall(profile, days, countFor(plan));
  if (!short.length) return [];
  const amounts = short.map(
    (x) => `${label(x.muscle)} ${x.planned} of ${x.target}`,
  );
  // A suggestion for this profile would ignore the template, so its time and
  // day remedies say nothing about these days.
  const kept = keptLayout(plan);
  if (kept)
    return [
      `Below your starting sets: ${amounts.join(", ")}. ${kept} keeps each muscle on the days that suit it. Add sets where a workout has room, keep this plan, or try a personalized split.`,
    ];
  const { extraMinutes, causes, solved } = fitOf(profile);
  const level = levelOf(profile);
  const lower = {
    high: "standard",
    standard: "lean",
    lean: undefined,
  } as const;
  const down = lower[level];
  const say = (text: string) => [
    `Below your starting sets: ${amounts.join(", ")}. ${text}`,
  ];
  // The planner has room for everything, so an edit left these out.
  if (extraMinutes === 0)
    return say(
      "They fit in your time, so you can add sets, ask for a new suggestion or keep this plan.",
    );
  const day = anotherDayHelps(profile);
  const easier =
    down && !solve(prepare({ ...profile, volume: down })).short.length;
  const also = [
    ...(day ? ["another training day"] : []),
    ...(easier ? [`the ${down} volume level`] : []),
  ];
  if (extraMinutes)
    return say(
      `About ${extraMinutes} more min per workout would fit them all.${also.length ? ` You can also try ${list(also, "or")}, or keep this plan.` : " You can also keep this plan."}`,
    );
  const by = (cause: string) =>
    solved.short
      .filter((x) => causes.get(x.muscle) === cause)
      .map((x) => x.muscle);
  const names = (found: Muscle[]) => capital(list(found.map(label)));
  const many = (found: Muscle[]) =>
    found.length > 1 || label(found[0]).endsWith("s");
  const [time, full, exercises] = ["time", "days", "exercises"].map(by);
  return say(
    [
      ...(full.length
        ? [
            `${names(full)} ${many(full) ? "are" : "is"} limited by the days that suit ${many(full) ? "them" : "it"}, not by time.`,
          ]
        : []),
      ...(exercises.length
        ? [
            `${names(exercises)} ${many(exercises) ? "need" : "needs"} more exercises than your equipment allows.`,
          ]
        : []),
      ...(time.length
        ? [
            `Longer workouts would help ${list(time.map(label))}, but would not fit everything.`,
          ]
        : []),
      also.length
        ? `Try ${list(also, "or")}, or keep this plan.`
        : "You can lower a goal or keep this plan.",
    ].join(" "),
  );
}

/**
 * Two hinge days in a row in someone's own week, which the builder tells of too.
 * No count of sets shows them, because a deadlift has no direct ones.
 */
function hingesInRow(plan: Plan): string[] {
  const { profile, days } = plan;
  if (countFor(plan) === setsByMuscle || days.length < 2) return [];
  const shared = ([a, b]: [number, number]) => shareHinge(days[a], days[b]);
  const schedule = readSchedule(profile, days.length);
  if (schedule) {
    const on = (i: number) => dayName(schedule[i].weekday);
    const pairs = neighbours(
      schedule,
      days.map((_, i) => i),
    ).filter(shared);
    return pairs.length
      ? [
          `You train hip hinges on ${list(pairs.map(([a, b]) => `${on(a)} and ${on(b)}`))}, with no rest day between. Allow more time if you still feel tired.`,
        ]
      : [];
  }
  const pairs = days
    .map((_, i): [number, number] => [i, (i + 1) % days.length])
    // Two days are the same pair both ways round.
    .slice(0, days.length === 2 ? 1 : days.length)
    .filter(shared);
  if (!pairs.length) return [];
  const [[a, b]] = pairs;
  const more = pairs.length - 1;
  return [
    `${days[a].name} and ${days[b].name} both train hip hinges. ${more ? `So ${more === 1 ? "does" : "do"} ${plural(more, "other pair")} of days in a row. ` : ""}Rest days are unknown until you choose weekdays.`,
  ];
}

/** Trade-offs in the plan as it stands. Safe to call after any edit. */
export function planWarnings(plan: Plan): string[] {
  const { profile, days } = plan;
  const warnings: string[] = [];
  const count = countFor(plan);
  const totals = count(days);
  const options = optionsBy(count);
  const wanted = ORDER.filter((m) => targetSets(profile, m) > 0);
  const blocked = wanted.filter(
    (m) => !totals[m] && !options(profile, m).length,
  );
  const short = profile.volume
    ? shortfall(profile, days, count).map((x) => x.muscle)
    : wanted.filter(
        (m) =>
          !blocked.includes(m) && (totals[m] ?? 0) < targetSets(profile, m),
      );
  const focus = withPriority(profile, "emphasize");

  if (!wanted.length)
    warnings.push(
      "Every muscle is set to no direct work. Pick at least one to train.",
    );
  if (blocked.length)
    warnings.push(
      `No available exercise for ${list(blocked.map(label))}. Add equipment, allow an exercise, or choose no direct work.`,
    );
  warnings.push(...blocked.map((m) => restore(plan, m)));
  if (profile.volume) warnings.push(...shortNote(plan));
  // Plans from before volume levels keep the note they were saved with.
  else if (short.length) {
    const minutes = sum(
      short.map(
        (m) =>
          (targetSets(profile, m) - (totals[m] ?? 0)) *
          setMinutes(options(profile, m)[0]?.id ?? ""),
      ),
    );
    const amounts = short.map(
      (m) => `${label(m)} ${totals[m] ?? 0} of ${targetSets(profile, m)}`,
    );
    warnings.push(
      isFocused(profile)
        ? `Below your starting sets: ${amounts.join(", ")}. Focused days limit sets per muscle. Try another training day, lower a goal or choose Flexible.`
        : `Below your starting sets: ${amounts.join(", ")}. The rest needs about ${minutes} more min. Add time or a day, lower a goal, or keep this plan.`,
    );
  }
  for (const day of days) {
    const minutes = dayMinutes(day);
    if (!day.slots.length) warnings.push(`${day.name} has no exercises yet.`);
    const limit = dayLimit(plan, day);
    if (minutes > limit)
      warnings.push(
        `${day.name} takes about ${minutes} min, ${minutes - limit} over your limit. Move or trim an exercise, or allow more time.`,
      );
    const today = count([day]);
    for (const m of ORDER)
      // The note has all direct sets, as the builder.
      if (loadOn(plan, [day], m) > dayCap(profile))
        warnings.push(
          `${day.name} has ${today[m]} ${label(m)} sets. Consider moving some to another day.`,
        );
    for (const slot of day.slots) {
      const item = byId.get(slot.exerciseId);
      if (!item) {
        warnings.push(
          `${day.name} has an unknown exercise. Swap or remove it.`,
        );
        continue;
      }
      if (!Number.isInteger(slot.sets) || slot.sets < 1)
        warnings.push(
          `${item.name} on ${day.name} needs at least one whole set.`,
        );
      if (slot.sets > MAX_SLOT_SETS)
        warnings.push(
          `${item.name} on ${day.name} has ${slot.sets} sets. Consider a second exercise.`,
        );
      if (profile.excluded.includes(item.id))
        warnings.push(`${item.name} is on your avoid list.`);
      else if (!profile.equipment.includes(item.type))
        warnings.push(
          item.type === "bodyweight"
            ? `${item.name} is a bodyweight exercise, which you left out.`
            : `${item.name} needs ${item.type} equipment, which you left out.`,
        );
      else {
        const absent = missing(profile, item.id);
        if (absent.length)
          warnings.push(
            `${item.name} needs ${list(absent.map((x) => APPARATUS[x]))}, which you haven’t confirmed.`,
          );
      }
    }
  }
  if (isFocused(profile))
    warnings.push(
      ...focusedCompromises({
        ...plan,
        // On someone's own day a deadlift counts for no muscle.
        days: days.map((day) => ({
          ...day,
          slots: day.slots.filter(
            (s) =>
              count === setsByMuscle || directMuscles(s.exerciseId).length > 0,
          ),
        })),
      }),
    );
  warnings.push(
    ...missingMovements(plan),
    ...hingesInRow(plan),
    ...tightDays(plan),
  );
  const once = wanted.filter(
    (m) =>
      !short.includes(m) &&
      priorityOf(profile, m) !== "maintain" &&
      targetSets(profile, m) >= 4 &&
      days.filter((d) => count([d])[m]).length === 1,
  );
  if (once.length && days.length > 1)
    warnings.push(
      `Only one day trains ${list(once.map(label))}. That can work, but two spreads the effort.`,
    );
  const isOff = (m: Muscle) => priorityOf(profile, m) === "off";
  // A split squat for someone's quads is not work that they did not want.
  const unwanted =
    count === setsByMuscle
      ? days
      : days.map((day) => ({
          ...day,
          slots: day.slots.filter((s) =>
            directMuscles(s.exerciseId).every(isOff),
          ),
        }));
  const added = count(unwanted);
  const extra = ORDER.filter((m) => isOff(m) && added[m]);
  if (extra.length)
    warnings.push(
      `You added direct work for ${list(extra.map(label))}, set to no direct work.`,
    );
  if (profile.goal === "specialize" && !focus.length)
    warnings.push(
      "Choose one to three muscles to emphasize for a focused plan.",
    );
  else if (focus.length > 3)
    warnings.push(
      `${focus.length} muscles are emphasized, so none gets much extra. Try up to three.`,
    );
  else if (profile.experience === "beginner" && focus.length > 1)
    warnings.push("Balanced training usually suits a first plan better.");
  return [...new Set(warnings)];
}

// --- Reasons ---------------------------------------------------------------

/** The split this week really has, or null when no usual name is accurate. */
export function shapeName(profile: Profile, days: Day[]): string | null {
  const has = days.map((day) => {
    const totals = setsByMuscle([day]);
    return (group: Muscle[]) => group.some((m) => totals[m]);
  });
  if (
    has.every(
      (d) => d(TORSO) && d(THIGHS) && ORDER.filter((m) => d([m])).length > 2,
    )
  )
    return "Full body";
  // Focus muscles may repeat anywhere. The rest must stay apart.
  const other = (group: Muscle[]) =>
    group.filter((m) => priorityOf(profile, m) !== "emphasize");
  const mixed = has.filter((d) => d(other(TORSO)) && d(other(THIGHS))).length;
  const upper = has.filter((d) => d(TORSO) && !d(THIGHS));
  if (!upper.length || !has.some((d) => d(THIGHS))) return null;
  if (mixed > days.length % 2) return null;
  const push = upper.some((d) => d(["chest"]) && !d(["back"]));
  const pull = upper.some((d) => d(["back"]) && !d(["chest"]));
  if (push && pull && !mixed)
    return upper.some((d) => d(["chest"]) && d(["back"]))
      ? "Upper/lower with push and pull days"
      : "Push/pull/legs";
  if (
    withPriority(profile, "emphasize").some(
      (m) => has.filter((d) => d([m])).length > days.length / 2,
    )
  )
    return "Upper/lower with focus muscles repeated";
  return has.some((d) => d(THIGHS) && d([...ARMS, ...DELTS]))
    ? "Upper/lower with small muscles spread out"
    : "Upper/lower";
}

export interface Alternative {
  name: string;
  total: number;
  reason: Criterion | undefined;
}

function comparison(total: number, other: Alternative, dated: boolean): string {
  const name = other.name.charAt(0).toLowerCase() + other.name.slice(1);
  switch (other.reason) {
    case "focus":
    case "growth":
    case "maintenance":
      return total > other.total
        ? `It fits ${plural(total - other.total, "more set")} than ${name}.`
        : other.reason === "focus"
          ? `It protects your focus better than ${name}.`
          : `It balances sets and main movements better than ${name}.`;
    case "minimum":
      return `It gives your other muscles more of their minimum than ${name}.`;
    case "movement":
      return `It keeps a main movement that ${name} would leave out.`;
    case "frequency":
      return `It trains your growth muscles more often than ${name}.`;
    case "recovery":
      return dated
        ? `It puts less related work on back-to-back days than ${name}.`
        : `It repeats big muscles in neighbouring workouts less than ${name}.`;
    case "crowding":
      return `It puts fewer sets for one muscle in a single day than ${name}.`;
    case "shape":
      return `It keeps upper and lower body work apart more clearly than ${name}.`;
    case "opener":
      return `It has more days with a main lift than ${name}.`;
    case "wait":
      return `It reaches your focus work sooner than ${name}.`;
    case "slots":
      return `It needs fewer exercise changes than ${name}.`;
    case "slack":
      return `It leaves more spare time than ${name}.`;
    case undefined:
      return `${capital(name)} would work about as well.`;
    default:
      return `It uses your days better than ${name}.`;
  }
}

export function cutGuidance(profile: Profile, trained: Muscle[]): string[] {
  if (!profile.cutting) return [];
  const canGrow = trained.some((muscle) =>
    ["grow", "emphasize"].includes(priorityOf(profile, muscle)),
  );
  return [
    profile.allowCutAdditions && canGrow
      ? "Sets start steady during your cut. Formline can suggest extra sets, and you approve each one."
      : "Sets hold steady during your cut. Progress comes from reps or weight.",
  ];
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];
const WORK: Record<string, string> = {
  row: "pulling",
  vertical_pull: "pulling",
  horizontal_push: "pressing",
  vertical_push: "pressing",
  dip: "pressing",
  hinge: "the hip hinge",
  squat: "the squat or leg press",
  split_squat: "the split squat",
};
const work = (ids: string[]) =>
  list([...new Set(ids.map((id) => WORK[pattern(id)] ?? "main lifts"))]);

/** Where the first focus lift lands each day, and what it waits for. */
function placement(profile: Profile, days: Day[], on: string[], m: Muscle) {
  const spots = new Map<number, string[]>();
  const waits = new Map<string, string[]>();
  days.forEach((day, i) => {
    const at = day.slots.findIndex((s) => muscleOf(s.exerciseId) === m);
    if (at < 0) return;
    spots.set(at, [...(spots.get(at) ?? []), on[i]]);
    if (at < 2) return;
    const before = day.slots.slice(0, at).map((s) => s.exerciseId);
    const needed = before.filter((id) =>
      mustPrecede(id, day.slots[at].exerciseId),
    );
    const others = before
      .slice(1)
      .filter((id) => priorityOf(profile, muscleOf(id)!) === "emphasize");
    const why = needed.length
      ? `follows ${work(needed)}, which needs it fresh`
      : others.length
        ? `shares the early slots with ${list([...new Set(others.map((id) => label(muscleOf(id)!)))])}`
        : `follows ${list(before.map(nameOf))}`;
    waits.set(why, [...(waits.get(why) ?? []), on[i]]);
  });
  const where = [...spots]
    .sort((a, b) => a[0] - b[0])
    .map(([at, names]) => `${ORDINALS[at] ?? "late"} on ${list(names)}`);
  return `Direct work for ${label(m)} comes ${list(where)}.${[...waits]
    .map(([why, names]) => ` On ${list(names)} it ${why}.`)
    .join("")}`;
}

/** Work a muscle also does in other lifts. Never added to its direct sets. */
function contributing(days: Day[], m: Muscle): string | null {
  const helps = (day: Day) =>
    known(day).filter(
      (s) => muscleOf(s.exerciseId) !== m && overlaps(s.exerciseId).includes(m),
    );
  const slots = days.flatMap(helps);
  if (!slots.length) return null;
  const direct = sum(
    days
      .flatMap(known)
      .filter((s) => muscleOf(s.exerciseId) === m)
      .map((s) => s.sets),
  );
  const busy = days.filter((d) => trains(d, m) || helps(d).length).length;
  return `You train ${label(m)} on ${busy} of ${plural(days.length, "day")}. That includes ${plural(direct, "direct set")} plus ${plural(sum(slots.map((s) => s.sets)), "set")} of other lifts.`;
}

/** Read actual plan positions after edits, including moves that keep the same order. */
export function currentSchedule(plan: Plan): string[] {
  const on = plan.days.map((day, i) => {
    const date = plan.profile.schedule?.[i];
    return date ? dayName(date.weekday) : day.name;
  });
  const budgets = plan.days.map((day, i) => {
    const estimate = day.slots.length ? dayMinutes(day) : 0;
    return `${on[i]} ${estimate} of ${dayLimit(plan, day)} min`;
  });
  const count = countFor(plan);
  return [
    budgets.join(" · "),
    ...spacing(plan.profile, plan.days, on, (day, m) => !!count([day])[m]),
  ];
}

/** `works` says which muscles a day has direct work for. */
function spacing(
  profile: Profile,
  days: Day[],
  on: string[],
  works = trains,
): string[] {
  const { schedule } = profile;
  if (days.length < 2) return [];
  if (!schedule)
    return [
      "Spacing between workouts is unknown because no weekdays are chosen.",
    ];
  const pairs = neighbours(
    schedule,
    days.map((_, i) => i),
  );
  const repeats: string[] = [];
  const ahead: string[] = [];
  const after: string[] = [];
  const related = (day: Day, m: Muscle) =>
    known(day)
      .map((s) => s.exerciseId)
      .filter((id) => isCompound(id) && overlaps(id).includes(m));
  for (const [a, b] of pairs) {
    const both = ORDER.filter((m) => works(days[a], m) && works(days[b], m));
    if (both.length)
      repeats.push(`${list(both.map(label))} on ${on[a]} and ${on[b]}`);
    for (const m of [...ARMS, ...DELTS]) {
      if (!works(days[a], m) || both.includes(m)) continue;
      const lifts = related(days[b], m);
      if (lifts.length)
        ahead.push(`${label(m)} on ${on[a]} before ${work(lifts)} on ${on[b]}`);
    }
  }
  // The reverse is milder, so only the focus is worth the extra line.
  for (const [a, b] of pairs)
    for (const m of [...ARMS, ...DELTS]) {
      const lifts = related(days[a], m);
      if (
        priorityOf(profile, m) === "emphasize" &&
        works(days[b], m) &&
        !works(days[a], m) &&
        lifts.length
      )
        after.push(`${label(m)} on ${on[b]} after ${work(lifts)} on ${on[a]}`);
    }
  return [
    repeats.length
      ? `You train ${list(repeats)} on back-to-back days. Allow more time if you still feel tired.`
      : pairs.length
        ? "No muscle gets direct work on back-to-back days, including Sunday and Monday."
        : "Every workout has at least one free day after it.",
    ...(ahead.length
      ? [`Watch for fatigue when training ${list(ahead)}.`]
      : []),
    ...(after.length
      ? [
          `You train ${list(after)}. Move that focus work if you feel weaker than usual.`,
        ]
      : []),
  ];
}

/** Confirms that an avoided main lift stayed out and what does its job. */
function replacements(profile: Profile, days: Day[]): string[] {
  const slots = days.flatMap(known);
  const notes = profile.excluded.flatMap((id) => {
    const item = byId.get(id);
    if (!item || !isCompound(id) || !profile.equipment.includes(item.type))
      return [];
    const stand = slots.find(
      (s) =>
        muscleOf(s.exerciseId) === item.muscleGroup &&
        pattern(s.exerciseId) === pattern(id),
    );
    return stand
      ? [
          `${item.name} is left out as you asked. ${nameOf(stand.exerciseId)} covers that movement.`,
        ]
      : [];
  });
  return notes.slice(0, 2);
}

function volume(profile: Profile, days: Day[], usual?: Plan): string[] {
  if (!isSpecialized(profile)) return [];
  const total = (list: Day[]) => sum(list.flatMap(known).map((s) => s.sets));
  const minutes = (list: Day[]) => sum(list.map(dayMinutes));
  if (usual) {
    const sets = total(days) - total(usual.days);
    const extra = minutes(days) - minutes(usual.days);
    const change = (n: number, word: string) =>
      `${Math.abs(n)} ${n < 0 ? "fewer" : "more"} ${word}${Math.abs(n) === 1 ? "" : "s"}`;
    return [
      sets || extra
        ? `You kept other muscles at full volume. The week has ${change(sets, "set")} and takes ${change(extra, "minute")} than the usual focus plan (${total(usual.days)} sets, ${minutes(usual.days)} min).`
        : "You kept other muscles at full volume. Here it makes no difference to the total sets or time.",
    ];
  }
  const reduced = withPriority(profile, "grow").filter(
    (m) =>
      targetSets(profile, m) <
        targetSets({ ...profile, keepOtherVolume: true }, m) &&
      days.some((d) => trains(d, m)),
  );
  if (!reduced.length) return [];
  const all = withPriority(profile, "grow").every((m) => reduced.includes(m));
  // A muscle near its minimum gives up less than the others.
  const even =
    !profile.volume ||
    reduced.every((m) => {
      const full = targetSets({ ...profile, keepOtherVolume: true }, m);
      return targetSets(profile, m) <= Math.round(full * 0.8);
    });
  const who = all
    ? "Your other growth muscles"
    : capital(list(reduced.map(label)));
  const many = all || reduced.length > 1 || label(reduced[0]).endsWith("s");
  // Where time ran out, the cut is bigger than the focus alone explains.
  const short = shortfall(profile, days).map((x) => x.muscle);
  if (profile.volume && reduced.some((m) => short.includes(m)))
    return [
      `${who} ${many ? "get" : "gets"} fewer sets than usual to make room for your focus, and not all of them fit.`,
    ];
  return [
    `${who} ${many ? "start" : "starts"} with ${even ? "about" : "up to"} 20% fewer sets than usual to make room for your focus.`,
  ];
}

interface Context {
  other?: Alternative;
  /** A template's layout, which no remedy may change. */
  fixed?: boolean;
  /** The default focus dose, when the user chose full volume elsewhere. */
  usual?: Plan;
  /** Days the user offered that this plan leaves free. */
  free: string[];
  offered: number;
}

/** Free days, the cut, workout length and where the starting sets come from. */
function practical(
  profile: Profile,
  days: Day[],
  on: string[],
  free: string[],
  offered: number,
  fixedLayout = false,
): string[] {
  const { schedule } = profile;
  const totals = setsByMuscle(days);
  const trained = ORDER.filter((m) => totals[m]);
  const wanted = ORDER.filter((m) => targetSets(profile, m) > 0);
  const reasons: string[] = [];
  if (days.length < offered)
    reasons.push(
      free.length
        ? `${trained.length < wanted.length ? "The compatible work" : "This work"} fits on ${list(on)}, so ${list(free)} can stay free.`
        : `${trained.length < wanted.length ? "The compatible work" : "This work"} fits in ${plural(days.length, "day")}, so ${plural(offered - days.length, "day")} can stay free.`,
    );
  reasons.push(...cutGuidance(profile, trained));
  const minutes = days.map(dayMinutes);
  const low = Math.min(...minutes);
  const high = Math.max(...minutes);
  const unequal = schedule && new Set(schedule.map((d) => d.minutes)).size > 1;
  reasons.push(
    unequal
      ? `${days.map((_, i) => `${on[i]} ${minutes[i]} of ${schedule[i].minutes}`).join(", ")} min, with warm-up and rest.`
      : `Workouts take about ${low === high ? low : `${low}–${high}`} min with warm-up and rest.`,
  );
  const recent = trained.filter((m) => recentOf(profile, m) !== undefined);
  const level = levelOf(profile);
  const growing = trained.filter((m) => priorityOf(profile, m) !== "maintain");
  const fixed = growing.filter((m) => recent.includes(m));
  reasons.push(
    recent.length === trained.length
      ? `Starting sets use your recent training${profile.volume && fixed.length ? ", so the volume level does not change them" : ""}. Everything is editable.`
      : `${recent.length ? "Recent training sets the start where you entered it. The rest are" : "Starting sets are"} estimates for ${profile.experience === "beginner" ? "a beginner" : `an ${profile.experience} lifter`}. Everything is editable.`,
  );
  if (level !== "lean" && recent.length < trained.length)
    reasons.push(
      `This plan uses the ${level} volume level${fixed.length ? `, except for ${list(fixed.map(label))}, which ${fixed.length > 1 || label(fixed[0]).endsWith("s") ? "follow" : "follows"} your recent training` : ""}. This is a starting point. Change it if you recover well or poorly.`,
    );
  // One set less than the level asks is not worth a line.
  const held = growing.filter((m) => {
    const on = days.filter((d) => trains(d, m)).length;
    return askedSets(profile, m, on) < targetSets(profile, m) - 1;
  });
  if (held.length)
    reasons.push(
      `${capital(list(held.map(label)))} ${held.length > 1 || label(held[0]).endsWith("s") ? "stop" : "stops"} at ${dayCap(profile)} sets, the most Formline puts in one day.${fixedLayout ? "" : " More training days would leave room for more."}`,
    );
  return reasons;
}

/** Reasons for a focused week, read from the finished days. */
export function describeFocused(
  profile: Profile,
  days: Day[],
  { usual, free, offered }: Omit<Context, "other">,
): string[] {
  const on = days.map((day, i) => {
    const date = profile.schedule?.[i];
    return date ? dayName(date.weekday) : day.name;
  });
  const totals = setsByMuscle(days);
  const trained = ORDER.filter((m) => totals[m]);
  const muscles = days.map((day) => trained.filter((m) => trains(day, m)));
  const most = Math.max(...muscles.map((x) => x.length));
  const least = Math.min(...muscles.map((x) => x.length));
  const count = least === most ? `${most}` : `${least}–${most}`;
  const reasons = [
    `${days.map((day, i) => (profile.schedule ? `${on[i]} ${day.name}` : day.name)).join(" · ")}. Each day trains ${count} ${most === 1 ? "muscle" : "muscles"} directly.`,
  ];

  const focus = trained.filter((m) => priorityOf(profile, m) === "emphasize");
  const unmet = withPriority(profile, "emphasize").filter(
    (m) => targetSets(profile, m) > 0 && !totals[m],
  );
  if (unmet.length)
    reasons.push(
      `This plan has no direct work for ${list(unmet.map(label), "or")}, so it does not meet that focus.`,
    );
  if (focus.length)
    reasons.push(
      `${capital(list(focus.map(label)))} ${focus.length > 1 || label(focus[0]).endsWith("s") ? "get" : "gets"} ${sum(focus.map((m) => totals[m] ?? 0))} of ${sum(Object.values(totals))} sets.`,
      ...focus.map((m) => {
        const spots = days.flatMap((day, i) => {
          const sets = setsByMuscle([day])[m];
          return sets ? [`${sets} on ${on[i]}`] : [];
        });
        return spots.length > 1
          ? `${capital(label(m))} sets by day: ${list(spots)}.`
          : `All ${label(m)} sets are on one day: ${spots[0]}.`;
      }),
      ...volume(profile, days, usual),
    );

  const paired = (["chest", "back"] as Muscle[]).flatMap((m) =>
    days
      .flatMap((day, i) => {
        const lifts = known(day).filter((s) => muscleOf(s.exerciseId) === m);
        return new Set(lifts.map((s) => s.exerciseId)).size > 1
          ? [`${list(lifts.map((s) => nameOf(s.exerciseId)))} on ${on[i]}`]
          : [];
      })
      .slice(0, 1),
  );
  if (paired.length)
    reasons.push(
      `Bigger muscles get different lifts together: ${paired.join("; ")}.`,
    );
  const led = days.filter((day) =>
    day.slots.length ? isCompound(day.slots[0].exerciseId) : false,
  ).length;
  const small = days.flatMap((day, i) =>
    day.slots.some((s) => isCompound(s.exerciseId)) ? [] : [on[i]],
  );
  if (led)
    reasons.push(
      small.length
        ? "Days with a main lift start with it. Smaller muscles follow."
        : "Every day opens with a main lift. Smaller muscles follow.",
    );
  if (small.length)
    reasons.push(
      `No main compound lift on ${list(small)}, so ${small.length > 1 ? "those days are" : "that day is"} lighter.`,
    );
  const maintained = trained.filter(
    (m) => priorityOf(profile, m) === "maintain",
  );
  if (maintained.length === trained.length)
    reasons.push("Lower, steady sets to hold what you have built.");
  else if (maintained.length)
    reasons.push(
      `${capital(list(maintained.map(label)))} ${maintained.length > 1 || label(maintained[0]).endsWith("s") ? "stay" : "stays"} at maintenance to free up time.`,
    );
  reasons.push(
    ...spacing(profile, days, on),
    ...focus.flatMap((m) => contributing(days, m) ?? []),
    ...replacements(profile, days),
    ...practical(profile, days, on, free, offered),
  );
  return reasons;
}

export function describe(
  profile: Profile,
  days: Day[],
  { other, usual, free, offered, fixed }: Context,
): string[] {
  const { schedule } = profile;
  const totals = setsByMuscle(days);
  const total = sum(Object.values(totals));
  const trained = ORDER.filter((m) => totals[m]);
  const wanted = ORDER.filter((m) => targetSets(profile, m) > 0);
  const on = days.map((day, i) =>
    schedule?.[i] ? dayName(schedule[i].weekday) : day.name,
  );
  const span = schedule
    ? `on ${list(on)}`
    : `over ${plural(days.length, "day")}`;
  const name = shapeName(profile, days);
  // Name a split only when the week really has that shape.
  const reasons = [
    trained.length < 4
      ? `${plural(days.length, "day")} for ${list(trained.map(label))}.`
      : !name
        ? `A mixed week ${span}, built around what fits.`
        : `${name} ${span}.${other ? ` ${comparison(total, other, !!schedule)}` : ""}`,
  ];
  const focus = trained.filter((m) => priorityOf(profile, m) === "emphasize");
  const unmet = wanted.filter(
    (m) => priorityOf(profile, m) === "emphasize" && !totals[m],
  );
  if (unmet.length)
    reasons.push(
      `This plan has no direct work for ${list(unmet.map(label), "or")}, so it does not meet that focus.`,
    );
  const maintained = trained.filter(
    (m) => priorityOf(profile, m) === "maintain",
  );
  if (focus.length) {
    reasons.push(
      `${capital(list(focus.map(label)))} ${focus.length > 1 || label(focus[0]).endsWith("s") ? "get" : "gets"} ${sum(focus.map((m) => totals[m] ?? 0))} of ${total} sets.`,
      ...focus.map((m) => placement(profile, days, on, m)),
      ...volume(profile, days, usual),
    );
  } else if (maintained.length < trained.length) {
    const growing = (group: Muscle[]) =>
      group.filter((m) => priorityOf(profile, m) === "grow");
    const now = growing(trained);
    const all = growing(wanted).length;
    const amount = sum(now.map((m) => totals[m] ?? 0));
    reasons.push(
      now.length < all
        ? `${plural(amount, "set")} cover ${now.length} of your ${all} growth muscles.`
        : now.length === 1
          ? `${plural(amount, "set")} for ${label(now[0])}.`
          : `${amount} sets are shared across your growth muscles.`,
    );
  }
  if (maintained.length === trained.length)
    reasons.push("Lower, steady sets to hold what you have built.");
  else if (maintained.length)
    reasons.push(
      `${capital(list(maintained.map(label)))} ${maintained.length > 1 || label(maintained[0]).endsWith("s") ? "stay" : "stays"} at maintenance to free up time.`,
    );
  const small = days.flatMap((day, i) =>
    day.slots.some((s) => isCompound(s.exerciseId)) ? [] : [i],
  );
  if (small.length)
    reasons.push(
      `No main compound lift on ${list(small.map((i) => on[i]))}. ${small.length > 1 ? "Those days cover" : "That day covers"} ${list(ORDER.filter((m) => small.some((i) => trains(days[i], m))).map(label))} with smaller lifts.`,
    );
  const compounds = days.length - small.length;
  if (compounds)
    reasons.push(
      small.length
        ? "The other days open with a main lift."
        : "Every day opens with a main lift.",
    );
  reasons.push(...spacing(profile, days, on));
  // Without a focus, arms are where contributing work is easiest to miss.
  const helped = focus.length
    ? focus
    : trained.filter((m) => m === "biceps" || m === "triceps");
  reasons.push(...helped.flatMap((m) => contributing(days, m) ?? []));
  reasons.push(...replacements(profile, days));
  reasons.push(...practical(profile, days, on, free, offered, fixed));
  return reasons;
}

// --- Templates and options --------------------------------------------------

const KEPT = /^Keeps your (.+) template: /;
/** The first reason of a plan filled into a template, which marks it as one. */
export const layoutReason = (name: string, days: string[]) =>
  `Keeps your ${name} template: ${days.join(" · ")}.`;
/** The template a plan was filled into, or null. */
const keptLayout = (plan: Pick<Plan, "reasons">): string | null =>
  plan.reasons.map((r) => KEPT.exec(r)?.[1]).find(Boolean) ?? null;

/**
 * What a template fill adds to the plan name: its day shapes, each once, and
 * its day count. The templates live in the builder, which imports this file.
 */
const FILL =
  /^(?:Full body|Upper|Lower|Push|Pull|Legs)(?: \/ (?:Full body|Upper|Lower|Push|Pull|Legs))* · [2-6] days$/;

/**
 * Unique, honest labels for split options, in order: the shape, then the style
 * or day count when the earlier option with that label differs in it, then a
 * letter. The same for the weeks inside splitOptions and the plans it returns.
 */
export function optionLabels(
  weeks: readonly { profile: Profile; days: Day[] }[],
): string[] {
  const labels: string[] = [];
  const style = (w: (typeof weeks)[number]) => w.profile.splitStyle;
  const count = (w: (typeof weeks)[number]) =>
    w.days.filter((d) => d.slots.length).length;
  const clash = (name: string) => weeks.find((_, j) => labels[j] === name);
  weeks.forEach((w, i) => {
    let name = shapeName(w.profile, w.days) ?? "Mixed week";
    let c = clash(name);
    const own = style(w);
    if (c && own && style(c) !== own) name += ` · ${capital(own)}`;
    c = clash(name);
    if (c && count(c) !== count(w)) name += ` · ${count(w)} days`;
    if (clash(name)) name += ` · Option ${"ABC"[i]}`;
    labels.push(name);
  });
  return labels;
}

// --- Plan name -------------------------------------------------------------

function nameFor(profile: Profile, focus: Muscle[], partial: boolean): string {
  const asked = withPriority(profile, "emphasize").length;
  const growing = asked + withPriority(profile, "grow").length;
  const name = !growing
    ? "Maintenance"
    : focus.length && focus.length < 3
      ? `${capital(focus.map(label).join(" + "))} focus`
      : profile.goal === "specialize" && focus.length
        ? "Specialized growth"
        : partial
          ? "Partial growth plan"
          : "Balanced growth";
  return profile.cutting ? `${name} · cut` : name;
}

/** Never names a focus or a balance that the days do not train. */
export function planName(profile: Profile, days: Day[]): string {
  const totals = setsByMuscle(days);
  const untrained = [
    ...withPriority(profile, "emphasize"),
    ...withPriority(profile, "grow"),
  ].some((m) => targetSets(profile, m) > 0 && !totals[m]);
  return nameFor(
    profile,
    withPriority(profile, "emphasize").filter((m) => totals[m]),
    untrained,
  );
}

/** True for names Formline could have given this profile, now or in V1. */
export function isGeneratedName(profile: Profile, name: string): boolean {
  const focus = withPriority(profile, "emphasize");
  const names = new Set([
    nameFor(profile, focus, false),
    nameFor(profile, [], false),
    nameFor(profile, [], true),
  ]);
  for (const a of focus)
    for (const b of focus)
      names.add(
        nameFor(
          profile,
          focus.filter((m) => m === a || m === b),
          false,
        ),
      );
  // A template fill adds the template to the same name.
  return (
    names.has(name) ||
    [...names].some(
      (n) => name.startsWith(`${n} · `) && FILL.test(name.slice(n.length + 3)),
    )
  );
}
