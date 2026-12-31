import { muscles, volumeLevels } from "../model";
import type { Day, Muscle, Priority, Profile, TrainingDay } from "../model";
import { readSchedule } from "./calendar";
import { ORDER, setsByMuscle, shortfall, targetSets } from "./dose";
import type { Shortfall } from "./dose";
import { focusedWeek } from "./focused";
import type { FocusedWeek } from "./focused";
import { defaultVolume } from "./levels";
import { search } from "./search";
import type { Candidate, Known, Search } from "./search";

export const isFocused = (profile: Profile) => profile.splitStyle === "focused";

export interface Prepared {
  profile: Profile;
  schedule: TrainingDay[] | undefined;
  /** Muscles each position may train, in order, when a template fixes them. */
  layout?: Muscle[][];
}

/** A complete profile inside the supported limits, and its usable weekdays. */
export function prepare(input: Profile): Prepared {
  const limit = (value: number, low: number, high: number, fallback: number) =>
    Number.isFinite(value)
      ? Math.min(high, Math.max(low, Math.floor(value)))
      : fallback;
  // Setup requests 2–6 days. An accepted plan may only need one of them.
  const single = input.days === 1 && readSchedule(input, 1);
  const days = limit(input.days, single ? 1 : 2, 6, 4);
  const schedule = readSchedule(input, days);
  const { schedule: _, ...rest } = input;
  return {
    schedule,
    profile: {
      ...rest,
      ...(schedule && { schedule }),
      ...(input.accessories && { accessories: [...input.accessories] }),
      days,
      minutes: limit(input.minutes, 20, 120, 60),
      equipment: [...input.equipment],
      excluded: [...input.excluded],
      priorities: Object.fromEntries(
        muscles.map((m) => [m, input.priorities[m] ?? "off"]),
      ) as Record<Muscle, Priority>,
      recent: { ...input.recent },
      // The one place a default level is applied. Saved plans without a level
      // never pass through here, so opening or editing them changes nothing.
      volume: input.volume ?? defaultVolume(input.experience),
    },
  };
}

/** A week before it gets names and notes. Shared, so never edit it in place. */
export interface Solved {
  days: Day[];
  /** Offered days that hold work, in order. */
  used: number[];
  short: Shortfall[];
  focused?: FocusedWeek;
  found?: Search;
}

/** Everything that can change a week. Names, effort and block length cannot. */
function keyOf({ profile, schedule, layout }: Prepared): string {
  const { goal, cutting, experience, days, minutes, splitStyle } = profile;
  return JSON.stringify([
    profile.volume,
    isFocused(profile) ? splitStyle : 0,
    goal,
    cutting,
    experience,
    days,
    // Weekdays bring their own limits.
    schedule ? 0 : minutes,
    schedule?.map((d) => [d.weekday, d.minutes]) ?? 0,
    !!profile.keepOtherVolume,
    [...profile.equipment].sort(),
    profile.accessories ? [...profile.accessories].sort() : 0,
    [...profile.excluded].sort(),
    muscles.map((m) => [profile.priorities[m], profile.recent[m] ?? null]),
    layout ?? 0,
  ]);
}

/** A small map that forgets what was used longest ago. */
function memo<T>(size: number) {
  const kept = new Map<string, T>();
  return (key: string, make: () => T): T => {
    const value = kept.has(key) ? kept.get(key)! : make();
    kept.delete(key);
    kept.set(key, value);
    if (kept.size > size) kept.delete(kept.keys().next().value!);
    return value;
  };
}
const weeks = /*#__PURE__*/ memo<Solved>(48);
const drafts = /*#__PURE__*/ memo<Solved>(48);
/** First attempts from the last few quick looks, so a draft can go on from them. */
const looks = /*#__PURE__*/ new Map<string, Candidate[]>();
const picks = /*#__PURE__*/ memo<Known>(4);

/** Exercise choices do not depend on time or level, so weeks share them. */
const knownFor = ({ profile }: Prepared) =>
  picks(
    JSON.stringify([
      profile.experience,
      Math.min(
        ...(profile.schedule?.map((d) => d.minutes) ?? [profile.minutes]),
      ) <= 45,
      profile.equipment,
      profile.accessories,
      profile.excluded,
    ]),
    () => new Map(),
  );

function build(
  prepared: Prepared,
  lower?: Solved,
  tried?: Candidate[],
): Solved {
  const { profile, schedule, layout } = prepared;
  if (isFocused(profile) && !layout) {
    const focused = focusedWeek(profile, schedule, lower?.focused);
    const { days, used } = focused;
    return { days, used, focused, short: shortfall(profile, days) };
  }
  const found = search(
    profile,
    schedule,
    lower?.found?.candidates[0],
    knownFor(prepared),
    false,
    tried,
    layout,
  );
  const [best] = found.candidates;
  const days = found.build(best);
  return { days, used: best.used, found, short: shortfall(profile, days) };
}

/** The week this level would get on its own, without the levels below it. */
export const draft = (prepared: Prepared): Solved =>
  drafts(keyOf(prepared), () =>
    build(prepared, undefined, looks.get(keyOf(prepared))),
  );

/**
 * A quick first look: the days of some week that holds every set, or null. The
 * finished week can differ, so confirm anything that is shown to someone.
 */
export function glance(
  prepared: Prepared,
): Pick<Solved, "days" | "used"> | null {
  const { profile, schedule, layout } = prepared;
  if (isFocused(profile) && !layout) {
    const found = draft(prepared);
    return found.short.length ? null : found;
  }
  const { candidates, tried, build } = search(
    profile,
    schedule,
    undefined,
    knownFor(prepared),
    true,
    undefined,
    layout,
  );
  if (tried) {
    looks.set(keyOf(prepared), tried);
    if (looks.size > 4) looks.delete(looks.keys().next().value!);
  }
  return candidates.length
    ? { days: build(candidates[0]), used: candidates[0].used }
    : null;
}

/**
 * The week for a profile. A higher level never gives a muscle fewer sets than a
 * lower one does for the same inputs: when time is short, it starts from the
 * lower level's sets and only adds to them.
 */
export function solve(prepared: Prepared): Solved {
  return weeks(keyOf(prepared), () => {
    const { profile } = prepared;
    const free = draft(prepared);
    const level = volumeLevels.indexOf(profile.volume!) - 1;
    if (level < 0) return free;
    const below: Prepared = {
      ...prepared,
      profile: { ...profile, volume: volumeLevels[level] },
    };
    const totals = setsByMuscle(free.days);
    const keeps = (least: (m: Muscle) => number) =>
      ORDER.every((m) => (totals[m] ?? 0) >= least(m));
    // Usually everything fits, so the lower level is not worth working out.
    if (!free.short.length && keeps((m) => targetSets(below.profile, m)))
      return free;
    const lower = solve(below);
    const had = setsByMuscle(lower.days);
    return keeps((m) => had[m] ?? 0) ? free : build(prepared, lower);
  });
}
