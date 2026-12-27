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
  setMinutes,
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
 * second one, but only when MAX_SLOT_SETS on every day that accepts the muscle
 * cannot hold its week. DOUBLED is what that costs against other weeks.
 */
const DOUBLES: Muscle[] = ["side_delts", "biceps", "calves"];
const DOUBLED = 15;
/** Added to each missing set, so it outweighs another set for a focus. */
const BELOW_FLOOR = 60;
/** Above lean, rows and pulldowns should still bring curls along. */
const PULL_WITHOUT_CURLS = 12;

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
}
/** Overflow is for sets that fit nowhere better. */
const OVERFLOW = 12;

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
  });
  /** A focus may visit another day. Other small muscles only overflow. */
  const visit = (visitors: Muscle[], cost: number) =>
    Object.fromEntries(
      visitors.map((m) => [m, focus.includes(m) ? cost : OVERFLOW]),
    );
  const small: Muscle[] = [...ARMS, ...DELTS, "traps"];
  const upper = [...new Set([...PUSH, ...PULL])];
  const legGuests = {
    ...visit(small, 9),
    abs: 0,
    // With three days or fewer, worth about two curl sets to keep legs whole.
    ...(profile.days <= 3 && !focus.includes("biceps") && { biceps: 55 }),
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

/** Every way to put themes on dates, in a stable and familiar order. */
function placements(themes: Theme[], size: number): (Theme | null)[][] {
  const result: (Theme | null)[][] = [];
  const go = (at: number, left: Theme[], done: (Theme | null)[]) => {
    if (at === size) return void result.push(done);
    const seen = new Set<string>();
    left.forEach((theme, i) => {
      if (seen.has(theme.id)) return;
      seen.add(theme.id);
      go(
        at + 1,
        left.filter((_, j) => j !== i),
        [...done, theme],
      );
    });
    if (size - at > left.length) go(at + 1, left, [...done, null]);
  };
  go(0, themes, []);
  return result;
}

// --- Weeks -----------------------------------------------------------------

type Week = Record<Muscle, number[]>;
const core = new Set(["push", "pull", "legs", "upper"]);

export function focusedWeek(
  profile: Profile,
  schedule: TrainingDay[] | undefined,
): { days: Day[]; used: number[] } {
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
  const grow = group("grow");
  const maintain = group("maintain");
  const growing = focus.length + grow.length > 0;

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
  const most = size <= 2 ? MOST_MUSCLES_SHORT_WEEK : MOST_MUSCLES;

  const lean = levelOf(profile) === "lean";
  const least = (m: Muscle) =>
    lean ? 0 : Math.min(target[m], floorSets(m, profile.experience));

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
      minutes: cost[m],
    };
  });

  function rate(week: Week, layout: (Theme | null)[], room: number[]): number {
    let bad = 0;
    for (const fact of facts) {
      const { m, goal, square, each, untrained, often, wanted, least } = fact;
      let done = 0;
      let exposures = 0;
      for (const n of week[m]) {
        done += n;
        if (n) exposures++;
      }
      const gap = goal - done;
      if (gap > 0) bad += each * gap + square * gap * gap;
      if (done < least) bad += BELOW_FLOOR * (least - done);
      if (!done) bad += untrained;
      if (exposures < wanted) bad += often * (wanted - exposures);
    }
    for (let d = 0; d < layout.length; d++) {
      const theme = layout[d];
      let count = 0;
      let minutes = WARM_UP;
      for (const fact of facts) {
        const n = week[fact.m][d];
        if (!n) continue;
        count++;
        minutes += fact.minutes[n];
        bad += theme?.cost[fact.m] ?? 0;
        if (fact.small && n > TIDY_SETS) bad += n - TIDY_SETS;
        if (fact.small && n > MAX_SLOT_SETS) bad += DOUBLED;
      }
      if (!count) {
        // Growth uses the days on offer. Maintenance gives them back.
        bad += growing ? 8 : 0;
        continue;
      }
      if (!growing) bad += 8;
      if (!lean && theme?.id === "pull" && week.back[d] && !week.biceps[d])
        bad += target.biceps ? PULL_WITHOUT_CURLS : 0;
      bad += 15 * Math.max(0, count - FOCUSED_DAY_MUSCLES);
      if (theme && ["focus", "arms", "torso"].includes(theme.id))
        bad += 5 * Math.max(0, count - 3);
      bad += Math.max(0, Math.min(25, room[d]) - minutes) * 0.4;
      bad += minutes * minutes * 0.004;
    }
    return bad;
  }

  /** The best days for one muscle while everything else stays put. */
  function settle(
    week: Week,
    m: Muscle,
    goal: number,
    layout: (Theme | null)[],
    room: number[],
  ): Week {
    const others = active.filter((x) => x !== m);
    const hosts = layout.filter((t) => t?.cost[m] !== undefined).length;
    const daily =
      DOUBLES.includes(m) && target[m] <= MAX_SLOT_SETS * hosts
        ? Math.min(cap(m), MAX_SLOT_SETS)
        : cap(m);
    const caps = layout.map((theme, d) => {
      if (!theme || theme.cost[m] === undefined) return 0;
      const today = others.filter((x) => week[x][d]);
      if (today.length >= most) return 0;
      if (
        curlClash &&
        ((m === "biceps" && week.forearms[d]) ||
          (m === "forearms" && week.biceps[d]))
      )
        return 0;
      const left =
        room[d] - WARM_UP - sum(today.map((x) => cost[x][week[x][d]]));
      let n = daily;
      while (n && cost[m][n] > left) n--;
      return n;
    });
    const opening = Math.min(2, target[m]);
    const open = caps.flatMap((n, d) => (n >= opening ? [d] : []));
    let best = { ...week, [m]: layout.map(() => 0) };
    let score = rate(best, layout, room);
    for (let count = 1; count <= Math.min(4, open.length); count++) {
      if (count * opening > goal) break;
      for (const on of combinations(open, count)) {
        const row = layout.map(() => 0);
        for (const d of on) row[d] = opening;
        for (let left = goal - count * opening; left > 0; left--) {
          const free = on.filter((d) => row[d] < caps[d]);
          if (!free.length) break;
          row[free.reduce((a, b) => (row[b] < row[a] ? b : a))]++;
        }
        const next = { ...week, [m]: row };
        const found = rate(next, layout, room);
        if (found < score) [best, score] = [next, found];
      }
    }
    return best;
  }

  /**
   * Several starting points, because one muscle moving at a time can get stuck:
   * the focus first, a share for everyone first, or a little of each day's
   * main muscle before the focus takes the rest. Above lean, also everyone's
   * minimum before the focus.
   */
  function fill(layout: (Theme | null)[], room: number[]) {
    const rest = [...grow, ...maintain];
    const share = (muscles: Muscle[], part: number) =>
      muscles.map((m) => [m, Math.ceil(target[m] * part)] as const);
    const anchors = active
      .filter((m) => ["chest", "back", "quads"].includes(m))
      .map((m) => [m, Math.min(2, target[m])] as const);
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
    ]
      .map((start) => fillFrom(start, layout, room))
      .reduce((a, b) => (b.score < a.score - 1e-9 ? b : a));
  }

  function fillFrom(
    start: (readonly [Muscle, number])[],
    layout: (Theme | null)[],
    room: number[],
  ) {
    let week = Object.fromEntries(
      ORDER.map((m) => [m, layout.map(() => 0)]),
    ) as Week;
    for (const [m, sets] of start) week = settle(week, m, sets, layout, room);
    let score = Infinity;
    for (let pass = 0; pass < 6; pass++) {
      for (const m of [...focus, ...grow, ...maintain])
        week = settle(week, m, target[m], layout, room);
      const now = rate(week, layout, room);
      if (now >= score - 1e-9) break;
      score = now;
    }
    return { week, score: rate(week, layout, room) };
  }

  /** Spacing and a familiar start. Smaller than losing any set. */
  function order(week: Week, layout: (Theme | null)[]): number {
    const used = layout.flatMap((_, d) =>
      active.some((m) => week[m][d]) ? [d] : [],
    );
    let bad = 0;
    const first = layout[used[0]]?.id;
    if (first !== "push" && layout.some((t) => t?.id === "push")) bad += 4;
    // Extra days read best after push, pull and legs.
    const lastCore = layout.findLastIndex((t) => t && core.has(t.id));
    layout.forEach((t, d) => {
      if (t && !core.has(t.id) && d < lastCore) bad += 1.5;
    });
    const pairs = schedule
      ? neighbours(schedule, used)
      : used.slice(1).map((d, i): [number, number] => [used[i], d]);
    for (const [a, b] of pairs)
      for (const m of active) {
        if (!week[m][a]) continue;
        if (week[m][b])
          bad += LARGE.includes(m) ? 3 : focus.includes(m) ? 2 : 1;
        else if (
          (m === "biceps" && week.back[b]) ||
          (m === "triceps" && week.chest[b])
        )
          bad += 1;
      }
    return bad;
  }

  let best: { week: Week; layout: (Theme | null)[]; score: number } | undefined;
  const open = Math.max(...limits);
  const none = (n: number) => Array.from({ length: n }, () => null);
  const equal = limits.every((x) => x === limits[0]);
  // Fill the themes once, then see which dates suit the days that result.
  const ideals = templates(profile, active, size)
    .map((template) => {
      const themed = [...template, ...none(size - template.length)];
      const room = themed.map(() => open);
      return { template, themed, ideal: fill(themed, room) };
    })
    .sort((a, b) => a.ideal.score - b.ideal.score);
  for (const { template, themed, ideal } of ideals.slice(0, equal ? 5 : 8)) {
    // Shorter dates only make a week harder, so nothing later is likely to win.
    if (best && ideal.score >= best.score) break;
    const length = themed.map((_, i) =>
      sum(active.map((m) => cost[m][ideal.week[m][i]])),
    );
    const placed = placements(template, size).map((layout) => {
      const from: number[] = [];
      for (const theme of layout) {
        const at = themed.findIndex((x, i) => x === theme && !from.includes(i));
        from.push(at);
      }
      const week = Object.fromEntries(
        ORDER.map((m) => [m, from.map((i) => ideal.week[m][i])]),
      ) as Week;
      const over = sum(
        from.map((i, d) => Math.max(0, length[i] + WARM_UP - limits[d])),
      );
      return { layout, week, over, rank: over * 10 + order(week, layout) };
    });
    // Stable sort keeps push, pull, legs whenever dates do not matter.
    placed.sort((a, b) => a.rank - b.rank);
    for (const { layout, week, over } of placed.slice(0, equal ? 1 : 8)) {
      // A week that already fits its dates needs no trimming.
      const exact =
        equal || !over
          ? { week, score: rate(week, layout, limits) }
          : fill(layout, limits);
      const score = exact.score + order(exact.week, layout);
      if (!best || score < best.score - 1e-9)
        best = { week: exact.week, layout, score };
    }
  }

  const { week, layout } = best!;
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
    return arrange(
      {
        id,
        name: "",
        slots: active.flatMap((m) =>
          choose(profile, pool[m], m, week[m][d], nth(m, d)).map((x) => ({
            id: `${id}-${x.exercise.id}`,
            exerciseId: x.exercise.id,
            sets: x.sets,
          })),
        ),
      },
      profile,
    );
  });
  return { days, used };
}

// --- Order -----------------------------------------------------------------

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
            (mustPrecede(y.slot.exerciseId, x.slot.exerciseId) ||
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
