import type { Day, Exercise, Muscle, Profile, TrainingDay } from "../model";
import {
  isCompound,
  mustPrecede,
  overlaps,
  pattern,
  sequenceDay,
} from "../movements";
import { dayCap, floorSets, levelOf } from "./levels";
import { daySets, daysBetween, neighbours } from "./calendar";
import {
  ARMS,
  DELTS,
  LARGE,
  LEGS,
  MAX_SLOT_SETS,
  ORDER,
  PULL,
  PUSH,
  SKILLED,
  THIGHS,
  TORSO,
  TRANSITION,
  UNLOADED,
  WARM_UP,
  eligibleExercises,
  priorityOf,
  setMinutes,
  sum,
  targetSets,
  withPriority,
} from "./dose";

/** Main movements worth keeping for a muscle when its sets allow. */
export const MAIN_PATTERNS: Partial<Record<Muscle, string[]>> = {
  chest: ["horizontal_push"],
  back: ["vertical_pull", "row"],
  quads: ["squat"],
  hamstrings: ["hinge"],
};
const SMALL: Muscle[] = [...ARMS, "side_delts", "rear_delts"];

// --- Exercises -------------------------------------------------------------

type Pool = Record<Muscle, Exercise[]>;
interface Pick {
  exercise: Exercise;
  sets: number;
}
interface Lift {
  id: string;
  minutes: number;
  uses: Muscle[];
}
/** One muscle's exercises on each day, and what the week score needs to know. */
interface Picks {
  days: Pick[][];
  minutes: number[];
  compounds: Lift[][];
  missing: number;
}
type Picker = (muscle: Muscle, sets: number[], main?: boolean) => Picks;

/** Split a muscle's sets into exercises, distinct within each day. */
function pickExercises(
  profile: Profile,
  muscle: Muscle,
  options: Exercise[],
  counts: number[],
  main: boolean,
): Picks {
  const used = new Map<string, number>();
  const split = counts.map((sets) => {
    const size = Math.min(options.length, sets > 8 ? 3 : sets > 4 ? 2 : 1);
    return sets
      ? Array.from(
          { length: size },
          (_, i) => Math.floor(sets / size) + (i < sets % size ? 1 : 0),
        )
      : [];
  });
  const variety = Math.max(
    TORSO.includes(muscle) ? 4 : 3,
    ...split.map((x) => x.length),
  );
  const days = counts.map((): Pick[] => []);
  const uses = (x: Exercise) =>
    (used.get(x.id) ?? 0) + (UNLOADED.has(x.id) ? 100 : 0);
  // Main lifts for every day first, then the second exercises.
  for (let nth = 0; nth < 3; nth++)
    split.forEach((sets, day) => {
      if (sets[nth] === undefined) return;
      const best = options
        .slice(0, variety)
        .filter((x) => !days[day].some((y) => y.exercise.id === x.id))
        .reduce((a, b) => (uses(b) < uses(a) ? b : a));
      used.set(best.id, (used.get(best.id) ?? 0) + 1);
      days[day].push({ exercise: best, sets: sets[nth] });
    });

  const wanted = (MAIN_PATTERNS[muscle] ?? []).filter((p) =>
    options.some((x) => pattern(x.id) === p),
  );
  const slots = days.flat();
  const covers = (p: string) =>
    slots.filter((s) => pattern(s.exercise.id) === p).length;
  // Same sets, but trade a smaller or repeated lift for a missing main one.
  for (const p of main ? wanted : []) {
    if (covers(p) || !slots.length) continue;
    const lift = options.find(
      (x) =>
        pattern(x.id) === p &&
        !(profile.experience === "beginner" && SKILLED.has(x.id)),
    );
    const spare = slots.findLast((s) => {
      const now = pattern(s.exercise.id);
      return !wanted.includes(now) || covers(now) > 1;
    });
    if (lift && spare) spare.exercise = lift;
  }

  const compounds = days.map((day) =>
    day
      .filter((x) => isCompound(x.exercise.id))
      .map((x) => ({
        id: x.exercise.id as string,
        minutes: TRANSITION + x.sets * setMinutes(x.exercise.id),
        uses: overlaps(x.exercise.id),
      })),
  );
  return {
    days,
    minutes: days.map((day) =>
      sum(day.map((x) => TRANSITION + x.sets * setMinutes(x.exercise.id))),
    ),
    compounds,
    missing: wanted.filter((p) => !covers(p)).length,
  };
}

/** Exercise choices by muscle and sets. They are the same at every level. */
export type Known = Map<Muscle, Map<number, Picks>>;
/** One digit per day, since no level puts this many sets in a day. */
const DIGIT = 16;

/** The leading digit keeps weeks of different lengths apart. */
function rowKey(sets: number[], main: boolean): number {
  let key = main ? 2 : 1;
  for (const n of sets) key = key * DIGIT + n;
  return key;
}

/** Candidate weeks repeat the same choices, so remember them. */
function picker(profile: Profile, pool: Pool, shared: Known): Picker {
  for (const m of ORDER) if (!shared.has(m)) shared.set(m, new Map());
  const known = Object.fromEntries(shared) as Record<
    Muscle,
    Map<number, Picks>
  >;
  return (muscle, sets, main = false) => {
    const key = rowKey(sets, main);
    let found = known[muscle].get(key);
    if (!found)
      known[muscle].set(
        key,
        (found = pickExercises(profile, muscle, pool[muscle], sets, main)),
      );
    return found;
  };
}

// --- Layouts ---------------------------------------------------------------

/** Muscles welcome on each training position. An empty day stays free. */
type Layout = Muscle[][];

function layouts(profile: Profile, count: number): Layout[] {
  const all = [...ORDER];
  const upper = all.filter((m) => !LEGS.includes(m));
  const lower: Muscle[] = [...LEGS, "abs"];
  const focus = withPriority(profile, "emphasize");
  const join = (...groups: Muscle[][]) => [...new Set(groups.flat())];
  const alternate = (up: Muscle[], low: Muscle[]) =>
    Array.from({ length: count }, (_, i) =>
      count % 2 && i === count - 1 ? all : i % 2 ? low : up,
    );
  const full: Layout = Array.from({ length: count }, () => all);
  const split = alternate(upper, lower);
  const spread = alternate(upper, join(lower, SMALL));
  const push = join(PUSH, ["abs"]);
  const pull = join(PULL, ["abs"]);
  let ppl: Layout = [push, pull, lower];
  if (count === 5) ppl = [upper, lower, push, pull, lower];
  if (count === 6) ppl = [...ppl, ...ppl];
  const result: Layout[] =
    count <= 3 ? [full, spread, split] : [spread, split, full];
  if (focus.length)
    result.unshift(alternate(join(upper, focus), join(lower, SMALL, focus)));
  if (count === 6) result.unshift(ppl);
  else if (count === 3 || count === 5) result.push(ppl);
  return result;
}

/** The same split starting on each of its days, so unequal limits can fit. */
function turns(layout: Layout): Layout[] {
  const seen = new Set<string>();
  return layout
    .map((_, i) => [...layout.slice(i), ...layout.slice(0, i)])
    .filter((turn) => {
      const key = turn.map((day) => day.join()).join("|");
      return !seen.has(key) && seen.add(key);
    });
}

// --- Weeks -----------------------------------------------------------------

/** Sets per position, and the muscles that swapped in a missing main lift. */
type Week = Record<Muscle, number[]> & { main?: Muscle[] };

/** Where two weeks are compared. The first difference decides. */
export const CRITERIA = [
  "minimum",
  "focus",
  "growth",
  "maintenance",
  "movement",
  "frequency",
  "short",
  "days",
  "recovery",
  "crowding",
  "shape",
  "opener",
  "wait",
  "slots",
  "slack",
] as const;
export type Criterion = (typeof CRITERIA)[number];

export interface Candidate {
  week: Week;
  /** Schedule positions with work, in order. */
  used: number[];
  score: number[];
  total: number;
  /** Fully worked out, so a fair comparison for the chosen week. */
  refined: boolean;
}

const compare = (a: number[], b: number[]) => {
  const at = a.findIndex((x, i) => x !== b[i]);
  return at < 0 ? 0 : a[at] - b[at];
};
export const decisive = (a: Candidate, b: Candidate): Criterion | undefined =>
  CRITERIA[a.score.findIndex((x, i) => x !== b.score[i])];

/** Days a muscle is spread over by default. */
function desiredDays(profile: Profile, target: number, muscle: Muscle): number {
  if (target < 4) return target ? 1 : 0;
  return priorityOf(profile, muscle) === "emphasize"
    ? Math.min(4, Math.max(2, Math.ceil(target / 4)))
    : Math.max(2, Math.ceil(target / (dayCap(profile) - 2)));
}

const combinations = (days: number[], size: number): number[][] =>
  !size
    ? [[]]
    : days.flatMap((day, i) =>
        combinations(days.slice(i + 1), size - 1).map((rest) => [day, ...rest]),
      );

export interface Search {
  /** Best first. A practical comparison of layouts, not every possible week. */
  candidates: Candidate[];
  build: (candidate: Candidate) => Day[];
  /** Every first attempt, when a quick look found no week that holds it all. */
  tried?: Candidate[];
}

export function search(
  profile: Profile,
  schedule: TrainingDay[] | undefined,
  /** A lower level's week. No muscle may end with fewer sets than it has. */
  lower?: Candidate,
  known: Known = new Map(),
  /** Stop at the first split that holds every set, or return no candidates. */
  quick = false,
  /** What a quick look at the same profile already worked out. */
  tried?: Candidate[],
): Search {
  const size = profile.days;
  const limits = Array.from(
    { length: size },
    (_, i) => schedule?.[i].minutes ?? profile.minutes,
  );
  const pool = Object.fromEntries(
    ORDER.map((m) => [m, eligibleExercises(profile, m)]),
  ) as Pool;
  const pick = picker(profile, pool, known);
  const target = Object.fromEntries(
    ORDER.map((m) => [m, pool[m].length ? targetSets(profile, m) : 0]),
  ) as Record<Muscle, number>;
  const active = ORDER.filter((m) => target[m] > 0);
  const cap = (m: Muscle) =>
    Math.min(dayCap(profile), MAX_SLOT_SETS * pool[m].length);
  const group = (p: "emphasize" | "grow" | "maintain") =>
    withPriority(profile, p).filter((m) => target[m] > 0);
  const focus = group("emphasize");
  const grow = group("grow");
  const maintain = group("maintain");
  const growing = [...focus, ...grow];
  /** Above lean, every growing muscle gets its minimum before extra focus sets. */
  const least = (m: Muscle) =>
    levelOf(profile) === "lean" || !grow.includes(m)
      ? 0
      : Math.min(target[m], floorSets(m, profile.experience));
  const bound = (m: Muscle) => (lower ? sum(lower.week[m]) : 0);
  const chosen = (week: Week, m: Muscle) =>
    pick(m, week[m], week.main?.includes(m));
  const placed = (week: Week, m: Muscle) => sum(week[m]);

  const works = new WeakMap<Week, number[]>();
  /** Minutes of lifts on each day, without the warm-up. */
  function workOf(week: Week): number[] {
    let found = works.get(week);
    if (!found) {
      found = limits.map(() => 0);
      for (const m of active) {
        const { minutes } = chosen(week, m);
        for (let d = 0; d < size; d++) found[d] += minutes[d];
      }
      works.set(week, found);
    }
    return found;
  }
  /** The same with a new row for one muscle in place of its old one. */
  function workWith(week: Week, m: Muscle, row: number[]): number[] {
    const old = chosen(week, m).minutes;
    const { minutes } = pick(m, row, week.main?.includes(m));
    return workOf(week).map((n, d) => n + minutes[d] - old[d]);
  }
  const within = (work: number[]) =>
    work.every((n, d) => !n || n + WARM_UP <= limits[d]);
  /** A week with one new row, whose work is already known. */
  function withRow(week: Week, m: Muscle, row: number[], work: number[]): Week {
    const next = { ...week, [m]: row };
    works.set(next, work);
    return next;
  }
  // Same total as dayMinutes, without building the days.
  const lengths = (week: Week) =>
    workOf(week).map((x) => (x ? x + WARM_UP : 0));
  const fits = (week: Week) => within(workOf(week));

  /**
   * Add one step of work for a muscle, moving another if that makes room.
   * Exposures are spread by date, or evenly over a span of queue positions.
   */
  function place(
    week: Week,
    layout: Layout,
    span: number,
    m: Muscle,
    limit: number,
  ): Week | null {
    const left = limit - placed(week, m);
    if (left <= 0) return null;
    const load = lengths(week);
    const room = (d: number) => limits[d] - load[d];
    const at = (d: number, x: Muscle) => week[x][d];
    const allowed = (x: Muscle) => allowedIn(layout)[x];
    const moved = (x: Muscle, ...steps: [day: number, delta: number][]) => {
      const row = [...week[x]];
      for (const [day, delta] of steps) row[day] += delta;
      return row;
    };
    const distance = (day: number) =>
      Math.min(
        7,
        ...week[m].flatMap((n, other) => {
          if (!n) return [];
          if (schedule && !span) {
            const [a, b] = [schedule[day].weekday, schedule[other].weekday];
            return [Math.min(daysBetween(a, b), daysBetween(b, a))];
          }
          const gap = Math.abs(day - other);
          return [Math.min(gap, span - gap)];
        }),
      );
    const open = allowed(m)
      .filter((d) => !at(d, m))
      .sort((a, b) => distance(b) - distance(a) || room(b) - room(a));
    const grown = allowed(m)
      .filter((d) => at(d, m) && at(d, m) < cap(m))
      .sort((a, b) => at(a, m) - at(b, m) || room(b) - room(a));
    // A new exposure is worth at least two sets unless only one was asked for.
    const opening = left >= 2 ? 2 : target[m] === 1 ? 1 : 0;
    const opens = opening ? open.map((d) => [d, opening] as const) : [];
    const grows = grown.map((d) => [d, 1] as const);
    const moves =
      grown.length + allowed(m).filter((d) => at(d, m) >= cap(m)).length <
      desiredDays(profile, target[m], m)
        ? [...opens, ...grows]
        : [...grows, ...opens];
    const added = moves.map(([day, sets]) => {
      const row = moved(m, [day, sets]);
      return { day, row, total: workWith(week, m, row) };
    });
    for (const { row, total } of added)
      if (within(total)) return withRow(week, m, row, total);
    // Nothing fits directly, so see whether moving one other muscle helps.
    for (const { day, row, total } of added)
      for (const other of active) {
        const here = at(day, other);
        if (other === m || !here) continue;
        const old = chosen(week, other).minutes;
        // Even without this muscle the day would be too long.
        if (total[day] - old[day] + WARM_UP > limits[day]) continue;
        const main = !!week.main?.includes(other);
        const key = rowKey(week[other], main);
        const last = limits.length - 1;
        for (const to of allowed(other)) {
          if (to === day) continue;
          const there = at(to, other);
          const shift = there ? (here > 2 ? 1 : 0) : here;
          if (!shift || there + shift > cap(other)) continue;
          // This runs most often, so look the new row up before building it.
          const next =
            known
              .get(other)!
              .get(
                key -
                  shift * DIGIT ** (last - day) +
                  shift * DIGIT ** (last - to),
              ) ?? pick(other, moved(other, [day, -shift], [to, shift]), main);
          let fine = true;
          for (let d = 0; fine && d < limits.length; d++) {
            const n = total[d] + next.minutes[d] - old[d];
            fine = !n || n + WARM_UP <= limits[d];
          }
          if (fine)
            return {
              ...week,
              [m]: row,
              [other]: moved(other, [day, -shift], [to, shift]),
            };
        }
      }
    return null;
  }

  /** Keep a main movement wherever it fits without giving up any sets. */
  function promote(week: Week): Week {
    for (const m of active) {
      if (week.main?.includes(m) || !chosen(week, m).missing) continue;
      const next = { ...week, main: [...(week.main ?? []), m] };
      if (chosen(next, m).missing < chosen(week, m).missing && fits(next))
        week = next;
    }
    return week;
  }

  function round(
    week: Week,
    layout: Layout,
    span: number,
    muscles: Muscle[],
    share: number | ((m: Muscle) => number),
  ): Week {
    const limit = (m: Muscle) =>
      typeof share === "number" ? Math.ceil(target[m] * share) : share(m);
    let open = [...muscles];
    while (open.length)
      open = open.filter((m) => {
        const next = place(week, layout, span, m, limit(m));
        if (next) week = next;
        return !!next;
      });
    return week;
  }

  const allowedDays = new WeakMap<Layout, Record<Muscle, number[]>>();
  /** Training positions open to each muscle, worked out once per layout. */
  function allowedIn(layout: Layout) {
    let found = allowedDays.get(layout);
    if (!found) {
      found = Object.fromEntries(
        ORDER.map((m) => [
          m,
          layout.flatMap((day, i) => (day.includes(m) ? [i] : [])),
        ]),
      ) as Record<Muscle, number[]>;
      allowedDays.set(layout, found);
    }
    return found;
  }

  const usedDays = (week: Week) =>
    limits.flatMap((_, i) => (active.some((m) => week[m][i]) ? [i] : []));

  function rate(week: Week): number[] {
    const picks = active.map((m) => [m, chosen(week, m)] as const);
    const minutes = lengths(week);
    const used = usedDays(week);
    const short = (muscles: Muscle[]) =>
      sum(muscles.map((m) => target[m] - placed(week, m)));
    // Squared shares, so one focus muscle cannot quietly take the whole week.
    const focusShort = sum(
      focus.map((m) => {
        const gap = 1 - placed(week, m) / target[m];
        return target[m] * gap * gap;
      }),
    );
    const absent = sum(picks.map(([, p]) => p.missing));
    const untrained = grow.filter((m) => !placed(week, m)).length;
    const infrequent = sum(
      growing.map((m) => {
        const desired = desiredDays(profile, target[m], m);
        // A real calendar judges the gaps directly, so twice is enough here.
        const wanted = Math.min(
          size,
          schedule ? Math.min(2, desired) : desired,
        );
        return Math.max(0, wanted - week[m].filter(Boolean).length);
      }),
    );

    const lifts = limits.map((_, i) =>
      picks.flatMap(([, p]) => p.compounds[i]),
    );
    let recovery = 0;
    if (schedule)
      for (const [today, tomorrow] of neighbours(schedule, used))
        for (const m of active) {
          if (!week[m][today]) continue;
          const weight =
            focus.includes(m) || LARGE.includes(m)
              ? 3
              : ARMS.includes(m) || DELTS.includes(m)
                ? 2
                : 1;
          if (week[m][tomorrow]) recovery += weight;
          if (
            !LARGE.includes(m) &&
            lifts[tomorrow].some((x) => x.uses.includes(m))
          )
            recovery += 1;
        }
    else if (used.length > 2)
      recovery = sum(
        used.map(
          (day, i) =>
            LARGE.filter(
              (m) => week[m][day] && week[m][used[(i + 1) % used.length]],
            ).length,
        ),
      );

    // How long the first focus lift waits for the main lifts it must follow.
    const waits = focus.flatMap((m) => {
      const { days, compounds } = chosen(week, m);
      return days.flatMap((day, i) => {
        if (!day.length) return [];
        if (compounds[i].length || !lifts[i].length) return [0];
        const id = day[0].exercise.id;
        const before = lifts[i].filter((x) => mustPrecede(x.id, id));
        return [
          before.length
            ? sum(before.map((x) => x.minutes))
            : Math.min(...lifts[i].map((x) => x.minutes)),
        ];
      });
    });
    // A recognisable split, or an odd day that mixes halves, is easier to follow.
    const half = (muscles: Muscle[], i: number, all = false) =>
      muscles.some((m) => week[m][i] && (all || !focus.includes(m)));
    const full = used.every(
      (i) => half(TORSO, i, true) && half(THIGHS, i, true),
    );
    const mixed = used.filter((i) => half(TORSO, i) && half(THIGHS, i)).length;

    const slots = limits.map((_, i) =>
      sum(picks.map(([, p]) => p.days[i].length)),
    );
    return [
      // Sets a lower level already fitted come first, then the minimums.
      sum(active.map((m) => 1000 * Math.max(0, bound(m) - placed(week, m)))) +
        sum(grow.map((m) => Math.max(0, least(m) - placed(week, m)))),
      focusShort,
      // A missing main movement outweighs one more accessory set, but it is
      // not worth leaving another muscle with nothing.
      short(grow) + 2 * (absent + untrained),
      short(maintain),
      absent,
      infrequent,
      used.filter((i) => minutes[i] < Math.min(15, limits[i] / 2)).length,
      growing.length ? size - used.length : used.length,
      recovery,
      schedule
        ? sum(active.flatMap((m) => week[m].map((n) => Math.max(0, n - 6))))
        : 0,
      // Full body stays familiar up to three days. A late tie-break, not a rule.
      full ? Number(used.length > 3) : mixed <= used.length % 2 ? 0 : mixed,
      used.filter((i) => !lifts[i].length).length,
      waits.length ? Math.round(sum(waits) / waits.length) : 0,
      schedule ? sum(slots) : 0,
      schedule
        ? used.filter((i) => minutes[i] + slots[i] > limits[i]).length
        : used.some((i) => limits[i] - minutes[i] < 5)
          ? 1
          : 0,
    ];
  }

  /** Even ways to spread the sets a muscle already has over allowed days. */
  function spreads(week: Week, days: number[], m: Muscle): number[][] {
    const total = placed(week, m);
    if (!total) return [];
    const most = Math.min(days.length, desiredDays(profile, target[m], m));
    const load = lengths(week);
    const own = chosen(week, m).minutes;
    const room = (d: number) => limits[d] - load[d] + own[d];
    const result: number[][] = [];
    for (let count = 1; count <= most; count++) {
      if (Math.ceil(total / count) > cap(m)) continue;
      const base = Math.floor(total / count);
      const extra = total % count;
      for (const on of combinations(days, count))
        for (const first of [on, [...on].sort((a, b) => room(b) - room(a))]) {
          const row = limits.map(() => 0);
          first.forEach((d, i) => (row[d] = base + (i < extra ? 1 : 0)));
          if (!result.some((x) => x.every((n, i) => n === row[i])))
            result.push(row);
        }
    }
    return result;
  }

  /** Move existing work between days while that makes the week better. */
  function improve(week: Week, layout: Layout): [Week, number[]] {
    let score = rate(week);
    const training = layout.flatMap((day, i) => (day.length ? [i] : []));
    const consider = (next: Week) => {
      const found = rate(next);
      if (compare(found, score) < 0) [week, score] = [next, found];
    };
    for (let pass = 0; pass < 4; pass++) {
      const before = score;
      for (const m of active) {
        // Big muscles keep the split. Small ones can go wherever they suit.
        const days = LARGE.includes(m)
          ? training.filter((d) => layout[d].includes(m))
          : training;
        for (const row of spreads(week, days, m)) {
          const work = workWith(week, m, row);
          if (within(work)) consider(withRow(week, m, row, work));
        }
      }
      for (const [a, b] of combinations(training, 2)) {
        const swapped = { ...week };
        for (const m of active)
          swapped[m] = week[m].map((n, i) =>
            i === a ? week[m][b] : i === b ? week[m][a] : n,
          );
        const held = score;
        if (fits(swapped)) consider(swapped);
        if (score !== held) {
          layout = [...layout];
          [layout[a], layout[b]] = [layout[b], layout[a]];
        }
      }
      if (score === before) break;
    }
    return [week, score];
  }

  type Filled = Candidate & { layout: Layout; family: number };
  function fill(
    start: Layout,
    span: number,
    family: number,
    from?: Week,
  ): Filled {
    let layout = start;
    let week: Week =
      from ??
      (Object.fromEntries(ORDER.map((m) => [m, limits.map(() => 0)])) as Record<
        Muscle,
        number[]
      >);
    if (lower) week = round(week, layout, span, active, bound);
    week = round(week, layout, span, grow, least);
    week = round(week, layout, span, focus, 1);
    week = round(week, layout, span, [...grow, ...maintain], 0.5);
    week = round(week, layout, span, grow, 1);
    week = round(week, layout, span, maintain, 1);
    // A split should not leave time unused while a muscle is still short.
    if (active.some((m) => placed(week, m) < target[m])) {
      layout = limits.map(() => active);
      for (const muscles of [focus, grow, maintain])
        week = round(week, layout, span && size, muscles, 1);
    }
    week = promote(week);
    return { ...finish(week, rate(week), !schedule), layout, family };
  }
  const finish = (
    week: Week,
    score: number[],
    refined: boolean,
  ): Candidate => ({
    week,
    used: usedDays(week),
    score,
    total: sum(active.map((m) => placed(week, m))),
    refined,
  });

  /** Filled weeks for every split, placed by date or by queue position. */
  function* attempts(dates: TrainingDay[] | undefined): Generator<Filled> {
    const seen = new Set<string>();
    // Largest day count first, so ties keep the days the user asked for.
    for (let count = size; count >= Math.min(2, size); count--) {
      const choices = dates
        ? daySets(dates, count).slice(0, 2)
        : [Array.from({ length: count }, (_, i) => i)];
      for (const [family, split] of layouts(profile, count).entries())
        for (const positions of choices)
          for (const turn of dates && count === size ? turns(split) : [split]) {
            const layout = limits.map((_, i): Muscle[] => {
              const at = positions.indexOf(i);
              return at < 0 ? [] : turn[at];
            });
            const key = layout.map((day) => day.join()).join("|");
            if (!seen.has(key)) yield fill(layout, dates ? 0 : count, family);
            seen.add(key);
          }
    }
  }

  const best = (items: Filled[]) =>
    items.sort((a, b) => compare(a.score, b.score));
  const build = ({ week, used }: Candidate): Day[] =>
    used.map((position, i) =>
      sequenceDay(
        {
          id: `day-${i + 1}`,
          name: "",
          slots: active.flatMap((m) =>
            chosen(week, m).days[position].map(({ exercise, sets }) => ({
              id: `day-${i + 1}-${exercise.id}`,
              exerciseId: exercise.id,
              sets,
            })),
          ),
        },
        profile,
      ),
    );

  const everything = sum(Object.values(target));
  if (quick) {
    const tried: Filled[] = [];
    for (const found of attempts(schedule)) {
      if (found.total === everything) return { candidates: [found], build };
      tried.push(found);
    }
    return { candidates: [], tried, build };
  }
  const filled = (tried as Filled[] | undefined)?.map((x) => ({ ...x })) ?? [
    ...attempts(schedule),
  ];
  // Adding to the lower level's own week always works, so no muscle can lose
  // sets even when none of the layouts keeps them all.
  if (lower && active.length)
    filled.push(
      fill(
        limits.map(() => active),
        schedule ? 0 : size,
        -1,
        lower.week,
      ),
    );
  best(filled);
  // When time is short, spreading by date can strand a set. Try it both ways.
  if (schedule && active.length && filled[0].total < everything) {
    filled.push(...attempts(undefined));
    best(filled);
  }
  if (schedule && active.length) {
    // The strongest start of each split, to keep this quick on a phone.
    const strongest = filled.filter(
      (item, i) => filled.findIndex((x) => x.family === item.family) === i,
    );
    for (const item of strongest) {
      let { week } = item;
      for (let again = 0; again < 2; again++) {
        [week] = improve(week, item.layout);
        // Moving work can open room for sets that did not fit before.
        const full = limits.map(() => active);
        const before = week;
        for (const muscles of [focus, grow, maintain])
          week = round(week, full, 0, muscles, 1);
        week = promote(week);
        if (week === before) break;
      }
      Object.assign(item, finish(week, rate(week), true));
    }
    best(filled);
  }

  return { candidates: filled, build };
}
