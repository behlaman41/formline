import type { Day, Exercise, Muscle, Profile, TrainingDay } from "../model";
import { movement, mustPrecede, pattern, sequenceDay } from "../movements";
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
  uses: readonly Muscle[];
}
/** One muscle's exercises on each day, and what the week score needs to know. */
interface Picks {
  days: Pick[][];
  minutes: number[];
  compounds: Lift[][];
  missing: number;
}
type Picker = (muscle: Muscle, sets: number[], main?: boolean) => Picks;

const LARGE_SET = new Set<Muscle>(LARGE);
const ARMS_SET = new Set<Muscle>(ARMS);
const DELTS_SET = new Set<Muscle>(DELTS);
const TORSO_SET = new Set<Muscle>(TORSO);
const THIGHS_SET = new Set<Muscle>(THIGHS);

/** Split a muscle's sets into exercises, distinct within each day. */
function pickExercises(
  profile: Profile,
  muscle: Muscle,
  options: Exercise[],
  counts: number[],
  main: boolean,
  wanted: readonly string[],
): Picks {
  const numDays = counts.length;
  let maxLen = 0;
  const split: number[][] = new Array(numDays);
  for (let d = 0; d < numDays; d++) {
    const sets = counts[d]!;
    if (!sets) {
      split[d] = [];
      continue;
    }
    const size = Math.min(options.length, sets > 8 ? 3 : sets > 4 ? 2 : 1);
    if (size > maxLen) maxLen = size;
    const base = Math.floor(sets / size);
    const rem = sets % size;
    const arr: number[] = new Array(size);
    for (let i = 0; i < size; i++) arr[i] = base + (i < rem ? 1 : 0);
    split[d] = arr;
  }
  const variety = Math.min(
    options.length,
    Math.max(TORSO_SET.has(muscle) ? 4 : 3, maxLen),
  );
  const used = new Uint8Array(variety);
  const days: Pick[][] = new Array(numDays);
  for (let d = 0; d < numDays; d++) days[d] = [];
  // Main lifts for every day first, then the second exercises.
  for (let nth = 0; nth < maxLen; nth++) {
    for (let day = 0; day < numDays; day++) {
      const sets = split[day]![nth];
      if (sets === undefined) continue;
      const dayPicks = days[day]!;
      let bestIdx = -1;
      let bestScore = Infinity;
      for (let i = 0; i < variety; i++) {
        const x = options[i]!;
        let dup = false;
        for (let k = 0; k < dayPicks.length; k++) {
          if (dayPicks[k]!.exercise.id === x.id) {
            dup = true;
            break;
          }
        }
        if (dup) continue;
        const score = used[i]! + (UNLOADED.has(x.id) ? 100 : 0);
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      used[bestIdx]!++;
      dayPicks.push({ exercise: options[bestIdx]!, sets });
    }
  }

  let totalSlots = 0;
  for (let d = 0; d < numDays; d++) totalSlots += days[d]!.length;

  const covers = (p: string) => {
    let n = 0;
    for (let d = 0; d < numDays; d++) {
      const dp = days[d]!;
      for (let k = 0; k < dp.length; k++)
        if (movement(dp[k]!.exercise.id).pattern === p) n++;
    }
    return n;
  };
  // Same sets, but trade a smaller or repeated lift for a missing main one.
  if (main && wanted.length && totalSlots) {
    const beginner = profile.experience === "beginner";
    for (let w = 0; w < wanted.length; w++) {
      const p = wanted[w]!;
      if (covers(p)) continue;
      let lift: Exercise | undefined;
      for (let i = 0; i < options.length; i++) {
        const x = options[i]!;
        if (movement(x.id).pattern === p && !(beginner && SKILLED.has(x.id))) {
          lift = x;
          break;
        }
      }
      if (!lift) continue;
      let spare: Pick | undefined;
      outer: for (let d = numDays - 1; d >= 0; d--) {
        const dp = days[d]!;
        for (let k = dp.length - 1; k >= 0; k--) {
          const s = dp[k]!;
          const now = movement(s.exercise.id).pattern;
          if (!wanted.includes(now) || covers(now) > 1) {
            spare = s;
            break outer;
          }
        }
      }
      if (spare) spare.exercise = lift;
    }
  }

  const compounds: Lift[][] = new Array(numDays);
  const minutes: number[] = new Array(numDays);
  for (let d = 0; d < numDays; d++) {
    const dp = days[d]!;
    const comp: Lift[] = [];
    let mins = 0;
    for (let k = 0; k < dp.length; k++) {
      const x = dp[k]!;
      const id = x.exercise.id;
      const m = TRANSITION + x.sets * setMinutes(id);
      mins += m;
      const mov = movement(id);
      if (mov.role !== "accessory") {
        comp.push({ id, minutes: m, uses: mov.overlaps });
      }
    }
    compounds[d] = comp;
    minutes[d] = mins;
  }
  let missing = 0;
  for (let w = 0; w < wanted.length; w++) if (!covers(wanted[w]!)) missing++;
  return { days, minutes, compounds, missing };
}

/** Exercise choices by muscle and sets. They are the same at every level. */
export type Known = Map<Muscle, Map<number, Picks>>;
/** One digit per day, since no level puts this many sets in a day. */
const DIGIT = 16;

/** The leading digit keeps weeks of different lengths apart. */
function rowKey(sets: number[], main: boolean): number {
  let key = main ? 2 : 1;
  for (let i = 0; i < sets.length; i++) key = key * DIGIT + sets[i]!;
  return key;
}

/** Candidate weeks repeat the same choices, so remember them. */
function picker(profile: Profile, pool: Pool, shared: Known): Picker {
  for (const m of ORDER) if (!shared.has(m)) shared.set(m, new Map());
  const known = Object.fromEntries(shared) as Record<
    Muscle,
    Map<number, Picks>
  >;
  const wantedByMuscle = Object.fromEntries(
    ORDER.map((m) => [
      m,
      (MAIN_PATTERNS[m] ?? []).filter((p) =>
        pool[m].some((x) => pattern(x.id) === p),
      ),
    ]),
  ) as Record<Muscle, string[]>;
  return (muscle, sets, main = false) => {
    const key = rowKey(sets, main);
    const map = known[muscle];
    let found = map.get(key);
    if (!found) {
      found = pickExercises(
        profile,
        muscle,
        pool[muscle],
        sets,
        main,
        wantedByMuscle[muscle],
      );
      map.set(key, found);
    }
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
  /**
   * Muscles each position must keep to, as a template names them. Nothing
   * moves off its day, days never swap, and every position stays offered.
   */
  fixed?: Muscle[][],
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
  const group = (p: "emphasize" | "grow" | "maintain") =>
    withPriority(profile, p).filter((m) => target[m] > 0);
  const focus = group("emphasize");
  const grow = group("grow");
  const maintain = group("maintain");
  const growing = [...focus, ...grow];
  const focusSet = new Set(focus);
  const growSet = new Set(grow);
  const capByMuscle = Object.fromEntries(
    ORDER.map((m) => [
      m,
      Math.min(dayCap(profile), MAX_SLOT_SETS * pool[m].length),
    ]),
  ) as Record<Muscle, number>;
  const cap = (m: Muscle) => capByMuscle[m];
  const desiredByMuscle = Object.fromEntries(
    ORDER.map((m) => [m, desiredDays(profile, target[m], m)]),
  ) as Record<Muscle, number>;
  const knownByMuscle = Object.fromEntries(
    ORDER.map((m) => [m, known.get(m)!]),
  ) as Record<Muscle, Map<number, Picks>>;
  const POW = Array.from({ length: size }, (_, d) => DIGIT ** (size - 1 - d));
  /** Above lean, every growing muscle gets its minimum before extra focus sets. */
  const isLean = levelOf(profile) === "lean";
  const leastByMuscle = Object.fromEntries(
    ORDER.map((m) => [
      m,
      isLean || !growSet.has(m)
        ? 0
        : Math.min(target[m], floorSets(m, profile.experience)),
    ]),
  ) as Record<Muscle, number>;
  const least = (m: Muscle) => leastByMuscle[m];
  const boundByMuscle = Object.fromEntries(
    ORDER.map((m) => [m, lower ? sum(lower.week[m]) : 0]),
  ) as Record<Muscle, number>;
  const bound = (m: Muscle) => boundByMuscle[m];
  const chosen = (week: Week, m: Muscle) =>
    pick(m, week[m], week.main?.includes(m));
  const placed = (week: Week, m: Muscle) => sum(week[m]);

  const works = new WeakMap<Week, number[]>();
  /** Minutes of lifts on each day, without the warm-up. */
  function workOf(week: Week): number[] {
    let found = works.get(week);
    if (!found) {
      found = new Array(size).fill(0);
      for (let i = 0; i < active.length; i++) {
        const { minutes } = chosen(week, active[i]!);
        for (let d = 0; d < size; d++) found[d]! += minutes[d]!;
      }
      works.set(week, found);
    }
    return found;
  }
  /** The same with a new row for one muscle in place of its old one. */
  function workWith(week: Week, m: Muscle, row: number[]): number[] {
    const old = chosen(week, m).minutes;
    const { minutes } = pick(m, row, week.main?.includes(m));
    const base = workOf(week);
    const out: number[] = new Array(size);
    for (let d = 0; d < size; d++) out[d] = base[d]! + minutes[d]! - old[d]!;
    return out;
  }
  function within(work: number[]): boolean {
    for (let d = 0; d < size; d++) {
      const n = work[d]!;
      if (n && n + WARM_UP > limits[d]!) return false;
    }
    return true;
  }
  /** A week with one new row, whose work is already known. */
  function withRow(week: Week, m: Muscle, row: number[], work: number[]): Week {
    const next = { ...week, [m]: row };
    works.set(next, work);
    return next;
  }
  // Same total as dayMinutes, without building the days.
  function lengths(week: Week): number[] {
    const w = workOf(week);
    const out: number[] = new Array(size);
    for (let d = 0; d < size; d++) out[d] = w[d]! ? w[d]! + WARM_UP : 0;
    return out;
  }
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
    const mRow = week[m];
    const left = limit - sum(mRow);
    if (left <= 0) return null;
    const baseWork = workOf(week);
    const room: number[] = new Array(size);
    for (let d = 0; d < size; d++)
      room[d] = limits[d]! - (baseWork[d]! ? baseWork[d]! + WARM_UP : 0);
    const allowMap = allowedIn(layout);
    const allowedM = allowMap[m];
    const mCap = capByMuscle[m];
    const open: number[] = [];
    const grown: number[] = [];
    let cappedCount = 0;
    for (let i = 0; i < allowedM.length; i++) {
      const d = allowedM[i]!;
      const cur = mRow[d]!;
      if (!cur) open.push(d);
      else if (cur < mCap) grown.push(d);
      else cappedCount++;
    }
    if (open.length > 1) {
      const dist: number[] = new Array(size);
      for (let i = 0; i < open.length; i++) {
        const day = open[i]!;
        let minD = 7;
        for (let other = 0; other < size; other++) {
          if (!mRow[other]) continue;
          let g: number;
          if (schedule && !span) {
            const a = schedule[day]!.weekday;
            const b = schedule[other]!.weekday;
            const d1 = daysBetween(a, b);
            const d2 = daysBetween(b, a);
            g = d1 < d2 ? d1 : d2;
          } else {
            const diff = Math.abs(day - other);
            const wrap = span - diff;
            g = diff < wrap ? diff : wrap;
          }
          if (g < minD) minD = g;
        }
        dist[day] = minD;
      }
      open.sort((a, b) => dist[b]! - dist[a]! || room[b]! - room[a]!);
    }
    if (grown.length > 1) {
      grown.sort((a, b) => mRow[a]! - mRow[b]! || room[b]! - room[a]!);
    }
    // A new exposure is worth at least two sets unless only one was asked for.
    const opening = left >= 2 ? 2 : target[m] === 1 ? 1 : 0;
    const moves: [number, number][] = [];
    const openFirst = grown.length + cappedCount < desiredByMuscle[m];
    if (openFirst) {
      if (opening)
        for (let i = 0; i < open.length; i++) moves.push([open[i]!, opening]);
      for (let i = 0; i < grown.length; i++) moves.push([grown[i]!, 1]);
    } else {
      for (let i = 0; i < grown.length; i++) moves.push([grown[i]!, 1]);
      if (opening)
        for (let i = 0; i < open.length; i++) moves.push([open[i]!, opening]);
    }
    const oldMMin = chosen(week, m).minutes;
    const mMain = !!week.main?.includes(m);
    const added: { day: number; row: number[]; total: number[] }[] = [];
    for (let i = 0; i < moves.length; i++) {
      const [day, sets] = moves[i]!;
      const row = mRow.slice();
      row[day]! += sets;
      const nextMin = pick(m, row, mMain).minutes;
      const total: number[] = new Array(size);
      let ok = true;
      for (let d = 0; d < size; d++) {
        const n = baseWork[d]! + nextMin[d]! - oldMMin[d]!;
        total[d] = n;
        if (n && n + WARM_UP > limits[d]!) ok = false;
      }
      if (ok) return withRow(week, m, row, total);
      added.push({ day, row, total });
    }
    // Nothing fits directly, so see whether moving one other muscle helps.
    for (let i = 0; i < added.length; i++) {
      const { day, row, total } = added[i]!;
      for (let oi = 0; oi < active.length; oi++) {
        const other = active[oi]!;
        if (other === m) continue;
        const otherRow = week[other];
        const here = otherRow[day]!;
        if (!here) continue;
        const old = chosen(week, other).minutes;
        // Even without this muscle the day would be too long.
        if (total[day]! - old[day]! + WARM_UP > limits[day]!) continue;
        const main = !!week.main?.includes(other);
        const key = rowKey(otherRow, main);
        const otherCap = capByMuscle[other];
        const otherMap = knownByMuscle[other];
        const otherAllowed = allowMap[other];
        const powDay = POW[day]!;
        for (let ti = 0; ti < otherAllowed.length; ti++) {
          const to = otherAllowed[ti]!;
          if (to === day) continue;
          const there = otherRow[to]!;
          const shift = there ? (here > 2 ? 1 : 0) : here;
          if (!shift || there + shift > otherCap) continue;
          // This runs most often, so look the new row up before building it.
          let next = otherMap.get(key - shift * powDay + shift * POW[to]!);
          let movedOther: number[] | undefined;
          if (!next) {
            movedOther = otherRow.slice();
            movedOther[day]! -= shift;
            movedOther[to]! += shift;
            next = pick(other, movedOther, main);
          }
          const nextMin = next.minutes;
          let fine = true;
          for (let d = 0; d < size; d++) {
            const n = total[d]! + nextMin[d]! - old[d]!;
            if (n && n + WARM_UP > limits[d]!) {
              fine = false;
              break;
            }
          }
          if (fine) {
            if (!movedOther) {
              movedOther = otherRow.slice();
              movedOther[day]! -= shift;
              movedOther[to]! += shift;
            }
            return {
              ...week,
              [m]: row,
              [other]: movedOther,
            };
          }
        }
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

  function usedDays(week: Week): number[] {
    const out: number[] = [];
    for (let i = 0; i < size; i++) {
      for (let j = 0; j < active.length; j++) {
        if (week[active[j]!]![i]) {
          out.push(i);
          break;
        }
      }
    }
    return out;
  }

  function rate(week: Week): number[] {
    const numActive = active.length;
    const picks: Picks[] = new Array(numActive);
    const placedByIdx: number[] = new Array(numActive);
    const lifts: Lift[][] = new Array(size);
    const slots: number[] = new Array(size).fill(0);
    for (let d = 0; d < size; d++) lifts[d] = [];

    let minPenalty = 0;
    let absent = 0;
    let crowding = 0;
    for (let i = 0; i < numActive; i++) {
      const m = active[i]!;
      const row = week[m];
      const p = chosen(week, m);
      picks[i] = p;
      const tot = sum(row);
      placedByIdx[i] = tot;
      absent += p.missing;
      const b = boundByMuscle[m] - tot;
      if (b > 0) minPenalty += 1000 * b;
      const l = leastByMuscle[m] - tot;
      if (l > 0) minPenalty += l;
      for (let d = 0; d < size; d++) {
        slots[d]! += p.days[d]!.length;
        const comps = p.compounds[d]!;
        if (comps.length) {
          const ld = lifts[d]!;
          for (let c = 0; c < comps.length; c++) ld.push(comps[c]!);
        }
        if (schedule) {
          const over = row[d]! - 6;
          if (over > 0) crowding += over;
        }
      }
    }

    const minutes = lengths(week);
    const used = usedDays(week);

    let focusShort = 0;
    for (let i = 0; i < focus.length; i++) {
      const m = focus[i]!;
      const t = target[m];
      const gap = 1 - sum(week[m]) / t;
      focusShort += t * gap * gap;
    }

    let growShort = 0;
    let untrained = 0;
    for (let i = 0; i < grow.length; i++) {
      const m = grow[i]!;
      const pl = sum(week[m]);
      growShort += target[m] - pl;
      if (!pl) untrained++;
    }

    let maintainShort = 0;
    for (let i = 0; i < maintain.length; i++) {
      const m = maintain[i]!;
      maintainShort += target[m] - sum(week[m]);
    }

    let infrequent = 0;
    for (let i = 0; i < growing.length; i++) {
      const m = growing[i]!;
      const desired = desiredByMuscle[m];
      const wanted = Math.min(size, schedule ? Math.min(2, desired) : desired);
      const row = week[m];
      let freq = 0;
      for (let d = 0; d < size; d++) if (row[d]) freq++;
      if (wanted > freq) infrequent += wanted - freq;
    }

    let recovery = 0;
    if (schedule) {
      const pairs = neighbours(schedule, used);
      for (let p = 0; p < pairs.length; p++) {
        const [today, tomorrow] = pairs[p]!;
        const tomLifts = lifts[tomorrow]!;
        for (let i = 0; i < numActive; i++) {
          const m = active[i]!;
          if (!week[m][today]) continue;
          const isLarge = LARGE_SET.has(m);
          const weight =
            focusSet.has(m) || isLarge
              ? 3
              : ARMS_SET.has(m) || DELTS_SET.has(m)
                ? 2
                : 1;
          if (week[m][tomorrow]) recovery += weight;
          if (!isLarge) {
            for (let c = 0; c < tomLifts.length; c++) {
              if (tomLifts[c]!.uses.includes(m)) {
                recovery += 1;
                break;
              }
            }
          }
        }
      }
    } else if (used.length > 2) {
      const ul = used.length;
      for (let i = 0; i < ul; i++) {
        const day = used[i]!;
        const nextDay = used[(i + 1) % ul]!;
        for (let k = 0; k < LARGE.length; k++) {
          const row = week[LARGE[k]!];
          if (row[day] && row[nextDay]) recovery++;
        }
      }
    }

    // How long the first focus lift waits for the main lifts it must follow.
    let waitSum = 0;
    let waitCount = 0;
    for (let fi = 0; fi < focus.length; fi++) {
      const m = focus[fi]!;
      const { days, compounds } = chosen(week, m);
      for (let i = 0; i < size; i++) {
        const day = days[i]!;
        if (!day.length) continue;
        waitCount++;
        const ld = lifts[i]!;
        if (compounds[i]!.length || !ld.length) continue;
        const id = day[0]!.exercise.id;
        let beforeSum = 0;
        let hasBefore = false;
        let minLift = Infinity;
        for (let c = 0; c < ld.length; c++) {
          const x = ld[c]!;
          if (x.minutes < minLift) minLift = x.minutes;
          if (mustPrecede(x.id, id)) {
            beforeSum += x.minutes;
            hasBefore = true;
          }
        }
        waitSum += hasBefore ? beforeSum : minLift;
      }
    }

    // A recognisable split, or an odd day that mixes halves, is easier to follow.
    let full = true;
    let mixed = 0;
    let shortDays = 0;
    let noOpener = 0;
    let tightDays = 0;
    let anyTight = false;
    for (let u = 0; u < used.length; u++) {
      const i = used[u]!;
      const minI = minutes[i]!;
      const limI = limits[i]!;
      if (minI < Math.min(15, limI / 2)) shortDays++;
      if (!lifts[i]!.length) noOpener++;
      if (schedule) {
        if (minI + slots[i]! > limI) tightDays++;
      } else if (limI - minI < 5) {
        anyTight = true;
      }

      let torsoAll = false;
      let torsoNonFocus = false;
      for (let k = 0; k < TORSO.length; k++) {
        const m = TORSO[k]!;
        if (week[m][i]) {
          torsoAll = true;
          if (!focusSet.has(m)) torsoNonFocus = true;
        }
      }
      let thighsAll = false;
      let thighsNonFocus = false;
      for (let k = 0; k < THIGHS.length; k++) {
        const m = THIGHS[k]!;
        if (week[m][i]) {
          thighsAll = true;
          if (!focusSet.has(m)) thighsNonFocus = true;
        }
      }
      if (!torsoAll || !thighsAll) full = false;
      if (torsoNonFocus && thighsNonFocus) mixed++;
    }

    let totalSlots = 0;
    if (schedule) for (let d = 0; d < size; d++) totalSlots += slots[d]!;

    return [
      minPenalty,
      focusShort,
      growShort + 2 * (absent + untrained),
      maintainShort,
      absent,
      infrequent,
      shortDays,
      growing.length ? size - used.length : used.length,
      recovery,
      crowding,
      full ? Number(used.length > 3) : mixed <= used.length % 2 ? 0 : mixed,
      noOpener,
      waitCount ? Math.round(waitSum / waitCount) : 0,
      totalSlots,
      schedule ? tightDays : anyTight ? 1 : 0,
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
        const days =
          fixed || LARGE.includes(m)
            ? training.filter((d) => layout[d].includes(m))
            : training;
        for (const row of spreads(week, days, m)) {
          const work = workWith(week, m, row);
          if (within(work)) consider(withRow(week, m, row, work));
        }
      }
      for (const [a, b] of fixed ? [] : combinations(training, 2)) {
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
    if (!fixed && active.some((m) => placed(week, m) < target[m])) {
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
    if (fixed) {
      yield fill(fixed, dates ? 0 : size, 0);
      return;
    }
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
        fixed ?? limits.map(() => active),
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
        const full = fixed ?? limits.map(() => active);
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
