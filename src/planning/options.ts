import { volumeLevels } from "../model";
import type { Day, Muscle, Plan, Profile } from "../model";
import { planOf } from "../planner";
import { neighbours } from "./calendar";
import {
  LARGE,
  LEGS,
  ORDER,
  PULL,
  PUSH,
  THIGHS,
  TORSO,
  capital,
  dayMinutes,
  eligibleExercises,
  label,
  list,
  priorityOf,
  setsByMuscle,
  sum,
  targetSets,
} from "./dose";
import { optionLabels, shapeName } from "./explain";
import { prepare, solve } from "./solve";
import type { Prepared } from "./solve";

/* Two or three different weeks for the same answers, the recommended one first.
   Every rule here is a Formline preference for comparing weeks, not a training
   finding. */

type Style = "flexible" | "focused";
type Totals = Partial<Record<Muscle, number>>;

/** A solved week for one style, before it gets names and notes. */
interface Option {
  style: Style;
  prepared: Prepared;
  /** Unnamed days for the offered positions in `used`. */
  days: Day[];
  used: number[];
}

const STYLE_NOTE: Record<Style, string> = {
  flexible: "Its days mix muscles to fit your week.",
  focused: "Its days group push, pull and leg work.",
};

const withStyle = (base: Prepared, style: Style): Prepared => ({
  ...base,
  profile: { ...base.profile, splitStyle: style },
});
const lowerOf = (base: Prepared): Prepared | undefined => {
  const level = volumeLevels.indexOf(base.profile.volume!);
  return level > 0
    ? {
        ...base,
        profile: { ...base.profile, volume: volumeLevels[level - 1] },
      }
    : undefined;
};
const got = (totals: Totals, m: Muscle) => totals[m] ?? 0;
const atLeast = (totals: Totals, floor: Totals) =>
  ORDER.every((m) => got(totals, m) >= got(floor, m));
const limitOf = ({ profile, schedule }: Prepared, position: number) =>
  schedule?.[position]?.minutes ?? profile.minutes;

/** Every day has work, fits its time and is worth the trip. */
const legal = ({ prepared, days, used }: Option) =>
  days.length > 0 &&
  days.every((day, i) => {
    const limit = limitOf(prepared, used[i]);
    const minutes = dayMinutes(day);
    return (
      day.slots.length > 0 &&
      minutes <= limit &&
      minutes >= Math.min(15, limit / 2)
    );
  });

/**
 * Big muscles trained on both days of a pair in a row. Pairs are dates in a
 * row, or with `queue` and no dates, workouts that follow one another.
 */
function overlap({ prepared, days, used }: Option, queue: boolean): number {
  const { schedule } = prepared;
  const pairs: [number, number][] = schedule
    ? neighbours(schedule, used).map(([a, b]) => [
        used.indexOf(a),
        used.indexOf(b),
      ])
    : queue && days.length > 2
      ? days.map((_, i) => [i, (i + 1) % days.length])
      : [];
  const each = days.map((day) => setsByMuscle([day]));
  return sum(
    pairs.map(
      ([a, b]) =>
        LARGE.filter((m) => got(each[a], m) && got(each[b], m)).length,
    ),
  );
}

/**
 * The style's own week, and when it leaves an offered day free, the first
 * full-count week of the same search with exactly the same sets per muscle.
 */
function engine(base: Prepared, style: Style): Option[] {
  const prepared = withStyle(base, style);
  const { days, used, found } = solve(prepared);
  if (!days.length) return [];
  const primary: Option = { style, prepared, days, used };
  const size = prepared.profile.days;
  if (style === "focused" || !found || used.length === size) return [primary];
  const totals = setsByMuscle(days);
  const crowd = overlap(primary, true);
  for (const candidate of found.candidates) {
    if (!candidate.refined || candidate.used.length !== size) continue;
    const full: Option = {
      style,
      prepared,
      days: found.build(candidate),
      used: candidate.used,
    };
    const same = setsByMuscle(full.days);
    if (
      ORDER.every((m) => got(same, m) === got(totals, m)) &&
      legal(full) &&
      overlap(full, true) <= crowd
    )
      return [full, primary];
  }
  return [primary];
}

/** What the comparison reads. Lower is better in every field. */
interface Facts {
  totals: Totals;
  asked: Record<Muscle, number>;
  focus: Muscle[];
  zeroFocus: Muscle[];
  zeroOther: Muscle[];
  unused: number;
  /** The largest share of a focus target that is missing, as a fraction. */
  worst: [number, number];
  focusShort: number;
  short: number;
  overlap: number;
  tie: number;
}

function factsOf(option: Option): Facts {
  const { profile } = option.prepared;
  const totals = setsByMuscle(option.days);
  const asked = Object.fromEntries(
    ORDER.map((m) => [m, targetSets(profile, m)]),
  ) as Record<Muscle, number>;
  // A muscle nothing can train is shown elsewhere. It cannot tell weeks apart.
  const trainable = ORDER.filter(
    (m) => asked[m] > 0 && eligibleExercises(profile, m).length > 0,
  );
  const focus = trainable.filter((m) => priorityOf(profile, m) === "emphasize");
  const short = (m: Muscle) => Math.max(0, asked[m] - got(totals, m));
  const zero = trainable.filter((m) => !got(totals, m));
  const worst = focus.reduce<[number, number]>(
    (w, m) => (short(m) * w[1] > w[0] * asked[m] ? [short(m), asked[m]] : w),
    [0, 1],
  );
  const preferred: Style =
    profile.goal === "specialize" && profile.days >= 4 ? "focused" : "flexible";
  return {
    totals,
    asked,
    focus,
    zeroFocus: zero.filter((m) => focus.includes(m)),
    zeroOther: zero.filter((m) => !focus.includes(m)),
    unused: profile.days - option.days.length,
    worst,
    focusShort: sum(focus.map(short)),
    short: sum(trainable.map(short)),
    overlap: overlap(option, false),
    tie: Number(option.style !== preferred),
  };
}

/** The fields in order of importance, each as a signed difference. */
const steps = (a: Facts, b: Facts): number[] => [
  a.zeroFocus.length - b.zeroFocus.length,
  a.zeroOther.length - b.zeroOther.length,
  a.unused - b.unused,
  a.worst[0] * b.worst[1] - b.worst[0] * a.worst[1],
  a.focusShort - b.focusShort,
  a.short - b.short,
  a.overlap - b.overlap,
  a.tie - b.tie,
];
const STEPS = [
  "zero",
  "zero",
  "days",
  "focus",
  "focus",
  "short",
  "overlap",
  "style",
] as const;
const decisive = (a: Facts, b: Facts) => steps(a, b).findIndex((x) => x !== 0);
const compare = (a: Facts, b: Facts) => {
  const at = decisive(a, b);
  return at < 0 ? 0 : steps(a, b)[at];
};

interface Rated {
  option: Option;
  facts: Facts;
}
/** Best first. Equal weeks keep their order. */
const ranked = (options: Option[]): Rated[] =>
  options
    .map((option) => ({ option, facts: factsOf(option) }))
    .sort((a, b) => compare(a.facts, b.facts));

/**
 * The week to recommend. Choosing for someone, a higher volume level never
 * gives a muscle fewer sets than the week recommended at the level below.
 */
function recommend(
  base: Prepared,
  pool: Option[],
  style?: Style,
): (Rated & { floor?: Totals }) | undefined {
  let allowed = style ? pool.filter((o) => o.style === style) : pool;
  // A chosen style that gives no week is no choice, so the guard applies.
  const chose = allowed.length > 0 && !!style;
  if (!allowed.length) allowed = pool;
  const lower = !chose && lowerOf(base);
  let floor: Totals | undefined;
  if (lower) {
    const below = recommend(lower, [
      ...engine(lower, "flexible"),
      ...engine(lower, "focused"),
    ]);
    if (below) {
      const had = setsByMuscle(below.option.days);
      const kept = allowed.filter((o) => atLeast(setsByMuscle(o.days), had));
      // The lower level's style always keeps its own sets, so this is a guard.
      if (kept.length) {
        allowed = kept;
        floor = had;
      }
    }
  }
  const best = ranked(allowed)[0];
  return best && { ...best, floor };
}

/** Which muscles each day trains. Without dates, the order does not count. */
function signature({ prepared, days, used }: Option): string {
  const rows = days.map((day) => {
    const totals = setsByMuscle([day]);
    return ORDER.filter((m) => totals[m]).join();
  });
  return JSON.stringify(prepared.schedule ? [used, rows] : rows.sort());
}

/** Other refined layouts of the flexible search, each with a usual name. */
function shapes(base: Prepared): Option[] {
  const prepared = withStyle(base, "flexible");
  const { found } = solve(prepared);
  if (!found) return [];
  const lower = lowerOf(prepared);
  const floor = lower ? setsByMuscle(solve(lower).days) : {};
  return found.candidates.flatMap((candidate) => {
    if (!candidate.refined || !candidate.used.length) return [];
    const option: Option = {
      style: "flexible",
      prepared,
      days: found.build(candidate),
      used: candidate.used,
    };
    return legal(option) &&
      atLeast(setsByMuscle(option.days), floor) &&
      shapeName(prepared.profile, option.days)
      ? [option]
      : [];
  });
}

const MOST = 3;

const amount = (facts: Facts, m: Muscle) => got(facts.totals, m);
/** Sets placed against everything asked, a muscle nothing trains included. */
const covered = (facts: Facts) =>
  sum(ORDER.map((m) => Math.min(amount(facts, m), facts.asked[m])));
const requested = (facts: Facts) => sum(ORDER.map((m) => facts.asked[m]));

/** Why the other week would rank higher on its own, by the step that decided. */
const RANKS_HIGHER: Record<(typeof STEPS)[number], string | null> = {
  zero: "trains more muscles directly",
  days: "uses more of your days",
  focus: "fits more of your focus sets",
  short: "fits more of the sets you asked for",
  overlap: "puts fewer big muscles on back-to-back days",
  style: null,
};

export function whyFirst(
  best: Rated & { floor?: Totals },
  next: Rated | undefined,
  names: [string, string?],
  chosen?: Style,
): string {
  if (chosen)
    return `Recommended because you chose ${chosen} workouts.${next ? ` ${names[1]} is here to compare.` : ""}`;
  if (!next)
    return "Recommended. Formline found no other split for these answers that differs by more than exercise choice.";
  const [a, b] = [best.facts, next.facts];
  const other = names[1]!;
  // The guard between volume levels can put a weaker week first.
  if (compare(a, b) > 0) {
    const lower = lowerOf(best.option.prepared)?.profile.volume;
    const why = RANKS_HIGHER[STEPS[decisive(a, b)]];
    const falls = best.floor && !atLeast(b.totals, best.floor);
    return `Recommended: it gives no muscle fewer sets than ${lower ? `${capital(lower)} volume` : "a lower level"} does.${why && falls ? ` ${other} ${why}, but gives some muscle fewer.` : ""}`;
  }
  const at = decisive(a, b);
  switch (STEPS[at]) {
    case "zero": {
      const gone = [...b.zeroFocus, ...b.zeroOther].filter(
        (m) => amount(a, m) > 0,
      );
      return `Recommended: it trains ${list(gone.map(label))} directly, and ${other} has no direct work for ${gone.length > 1 ? "them" : "it"}.`;
    }
    case "days":
      return `Recommended: it uses ${best.option.days.length} of your ${best.option.prepared.profile.days} days, and ${other} uses ${next.option.days.length}.`;
    case "focus": {
      // What the step compares: the shortfall against each focus target.
      const fit = (f: Facts, m: Muscle) => Math.min(amount(f, m), f.asked[m]);
      const gain = (m: Muscle) => fit(a, m) - fit(b, m);
      const m = a.focus.reduce((x, y) => (gain(y) > gain(x) ? y : x));
      return `Recommended: it fits ${fit(a, m)} of ${a.asked[m]} ${label(m)} sets, and ${other} fits ${fit(b, m)}.`;
    }
    case "short":
      return `Recommended: it fits ${covered(a)} of the ${requested(a)} sets you asked for, and ${other} fits ${covered(b)}.`;
    case "overlap":
      return `Recommended: it puts fewer big muscles on back-to-back days than ${other}.`;
    case "style":
      return `Recommended: ${other} fits as much of what you asked for. ${STYLE_NOTE[best.option.style]}`;
    default:
      return `Recommended: ${other} fits as much of what you asked for.`;
  }
}

/** What changes against the recommended week, vanished work included. */
function whyNot(best: Rated, alt: Rated, name: string): string {
  const [a, b] = [alt.facts, best.facts];
  const changes = [
    ...(a.unused !== b.unused
      ? [
          `${alt.option.days.length} of ${alt.option.prepared.profile.days} days, not ${best.option.days.length}`,
        ]
      : []),
    ...ORDER.filter((m) => amount(a, m) !== amount(b, m)).map(
      (m) => `${label(m)} ${amount(a, m)} sets, not ${amount(b, m)}`,
    ),
  ];
  return `Instead of ${name}: ${changes.length ? changes.join("; ") : "the same sets per muscle on other days"}.${alt.option.style !== best.option.style ? ` ${STYLE_NOTE[alt.option.style]}` : ""}`;
}

/** Days of a template, with their muscles. Abs suit any day but full legs. */
const MASKS: Record<string, readonly Muscle[]> = {
  "Full body": ORDER,
  Upper: ORDER.filter((m) => !LEGS.includes(m)),
  Lower: [...LEGS, "abs"],
  Legs: [...LEGS, "abs"],
  Push: [...PUSH, "abs"],
  Pull: [...PULL, "abs"],
};

/** The template's own week, or nothing when a day of it cannot be filled. */
function filled(input: Profile, template: readonly string[]): Plan[] {
  if (
    template.length < 2 ||
    template.length > 6 ||
    !template.every((d) => Object.keys(MASKS).includes(d))
  )
    return [];
  const profile: Profile = {
    ...input,
    days: template.length,
    splitStyle: "flexible",
  };
  const prepared: Prepared = {
    ...prepare(profile),
    layout: template.map((d) => [...MASKS[d]]),
  };
  const { days, used } = solve(prepared);
  if (used.length !== template.length) return [];
  const whole = days.every((day, i) => {
    if (template[i] !== "Full body") return true;
    const totals = setsByMuscle([day]);
    return [TORSO, THIGHS].every((g) => g.some((m) => totals[m]));
  });
  if (!whole) return [];
  const names = template.map((d, i) => {
    const nth = template.slice(0, i).filter((x) => x === d).length;
    const same = template.filter((x) => x === d).length > 1;
    return same ? `${d} ${String.fromCharCode(65 + nth)}` : d;
  });
  const name = [...new Set(template)].join(" / ");
  const plan = planOf(profile, prepared, {
    days,
    used,
    focused: false,
    template: { name, days: names },
  });
  return [
    { ...plan, name: `${plan.name} · ${name} · ${template.length} days` },
  ];
}

/**
 * Two or three weeks that differ by more than exercise choice, best first.
 * Without a split style Formline compares both and recommends one. A chosen
 * style is recommended, with the others to compare. With a template's day
 * names, only that template's week, or none when it cannot hold a day.
 */
export function splitOptions(
  profile: Profile,
  template?: readonly string[],
): Plan[] {
  if (template) return filled(profile, template);
  const base = prepare(profile);
  const style = profile.splitStyle;
  const pool = [...engine(base, "flexible"), ...engine(base, "focused")];
  const best = recommend(base, pool, style);
  if (!best) return [];
  const own = signature(best.option);
  const seen = new Set([own]);
  const chosen: Rated[] = [best];
  const take = (items: Rated[], fresh: (r: Rated) => boolean) => {
    for (const item of items) {
      if (chosen.length >= MOST) return;
      const key = signature(item.option);
      if (seen.has(key) || !fresh(item)) continue;
      seen.add(key);
      chosen.push(item);
    }
  };
  // The other style and the other day count are the comparisons that matter.
  take(ranked(pool.filter((o) => o !== best.option)), () => true);
  // Then other usual shapes, never one that drops more muscles than the best.
  const zeros = (f: Facts) => f.zeroFocus.length + f.zeroOther.length;
  if (chosen.length < MOST) {
    const named = (r: Rated) =>
      shapeName(r.option.prepared.profile, r.option.days);
    take(
      ranked(shapes(base)),
      (r) =>
        zeros(r.facts) <= zeros(best.facts) &&
        !chosen.some((c) => named(c) === named(r)),
    );
  }
  const options = chosen.map((r) => r.option);
  const labels = optionLabels(
    options.map((o) => ({ profile: o.prepared.profile, days: o.days })),
  );
  return chosen.map((rated, i) => {
    const { option } = rated;
    const plan = planOf(profile, option.prepared, {
      days: option.days,
      used: option.used,
      focused: option.style === "focused",
    });
    const note = i
      ? whyNot(best, rated, labels[0])
      : whyFirst(
          best,
          chosen[1],
          [labels[0], labels[1]],
          // A chosen style that gives no week is not what this is.
          style === best.option.style ? style : undefined,
        );
    // The label only tells options apart in the notes. The plan keeps the
    // name Formline would give it anyway.
    return { ...plan, reasons: [note, ...plan.reasons] };
  });
}
