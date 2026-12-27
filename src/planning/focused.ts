import type { Day, Exercise, Muscle, Profile, TrainingDay } from "../model";
import {
  isCompound,
  isMain,
  mustPrecede,
  overlaps,
  pattern,
} from "../movements";
import { neighbours } from "./calendar";
import { dayCap, floorSets, levelOf } from "./levels";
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
  TRANSITION,
  UNLOADED,
  WARM_UP,
  eligibleExercises,
  muscleOf,
  dayMinutes,
  setMinutes,
  settlesForDay,
  sum,
  targetSets,
  withPriority,
} from "./dose";

// Focused days: each workout has one job. Push, pull and legs come first, then
// extra days that repeat the priorities. Every weight below is an editable
// Formline preference for tidy workouts, not a training finding.

/** More direct muscles than this makes a day a mix, so it needs a good reason. */
export const FOCUSED_DAY_MUSCLES = 4;
const MOST_MUSCLES = 5;
const MOST_MUSCLES_SHORT_WEEK = 6;
/** A small muscle's single exercise is best kept to about this many sets. */
const TIDY_SETS = 4;

// --- Exercises -------------------------------------------------------------

/** Complementary movements per workout. Later workouts rotate through these. */
const RECIPES: Partial<Record<Muscle, string[][]>> = {
  chest: [
    ["incline", "horizontal_push", "fly"],
    ["horizontal_push", "fly", "incline"],
  ],
  back: [
    ["vertical_pull", "row", "shoulder_extension"],
    ["row", "vertical_pull", "shoulder_extension"],
  ],
  quads: [["squat", "knee_extension"]],
  hamstrings: [
    ["hinge", "knee_flexion"],
    ["knee_flexion", "hinge"],
  ],
  glutes: [
    ["hip_extension", "split_squat"],
    ["split_squat", "hip_extension"],
  ],
  triceps: [["elbow_extension", "dip", "horizontal_push"]],
};
/** Sets in one workout that justify a second, then a third exercise. */
const SECOND: Partial<Record<Muscle, number>> = {
  chest: 4,
  back: 4,
  hamstrings: 4,
  quads: 5,
  glutes: 5,
  triceps: 5,
};
const THIRD: Partial<Record<Muscle, number>> = {
  chest: 7,
  // Only the higher volume levels put this much in one day.
  back: 10,
  quads: 10,
  hamstrings: 10,
  glutes: 10,
  triceps: 10,
};
/**
 * One lateral raise, curl or calf raise a day. Above lean, a day may take a
 * second one, but only when MAX_SLOT_SETS on every day that suits the muscle
 * cannot hold its week. DOUBLED is what that costs against other weeks. Push
 * days never take a second raise, because it would crowd out the chest.
 */
const DOUBLES: Muscle[] = ["side_delts", "biceps", "calves"];
const DOUBLED = 15;
/** Added to each missing set, so it outweighs another set for a focus. */
const BELOW_FLOOR = 60;
/** Added to each set a lower volume level already found room for. */
const BELOW_LOWER = 10_000;
/**
 * Sets above what one full day holds, squared, when a second day is an option.
 * One set is not worth another day. Four are.
 */
const PAST_ONE_DAY = 4;
/** Scores closer than this are the same score. */
const TIE = 1e-9;
/** Sets of themes worth working out in full. */
const SHORTLIST = 10;
/** Heavy presses a day may have before triceps open with another one. */
const MOST_PRESSES = 3;
/** Above lean, pulls should still bring curls along, and presses triceps. */
const WITHOUT_ARMS = 12;
const TORSO_DAY = 8;
/** Both in one day costs more than a set or two left out. */
const CHEST_AND_BACK = 40;
const PAIRS: Record<string, [big: Muscle, arm: Muscle]> = {
  pull: ["back", "biceps"],
  push: ["chest", "triceps"],
};

const kindOf = (id: string) =>
  id.startsWith("incline-") && pattern(id) === "horizontal_push"
    ? "incline"
    : pattern(id);

interface Pick {
  exercise: Exercise;
  sets: number;
}

/** A muscle's exercises for its nth workout of the week, main lift first. */
function choose(
  profile: Profile,
  options: Exercise[],
  muscle: Muscle,
  sets: number,
  nth: number,
): Pick[] {
  if (!sets || !options.length) return [];
  // Hard-to-load moves only join when loaded ones cannot hold the sets.
  const loaded = options.filter((x) => !UNLOADED.has(x.id));
  const spill = loaded.length * MAX_SLOT_SETS < sets;
  if (loaded.length && !spill) options = loaded;
  // One split squat day a week is enough while another glute lift can follow.
  if (muscle === "glutes" && nth) {
    const others = options.filter((x) => pattern(x.id) !== "split_squat");
    if (
      others.some((x) => !UNLOADED.has(x.id)) &&
      others.length * MAX_SLOT_SETS >= sets
    )
      options = others;
  }
  const wanted =
    sets >= (THIRD[muscle] ?? Infinity)
      ? 3
      : sets >= (SECOND[muscle] ?? Infinity)
        ? 2
        : DOUBLES.includes(muscle) && sets > MAX_SLOT_SETS
          ? 2
          : 1;
  const count = Math.min(wanted, options.length);
  const recipes = RECIPES[muscle] ?? [[]];
  const recipe = recipes[nth % recipes.length];
  const kinds = [
    ...new Set([...recipe, ...options.map((x) => kindOf(x.id))]),
  ].filter((kind) => options.some((x) => kindOf(x.id) === kind));
  const used: Exercise[] = [];
  for (let i = 0; i < count; i++) {
    const left = options.filter((x) => !used.includes(x));
    // A new movement first. Triceps extensions repeat before a second press,
    // and lateral raises before an upright row.
    const kind =
      (muscle === "triceps" || DOUBLES.includes(muscle)
        ? kinds.find((k) => left.some((x) => kindOf(x.id) === k))
        : kinds.find((k) => !used.some((x) => kindOf(x.id) === k))) ??
      kindOf(left[0].id);
    let same = left.filter((x) => kindOf(x.id) === kind);
    if (!same.length) same = left;
    // Rotate only among equally practical choices.
    for (const awkward of [
      (x: Exercise) => UNLOADED.has(x.id),
      (x: Exercise) => profile.experience === "beginner" && SKILLED.has(x.id),
      (x: Exercise) => x.isUnilateral,
    ])
      if (same.some((x) => !awkward(x))) same = same.filter((x) => !awkward(x));
    // With two recipes, a third workout should not copy the first.
    const turn = recipes.length > 1 ? nth + Math.floor(nth / 2) : nth;
    used.push(same[turn % Math.min(2, same.length)]);
  }
  const picks = used.map((exercise, i) => ({
    exercise,
    sets: Math.floor(sets / count) + (i < sets % count ? 1 : 0),
  }));
  // When both are needed, the loaded lift keeps as many sets as it can.
  const heavy = picks.find((x) => !UNLOADED.has(x.exercise.id));
  const light = picks.find((x) => UNLOADED.has(x.exercise.id));
  if (heavy && light) {
    const moved = Math.max(
      0,
      Math.min(MAX_SLOT_SETS - heavy.sets, light.sets - 2),
    );
    heavy.sets += moved;
    light.sets -= moved;
  }
  return picks;
}

// --- Days ------------------------------------------------------------------

/** What a day accepts, and how much each muscle disturbs its theme. */
interface Theme {
  id: string;
  cost: Partial<Record<Muscle, number>>;
  isCore: boolean;
  isTorso: boolean;
  isNarrow: boolean;
  pair: readonly [big: Muscle, arm: Muscle] | undefined;
}
/** Overflow is for sets that fit nowhere better. */
const OVERFLOW = 12;
/**
 * Arms and shoulders join a leg day last. Missing a few sets is better, or only
 * about two in a short week, which has no other day to give them.
 */
const ON_LEGS = 120;
const ON_LEGS_SHORT_WEEK = 55;
const FOCUS_ON_LEGS = 200;

function themes(profile: Profile, active: Muscle[]) {
  const focus = withPriority(profile, "emphasize").filter((m) =>
    active.includes(m),
  );
  const theme = (
    id: string,
    home: Muscle[],
    guests: Partial<Record<Muscle, number>> = {},
  ): Theme => ({
    id,
    cost: Object.fromEntries(
      active.flatMap((m) =>
        home.includes(m)
          ? [[m, 0]]
          : guests[m] !== undefined
            ? [[m, guests[m]]]
            : [],
      ),
    ),
    isCore: core.has(id),
    isTorso: id === "torso",
    isNarrow: id === "focus" || id === "arms" || id === "torso",
    pair: PAIRS[id],
  });
  /** A focus may visit another day. Other small muscles only overflow. */
  const visit = (visitors: Muscle[], cost: number) =>
    Object.fromEntries(
      visitors.map((m) => [m, focus.includes(m) ? cost : OVERFLOW]),
    );
  const small: Muscle[] = [...ARMS, ...DELTS, "traps"];
  const upper = [...new Set([...PUSH, ...PULL])];
  const onLegs = profile.days <= 3 ? ON_LEGS_SHORT_WEEK : ON_LEGS;
  const legGuests = {
    ...Object.fromEntries(
      small.map((m) => [m, focus.includes(m) ? FOCUS_ON_LEGS : onLegs]),
    ),
    abs: 0,
  };
  return {
    // Never curls or calves on push, and never triceps on pull.
    push: theme("push", PUSH, { abs: 2 }),
    pull: theme("pull", PULL, {
      ...visit(["side_delts"], 2),
      ...visit(["calves"], 9),
      abs: 1,
    }),
    legs: theme("legs", LEGS, legGuests),
    upper: theme("upper", upper, { abs: 1 }),
    arms: theme("arms", ["biceps", "triceps", ...DELTS], {
      forearms: 1,
      traps: 1,
      abs: 1,
      ...visit(["calves"], 2),
    }),
    torso: theme("torso", ["chest", "back"], {
      biceps: 3,
      triceps: 3,
      side_delts: 3,
      rear_delts: 3,
      abs: 2,
    }),
    // A priorities day takes a little arm or shoulder work to round it out.
    focus: theme(
      "focus",
      focus,
      focus.some((m) => THIGHS.includes(m))
        ? { calves: 1, abs: 1 }
        : { biceps: 3, triceps: 3, side_delts: 3, rear_delts: 3, abs: 2 },
    ),
    any: theme("any", [...ORDER]),
  };
}

const combinations = <T>(items: T[], size: number): T[][] =>
  !size
    ? [[]]
    : items.flatMap((item, i) =>
        combinations(items.slice(i + 1), size - 1).map((x) => [item, ...x]),
      );

const chosenDays = /*#__PURE__*/ new Map<number, number[][]>();
/** Combinations of up to six day positions, remembered. */
function choices(days: number[], size: number): number[][] {
  let key = size;
  for (const d of days) key += 8 << d;
  let found = chosenDays.get(key);
  if (!found) chosenDays.set(key, (found = combinations(days, size)));
  return found;
}

/** Sets of day themes for a week, most familiar first. */
function templates(
  profile: Profile,
  active: Muscle[],
  size: number,
): Theme[][] {
  const all = themes(profile, active);
  if (size === 1) return [[all.any]];
  const useful = (t: Theme) => Object.values(t.cost).includes(0);
  const main = [all.push, all.pull, all.legs].filter(useful);
  if (main.length > size) return [[all.upper, all.legs]];
  const extras = [
    all.focus,
    all.arms,
    all.push,
    all.pull,
    all.legs,
    ...(main.includes(all.push) && main.includes(all.pull) ? [all.torso] : []),
  ].filter(useful);
  const result: Theme[][] = [];
  for (let count = size; count >= main.length; count--)
    result.push(
      ...combinations(extras, Math.min(extras.length, count - main.length)).map(
        (x) => [...main, ...x],
      ),
    );
  return result;
}

const LARGE_SET = /*#__PURE__*/ new Set<Muscle>(LARGE);

/** Every way to put themes on dates, in a stable and familiar order. */
function placements(themes: Theme[], size: number): (Theme | null)[][] {
  const result: (Theme | null)[][] = [];
  const used = new Uint8Array(themes.length);
  const done: (Theme | null)[] = new Array(size);
  const go = (at: number, leftCount: number) => {
    if (at === size) {
      result.push(done.slice());
      return;
    }
    for (let i = 0; i < themes.length; i++) {
      if (used[i]) continue;
      const theme = themes[i]!;
      let dup = false;
      for (let j = 0; j < i; j++) {
        if (!used[j] && themes[j]!.id === theme.id) {
          dup = true;
          break;
        }
      }
      if (dup) continue;
      used[i] = 1;
      done[at] = theme;
      go(at + 1, leftCount - 1);
      used[i] = 0;
    }
    if (size - at > leftCount) {
      done[at] = null;
      go(at + 1, leftCount);
    }
  };
  go(0, themes.length);
  return result;
}

// --- Weeks -----------------------------------------------------------------

type Week = Record<Muscle, number[]>;
type Themes = (Theme | null)[];
interface Load {
  count: number[];
  minutes: number[];
}
/** The finished week on the dates offered, for the next level to build on. */
export interface FocusedWeek {
  days: Day[];
  used: number[];
  week?: Week;
  layout?: Themes;
}
const core = new Set(["push", "pull", "legs", "upper"]);

export function focusedWeek(
  profile: Profile,
  schedule: TrainingDay[] | undefined,
  /** A lower level's week. No muscle may end with fewer sets than it has. */
  lower?: FocusedWeek,
): FocusedWeek {
  const size = profile.days;
  const limits = Array.from(
    { length: size },
    (_, i) => schedule?.[i].minutes ?? profile.minutes,
  );
  const pool = Object.fromEntries(
    ORDER.map((m) => [m, eligibleExercises(profile, m)]),
  ) as Record<Muscle, Exercise[]>;
  // Hammer and reverse curls are curls too, so they never join biceps work.
  const wrists = pool.forearms.filter((x) => pattern(x.id) !== "elbow_flexion");
  if (wrists.length) pool.forearms = wrists;
  const curlClash = !wrists.length;

  const target = Object.fromEntries(
    ORDER.map((m) => [m, pool[m].length ? targetSets(profile, m) : 0]),
  ) as Record<Muscle, number>;
  const active = ORDER.filter((m) => target[m] > 0);
  if (!active.length) return { days: [], used: [] };
  const group = (p: "emphasize" | "grow" | "maintain") =>
    withPriority(profile, p).filter((m) => target[m] > 0);
  const focus = group("emphasize");
  const focusSet = new Set(focus);
  const grow = group("grow");
  const maintain = group("maintain");
  const growing = focus.length + grow.length > 0;
  const evalOrder = [...focus, ...grow, ...maintain];

  const cap = (m: Muscle) =>
    Math.min(
      SECOND[m] || (levelOf(profile) !== "lean" && DOUBLES.includes(m))
        ? dayCap(profile)
        : MAX_SLOT_SETS,
      MAX_SLOT_SETS * pool[m].length,
    );
  // Longest version of n sets, so any rotation is sure to fit the day.
  const cost = Object.fromEntries(
    active.map((m) => [
      m,
      Array.from({ length: cap(m) + 1 }, (_, n) =>
        Math.max(
          0,
          ...Array.from({ length: size }, (_, nth) =>
            sum(
              choose(profile, pool[m], m, n, nth).map(
                (x) => TRANSITION + x.sets * setMinutes(x.exercise.id),
              ),
            ),
          ),
        ),
      ),
    ]),
  ) as Record<Muscle, number[]>;
  const crowded = size <= 2 ? MOST_MUSCLES_SHORT_WEEK : MOST_MUSCLES;

  const lean = levelOf(profile) === "lean";
  const least = (m: Muscle) =>
    lean ? 0 : Math.min(target[m], floorSets(m, profile.experience));
  const bound = (m: Muscle) => (lower?.week ? sum(lower.week[m]) : 0);

  /** Ways a muscle can fall short, worked out once because rate runs often. */
  const facts = active.map((m) => {
    const isFocus = focus.includes(m);
    const isGrow = grow.includes(m);
    return {
      m,
      goal: target[m],
      // Squared, so two muscles share a shortfall before one takes it all.
      square: isFocus ? 60 / target[m] : isGrow ? 7 / target[m] : 0,
      each: isFocus ? 30 : isGrow ? 20 : 10,
      untrained: isFocus ? 0 : isGrow ? (LARGE.includes(m) ? 180 : 40) : 25,
      often: isFocus ? 3 : 1.5,
      wanted: isFocus
        ? Math.min(size, 4, Math.max(2, Math.ceil(target[m] / TIDY_SETS)))
        : isGrow && target[m] >= 6
          ? 2
          : 1,
      small: !SECOND[m],
      // Above lean, extra focus sets wait until the others have their minimum.
      least: isGrow ? least(m) : 0,
      bound: bound(m),
      // Lean weeks are small enough to look for a second day first.
      oneDay:
        !lean && settlesForDay(profile, m)
          ? Math.min(target[m], dayCap(profile))
          : target[m],
      minutes: cost[m],
    };
  });
  type Fact = (typeof facts)[number];
  const factOf: Partial<Record<Muscle, Fact>> = Object.fromEntries(
    facts.map((x) => [x.m, x]),
  );

  // The week's score is a sum over muscles and over days, so moving one muscle
  // only needs its own terms and the days it touches.

  /** How far one muscle is from its goal, in sets and in days. */
  function rateMuscle(fact: Fact, done: number, exposures: number): number {
    const { goal, square, each, untrained, often, wanted, least } = fact;
    let bad = 0;
    const enough = exposures === 1 ? fact.oneDay : goal;
    const gap = enough - done;
    if (gap > 0) bad += each * gap + square * gap * gap;
    if (enough < goal) bad += PAST_ONE_DAY * (goal - enough) ** 2;
    if (done < least) bad += BELOW_FLOOR * (least - done);
    if (done < fact.bound) bad += BELOW_LOWER * (fact.bound - done);
    if (!done) bad += untrained;
    if (exposures < wanted) bad += often * (wanted - exposures);
    return bad;
  }

  /** What n sets of one muscle do to a day's theme. */
  function rateVisit({ m, small }: Fact, theme: Theme | null, n: number) {
    if (!n) return 0;
    let bad = theme?.cost[m] ?? 0;
    if (small && n > TIDY_SETS) bad += n - TIDY_SETS;
    if (small && n > MAX_SLOT_SETS) bad += DOUBLED;
    return bad;
  }

  /** A day as a whole: how many muscles, and how long. */
  function rateDay(
    theme: Theme | null,
    room: number,
    count: number,
    minutes: number,
    week: Week,
    d: number,
    overrideM?: Muscle,
    overrideN?: number,
  ): number {
    // Growth uses the days on offer. Maintenance gives them back.
    if (!count) return growing ? 8 : 0;
    let bad = growing ? 0 : 8;
    // Above lean, chest and back together is a weaker theme than another push or pull.
    if (!lean && theme) {
      if (theme.isTorso) {
        const chest = overrideM === "chest" ? overrideN! : week.chest[d]!;
        const back = overrideM === "back" ? overrideN! : week.back[d]!;
        bad += chest && back ? CHEST_AND_BACK : TORSO_DAY;
      }
      const pair = theme.pair;
      if (pair && target[pair[1]]) {
        const big = overrideM === pair[0] ? overrideN! : week[pair[0]][d]!;
        const arm = overrideM === pair[1] ? overrideN! : week[pair[1]][d]!;
        if (big && !arm) bad += WITHOUT_ARMS;
      }
    }
    if (count > FOCUSED_DAY_MUSCLES) bad += 15 * (count - FOCUSED_DAY_MUSCLES);
    if (theme?.isNarrow && count > 3) bad += 5 * (count - 3);
    const floor = room < 25 ? room : 25;
    if (minutes < floor) bad += (floor - minutes) * 0.4;
    return bad + minutes * minutes * 0.004;
  }

  function rate(week: Week, layout: Themes, room: number[]): number {
    let bad = 0;
    for (let i = 0; i < facts.length; i++) {
      const fact = facts[i]!;
      const row = week[fact.m];
      let tot = 0;
      let exp = 0;
      for (let d = 0; d < size; d++) {
        const n = row[d]!;
        if (n) {
          tot += n;
          exp++;
        }
      }
      bad += rateMuscle(fact, tot, exp);
    }
    for (let d = 0; d < layout.length; d++) {
      const theme = layout[d]!;
      let count = 0;
      let minutes = WARM_UP;
      for (let i = 0; i < facts.length; i++) {
        const fact = facts[i]!;
        const n = week[fact.m][d]!;
        if (!n) continue;
        count++;
        minutes += fact.minutes[n]!;
        bad += rateVisit(fact, theme, n);
      }
      bad += rateDay(theme, room[d]!, count, minutes, week, d);
    }
    return bad;
  }

  const settleSets = new Int32Array(4);
  const settleMost = new Int32Array(size);
  const settleWithoutCount = new Int32Array(size);
  const settleWithoutMin = new Float64Array(size);
  const settleWithoutScore = new Float64Array(size);
  const settleOpen: number[] = [];

  /** The best days for one muscle while everything else stays put. Returns the chosen row. */
  function settleRow(
    week: Week,
    m: Muscle,
    goal: number,
    layout: Themes,
    room: number[],
    /** Muscles and minutes on each day already, this muscle included. */
    load: Load,
  ): number[] {
    const fact = factOf[m]!;
    const len = layout.length;
    // Legs only take arms and shoulders as a last resort, so they do not count
    // as a day that could hold a curl or a raise.
    let hostsCount = 0;
    for (let d = 0; d < len; d++) {
      if ((layout[d]?.cost[m] ?? ON_LEGS) < ON_LEGS_SHORT_WEEK) hostsCount++;
    }
    const mCap = cap(m);
    const daily =
      DOUBLES.includes(m) && target[m] <= MAX_SLOT_SETS * hostsCount
        ? Math.min(mCap, MAX_SLOT_SETS)
        : mCap;
    const gains: number[][] = new Array(len);
    const dayScore = (d: number, n: number) =>
      rateVisit(fact, layout[d]!, n) +
      rateDay(
        layout[d]!,
        room[d]!,
        settleWithoutCount[d]! + (n ? 1 : 0),
        settleWithoutMin[d]! + (n ? fact.minutes[n]! : 0),
        week,
        d,
        m,
        n,
      );
    const gain = (d: number, n: number) => {
      if (!n) return 0;
      const g = gains[d]!;
      let v = g[n];
      if (v === undefined) g[n] = v = dayScore(d, n) - settleWithoutScore[d]!;
      return v;
    };
    const opening = Math.min(2, target[m]);
    settleOpen.length = 0;
    const mRow = week[m];
    const fMin = fact.minutes;
    for (let d = 0; d < len; d++) {
      const theme = layout[d]!;
      const own = mRow[d]!;
      const count = load.count[d]! - (own ? 1 : 0);
      const minutes = load.minutes[d]! - (own ? fMin[own]! : 0);
      settleWithoutCount[d] = count;
      settleWithoutMin[d] = minutes;
      settleWithoutScore[d] = dayScore(d, 0);
      gains[d] = [];
      let n = daily;
      if (!theme || theme.cost[m] === undefined || count >= crowded) n = 0;
      else if (
        curlClash &&
        ((m === "biceps" && week.forearms[d]) ||
          (m === "forearms" && week.biceps[d]))
      )
        n = 0;
      if (m === "side_delts" && theme?.id === "push" && n > MAX_SLOT_SETS)
        n = MAX_SLOT_SETS;
      const avail = room[d]! - minutes;
      while (n && fMin[n]! > avail) n--;
      settleMost[d] = n;
      if (n >= opening) settleOpen.push(d);
    }
    let best: number[] | null = null;
    let score = rateMuscle(fact, 0, 0);
    if (lower) {
      // Building on a lower level never gives back sets that already fit.
      let tot = 0;
      let exp = 0;
      for (let d = 0; d < len; d++) {
        const n = mRow[d]!;
        if (n) {
          tot += n;
          exp++;
        }
      }
      let now = rateMuscle(fact, tot, exp);
      for (let d = 0; d < len; d++) now += gain(d, mRow[d]!);
      if (now < score - TIE) {
        best = mRow;
        score = now;
      }
    }
    const maxCount = Math.min(4, settleOpen.length);
    for (let count = 1; count <= maxCount; count++) {
      if (count * opening > goal) break;
      const comb = choices(settleOpen, count);
      const share = Math.floor(goal / count);
      const rem = goal % count;
      for (let ci = 0; ci < comb.length; ci++) {
        const on = comb[ci]!;
        // Deal the sets out evenly, up to what each day can take.
        let even = true;
        for (let i = 0; i < count; i++) {
          const s = share + (i < rem ? 1 : 0);
          settleSets[i] = s;
          if (s > settleMost[on[i]!]!) even = false;
        }
        let done = goal;
        if (!even) {
          for (let i = 0; i < count; i++) settleSets[i] = opening;
          done = count * opening;
        }
        for (; done < goal; done++) {
          let least = -1;
          for (let i = 0; i < count; i++) {
            const si = settleSets[i]!;
            if (
              si < settleMost[on[i]!]! &&
              (least < 0 || si < settleSets[least]!)
            )
              least = i;
          }
          if (least < 0) break;
          settleSets[least]!++;
        }
        let found = rateMuscle(fact, done, count);
        for (let i = 0; i < count; i++) found += gain(on[i]!, settleSets[i]!);
        if (found >= score - TIE) continue;
        score = found;
        if (!best || best === mRow) best = new Array(len).fill(0);
        else best.fill(0);
        for (let i = 0; i < count; i++) best[on[i]!] = settleSets[i]!;
      }
    }
    return best ?? new Array(len).fill(0);
  }

  /**
   * Several starting points, because one muscle moving at a time can get stuck:
   * the focus first, a share for everyone first, or a little of each day's
   * main muscle before the focus takes the rest. Above lean, also everyone's
   * minimum before the focus, or what a lower level already held.
   */
  function fill(layout: Themes, room: number[], starts = Infinity) {
    const rest = [...grow, ...maintain];
    const share = (muscles: Muscle[], part: number) =>
      muscles.map((m) => [m, Math.ceil(target[m] * part)] as const);
    const anchors = active
      .filter((m) => ["chest", "back", "quads"].includes(m))
      .map((m) => [m, Math.min(2, target[m])] as const);
    // Settle back first, so a day open to chest and back can be a second pull.
    const shared = !lean && layout.some((t) => t?.id === "torso");
    const pull = shared && target.back ? share(["back"], 1) : [];
    return [
      [...share(focus, 1), ...share(rest, 0.5)],
      share(active, 0.5),
      [...anchors, ...share(focus, 1), ...share(rest, 0.5)],
      ...(lean
        ? []
        : [
            [
              ...grow.map((m) => [m, least(m)] as const),
              ...share(focus, 1),
              ...share(rest, 0.5),
            ],
          ]),
      ...(lower
        ? [active.map((m) => [m, bound(m)] as const).filter(([, n]) => n)]
        : []),
    ]
      .slice(0, starts)
      .map((start) => fillFrom([...pull, ...start], layout, room))
      .reduce((a, b) => (b.score < a.score - 1e-9 ? b : a));
  }

  function fillFrom(
    start: (readonly [Muscle, number])[],
    layout: Themes,
    room: number[],
    from?: Week,
  ) {
    const len = layout.length;
    const week = {} as Week;
    if (from) {
      for (let i = 0; i < ORDER.length; i++) {
        const m = ORDER[i]!;
        week[m] = from[m];
      }
    } else {
      for (let i = 0; i < ORDER.length; i++) {
        week[ORDER[i]!] = new Array(len).fill(0);
      }
    }
    const load: Load = {
      count: new Array(len).fill(0),
      minutes: new Array(len).fill(WARM_UP),
    };
    const add = (m: Muscle, sign: 1 | -1) => {
      const row = week[m];
      const fMin = factOf[m]!.minutes;
      for (let d = 0; d < len; d++) {
        const n = row[d]!;
        if (!n) continue;
        load.count[d]! += sign;
        load.minutes[d]! += sign * fMin[n]!;
      }
    };
    for (let i = 0; i < active.length; i++) add(active[i]!, 1);
    /** True when the muscle ends up on other days or with other sets. */
    const move = (m: Muscle, goal: number) => {
      const prev = week[m];
      const next = settleRow(week, m, goal, layout, room, load);
      let sameRow = true;
      for (let d = 0; d < len; d++) {
        if (next[d] !== prev[d]) {
          sameRow = false;
          break;
        }
      }
      if (sameRow) return false;
      add(m, -1);
      week[m] = next;
      add(m, 1);
      return true;
    };
    for (let i = 0; i < start.length; i++) move(start[i]![0], start[i]![1]);
    let score = Infinity;
    // A muscle only needs another look once some other muscle has moved.
    let moves = 0;
    const seen: Partial<Record<Muscle, number>> = {};
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 0; i < evalOrder.length; i++) {
        const m = evalOrder[i]!;
        if (seen[m] === moves) continue;
        if (move(m, target[m])) moves++;
        seen[m] = moves;
      }
      const now = rate(week, layout, room);
      if (now >= score - 1e-9) break;
      score = now;
    }
    return { week, score: rate(week, layout, room) };
  }

  /** Spacing and a familiar start. Smaller than losing any set. */
  function order(week: Week, layout: Themes, from?: number[]): number {
    const used: number[] = [];
    for (let d = 0; d < layout.length; d++) {
      const idx = from ? from[d]! : d;
      for (let i = 0; i < active.length; i++) {
        if (week[active[i]!]![idx]) {
          used.push(d);
          break;
        }
      }
    }
    let bad = 0;
    const first = layout[used[0]!]?.id;
    if (first !== "push" && layout.some((t) => t?.id === "push")) bad += 4;
    // Extra days read best after push, pull and legs.
    let lastCore = -1;
    for (let d = layout.length - 1; d >= 0; d--) {
      if (layout[d]?.isCore) {
        lastCore = d;
        break;
      }
    }
    for (let d = 0; d < lastCore; d++) {
      const t = layout[d];
      if (t && !t.isCore) bad += 1.5;
    }
    const pairs = schedule
      ? neighbours(schedule, used)
      : used.slice(1).map((d, i): [number, number] => [used[i]!, d]);
    for (let p = 0; p < pairs.length; p++) {
      const [a, b] = pairs[p]!;
      const ia = from ? from[a]! : a;
      const ib = from ? from[b]! : b;
      const backB = week.back[ib]!;
      const chestB = week.chest[ib]!;
      for (let i = 0; i < active.length; i++) {
        const m = active[i]!;
        if (!week[m][ia]) continue;
        if (week[m][ib]) bad += LARGE_SET.has(m) ? 3 : focusSet.has(m) ? 2 : 1;
        else if ((m === "biceps" && backB) || (m === "triceps" && chestB))
          bad += 1;
      }
    }
    return bad;
  }

  let best: { week: Week; layout: Themes; score: number } | undefined;
  const open = Math.max(...limits);
  const none = (n: number) => Array.from({ length: n }, () => null);
  const equal = limits.every((x) => x === limits[0]);
  // Fill the themes once, then see which dates suit the days that result.
  const ideals = templates(profile, active, size)
    .map((template) => {
      const themed = [...template, ...none(size - template.length)];
      const room = themed.map(() => open);
      return { template, themed, room, ideal: fill(themed, room, 1) };
    })
    .sort((a, b) => a.ideal.score - b.ideal.score)
    // One start is enough to drop the themes that clearly do not suit.
    .slice(0, SHORTLIST)
    .map((x) => ({ ...x, ideal: fill(x.themed, x.room) }))
    .sort((a, b) => a.ideal.score - b.ideal.score);
  const trimmed: { layout: Themes; score: number }[] = [];
  for (const { template, themed, ideal } of ideals.slice(0, equal ? 5 : 8)) {
    // Shorter dates only make a week harder, so nothing later is likely to win.
    if (best && ideal.score >= best.score) break;
    const length = themed.map((_, i) =>
      sum(active.map((m) => cost[m][ideal.week[m][i]])),
    );
    const placed = placements(template, size).map((layout) => {
      const from: number[] = new Array(size);
      const taken = new Uint8Array(size);
      for (let d = 0; d < size; d++) {
        const theme = layout[d];
        for (let i = 0; i < size; i++) {
          if (!taken[i] && themed[i] === theme) {
            taken[i] = 1;
            from[d] = i;
            break;
          }
        }
      }
      let over = 0;
      for (let d = 0; d < size; d++) {
        const excess = length[from[d]!]! + WARM_UP - limits[d]!;
        if (excess > 0) over += excess;
      }
      return {
        layout,
        from,
        over,
        rank: over * 10 + order(ideal.week, layout, from),
      };
    });
    // Stable sort keeps push, pull, legs whenever dates do not matter.
    placed.sort((a, b) => a.rank - b.rank);
    for (const { layout, from, over } of placed.slice(0, equal ? 1 : 8)) {
      // A week that already fits its dates needs no trimming.
      const fits = equal || !over;
      const week = fits
        ? (Object.fromEntries(
            ORDER.map((m) => [m, from.map((i) => ideal.week[m][i]!)]),
          ) as Week)
        : undefined;
      const exact = fits
        ? { week: week!, score: rate(week!, layout, limits) }
        : fill(layout, limits, 1);
      const score = exact.score + order(exact.week, layout);
      if (!fits) trimmed.push({ layout, score });
      if (!best || score < best.score - TIE)
        best = { week: exact.week, layout, score };
    }
  }
  // As above, only the promising ones get every start.
  trimmed.sort((a, b) => a.score - b.score);
  for (const { layout } of trimmed.slice(0, SHORTLIST)) {
    const { week, score } = fill(layout, limits);
    const total = score + order(week, layout);
    if (!best || total < best.score - TIE)
      best = { week, layout, score: total };
  }

  if (lower?.week && lower.layout) {
    // Adding to the lower level's own days always works, so no muscle can lose
    // sets even when none of the layouts above keeps them all.
    const { layout } = lower;
    const { week, score } = fillFrom([], layout, limits, lower.week);
    const total = score + order(week, layout);
    if (!best || total < best.score - TIE)
      best = { week, layout, score: total };
  }

  const { layout } = best!;
  // Copied, because the step below edits rows a lower level may still own.
  const week = Object.fromEntries(
    ORDER.map((m) => [m, [...best!.week[m]]]),
  ) as Week;
  // Remove a visiting isolation slot on consecutive dates when the same
  // weekly work fits on its other dates. Keep at least two dates for a focus.
  if (schedule) {
    for (const m of ["biceps", "side_delts", "calves"] as const) {
      const row = week[m];
      const others = active.filter((x) => x !== m);
      const dates = () => limits.flatMap((_, d) => (row[d] ? [d] : []));
      const fits = (d: number, n: number) =>
        n <= Math.min(cap(m), MAX_SLOT_SETS) &&
        WARM_UP + sum(others.map((x) => cost[x][week[x][d]])) + cost[m][n] <=
          limits[d];
      for (const from of dates()) {
        const on = dates();
        if (on.length <= (focus.includes(m) ? 2 : 1)) break;
        if (!neighbours(schedule, on).some((pair) => pair.includes(from)))
          continue;
        if (!others.some((x) => week[x][from])) continue;
        const keep = on.filter((d) => d !== from);
        if (
          m === "biceps"
            ? week.back[from] || !keep.some((d) => week.back[d])
            : !layout[from]?.cost[m]
        )
          continue;
        const trial = row.slice();
        while (trial[from]) {
          const room = keep.filter((d) => fits(d, trial[d] + 1));
          if (!room.length) break;
          const to = room.reduce((a, b) => (trial[b] < trial[a] ? b : a));
          trial[to]++;
          trial[from]--;
        }
        if (!trial[from]) row.splice(0, row.length, ...trial);
      }
    }
  }
  const used = limits.flatMap((_, d) =>
    active.some((m) => week[m][d]) ? [d] : [],
  );
  const extra = (d: number) => Number(!core.has(layout[d]!.id));
  /** Core days get the first choice of exercise, then the extra days. */
  const nth = (m: Muscle, d: number) =>
    used
      .filter((x) => week[m][x])
      .sort((a, b) => extra(a) - extra(b) || a - b)
      .indexOf(d);
  const days = used.map((d, i): Day => {
    const id = `day-${i + 1}`;
    const day: Day = {
      id,
      name: "",
      slots: active.flatMap((m) =>
        choose(profile, pool[m], m, week[m][d], nth(m, d)).map((x) => ({
          id: `${id}-${x.exercise.id}`,
          exerciseId: x.exercise.id,
          sets: x.sets,
        })),
      ),
    };
    return arrange(
      lean ? day : openTriceps(day, pool.triceps, limits[d], profile),
      profile,
    );
  });
  return { days, used, week, layout };
}

const HEAVY_PRESS = ["horizontal_push", "vertical_push", "dip"];

/**
 * Start a block of two or more triceps lifts with a close-grip bench or dip.
 * Sets come first, so only when the longer rests still fit the day, and never
 * as a fourth heavy press. Lean weeks keep their isolations.
 */
function openTriceps(
  day: Day,
  options: Exercise[],
  limit: number,
  profile: Profile,
): Day {
  const block = day.slots.filter((s) => muscleOf(s.exerciseId) === "triceps");
  const presses = day.slots.filter((s) =>
    HEAVY_PRESS.includes(pattern(s.exerciseId)),
  );
  if (
    block.length < 2 ||
    block.some((s) => isCompound(s.exerciseId)) ||
    presses.length >= MOST_PRESSES
  )
    return day;
  const lift = ["close-grip-bench", "dip"].find(
    (id) =>
      options.some((x) => x.id === id) &&
      !(profile.experience === "beginner" && SKILLED.has(id)),
  );
  if (!lift) return day;
  const next = {
    ...day,
    slots: day.slots.map((s) =>
      s === block[0] ? { ...s, id: `${day.id}-${lift}`, exerciseId: lift } : s,
    ),
  };
  return dayMinutes(next) <= limit ? next : day;
}

// --- Order -----------------------------------------------------------------

/**
 * The order rules, except that a focused day finishes chest, fly included,
 * before a close-grip bench or dip opens the triceps work.
 */
const comesFirst = (first: string, second: string) =>
  mustPrecede(first, second) &&
  !(muscleOf(first) === "triceps" && muscleOf(second) === "chest");

/**
 * Finish one job before the next: big lifts, then their isolation work, then
 * small muscles. A focus leads within its stage but never splits the presses.
 */
export function arrange(day: Day, profile: Profile): Day {
  const focused = (id: string) =>
    Number(profile.priorities[muscleOf(id)!] !== "emphasize");
  const LAST: Muscle[] = ["calves", "forearms", "abs"];
  const small: Muscle[] = [
    "triceps",
    "biceps",
    "front_delts",
    "side_delts",
    "rear_delts",
    "traps",
    ...LAST,
  ];
  // With a big muscle in the day, arms follow the presses or pulls they assist.
  const big = day.slots.some((s) => LARGE.includes(muscleOf(s.exerciseId)!));
  const rank = (id: string, at: number) => {
    const m = muscleOf(id)!;
    const large = LARGE.includes(m);
    const helper = day.slots.some(
      (s) =>
        LARGE.includes(muscleOf(s.exerciseId)!) &&
        overlaps(s.exerciseId).includes(m),
    );
    return [
      large ? (isCompound(id) ? 0 : 1) : 2,
      large ? focused(id) : Number(LAST.includes(m)),
      large ? 0 : big && ARMS.includes(m) && helper ? 0 : 1,
      large ? 0 : Number(!isCompound(id)),
      large ? 0 : focused(id),
      large ? ORDER.indexOf(m) : small.indexOf(m),
      at,
    ];
  };
  /** Glute work, even as a focus, should not tire the legs before a squat. */
  const squatFirst = (first: string, second: string) =>
    isMain(first) &&
    pattern(first) === "squat" &&
    muscleOf(second) === "glutes";
  const left = day.slots.map((slot, i) => ({
    slot,
    rank: rank(slot.exerciseId, i),
  }));
  const slots: Day["slots"] = [];
  while (left.length) {
    let ready = left.filter(
      (x) =>
        !left.some(
          (y) =>
            y !== x &&
            (comesFirst(y.slot.exerciseId, x.slot.exerciseId) ||
              squatFirst(y.slot.exerciseId, x.slot.exerciseId)),
        ),
    );
    // Open with a compound, even when the only one trains a small muscle.
    if (!slots.length && ready.some((x) => isCompound(x.slot.exerciseId)))
      ready = ready.filter((x) => isCompound(x.slot.exerciseId));
    const next = ready.reduce((a, b) => {
      const at = a.rank.findIndex((n, i) => n !== b.rank[i]);
      return at >= 0 && b.rank[at] < a.rank[at] ? b : a;
    });
    left.splice(left.indexOf(next), 1);
    slots.push(next.slot);
  }
  return { ...day, slots };
}
