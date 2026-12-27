import type { Muscle, Profile } from "../model";
import {
  MAX_SLOT_SETS,
  TRANSITION,
  WARM_UP,
  dayMinutes,
  eligibleExercises,
  setMinutes,
  settlesForDay,
  sum,
  targetSets,
} from "./dose";
import { dayCap } from "./levels";
import { draft, glance, prepare, solve } from "./solve";
import type { Prepared, Solved } from "./solve";

const STEP = 5;
const LONGEST = 120;
/** Missing sets that a second try might still place. */
const NEARLY = 4;

/** What stops a muscle from getting all its sets. */
export type Cause =
  /** More minutes per workout would make room. */
  | "time"
  /** It already gets the most a day may hold, so it needs another day. */
  | "days"
  /** The exercises available cannot hold its sets on the days that train it. */
  | "exercises";

const limitsOf = ({ profile, schedule }: Prepared) =>
  schedule?.map((d) => d.minutes) ??
  Array.from({ length: profile.days }, () => profile.minutes);

const longer = ({ profile, schedule }: Prepared, extra: number): Prepared => {
  const more = (minutes: number) => Math.min(LONGEST, minutes + extra);
  const dates = schedule?.map((d) => ({ ...d, minutes: more(d.minutes) }));
  return {
    profile: {
      ...profile,
      minutes: more(profile.minutes),
      ...(dates && { schedule: dates }),
    },
    schedule: dates,
  };
};

/** Fewest extra minutes that could possibly be enough, by adding up the work. */
function leastExtra(at: Prepared): number {
  const { profile } = at;
  const work = sum(
    (Object.keys(profile.priorities) as Muscle[]).map((m) => {
      const options = eligibleExercises(profile, m);
      const target = targetSets(profile, m);
      if (!target || !options.length) return 0;
      const sets = settlesForDay(profile, m)
        ? Math.min(target, dayCap(profile))
        : target;
      const quickest = Math.min(...options.map((x) => setMinutes(x.id)));
      return sets * quickest + TRANSITION * Math.ceil(sets / MAX_SLOT_SETS);
    }),
  );
  const limits = limitsOf(at);
  let extra = STEP;
  while (
    extra < LONGEST &&
    sum(limits.map((x) => Math.min(LONGEST, x + extra) - WARM_UP)) < work
  )
    extra += STEP;
  return extra;
}

/**
 * More minutes per workout, in steps of five, until everything fits. Null when
 * no length is enough. The planner cannot fill the step before it.
 */
function extraFor(at: Prepared): number | null {
  if (!solve(at).short.length) return 0;
  const limits = limitsOf(at);
  const most = Math.floor((LONGEST - Math.min(...limits)) / STEP) * STEP;
  const least = leastExtra(at);
  if (most < least) return null;
  const fits = (extra: number) => !solve(longer(at, extra)).short.length;
  // The longest day settles whether time is the problem at all.
  const roomy = glance(longer(at, most));
  if (!roomy && !fits(most)) return null;

  // Close in with quick looks. Low never fits, high does.
  let low = least - STEP;
  let high = most;
  const look = (extra: number) => {
    if (glance(longer(at, extra))) high = extra;
    else low = extra;
  };
  // With all that time, workouts are as long as they need to be. That is
  // usually enough, and close to the answer.
  const needed = Math.max(
    0,
    ...(roomy?.days ?? []).map(
      (day, i) => dayMinutes(day) - limits[roomy!.used[i]],
    ),
  );
  const guess = Math.ceil(needed / STEP) * STEP;
  if (guess > low && guess < high) look(guess);
  while (high - low > STEP)
    look(low + Math.floor((high - low) / STEP / 2) * STEP);

  // Then make sure of it with the real weeks, one step either way.
  while (!fits(high)) {
    high += STEP;
    if (high > most) return null;
  }
  // Starting from a lower level can still place the last few sets, not many.
  const close = (extra: number) =>
    sum(draft(longer(at, extra)).short.map((x) => x.target - x.planned)) <=
    NEARLY;
  while (high > least && close(high - STEP) && fits(high - STEP)) high -= STEP;
  return high;
}

/** Why each short muscle is short, once more time is known not to be enough. */
function causesOf(at: Prepared, solved: Solved, extra: number | null) {
  const { profile } = at;
  const most = LONGEST - Math.min(...limitsOf(at));
  const still = extra
    ? []
    : (most >= STEP ? solve(longer(at, most)) : solved).short.map(
        (x) => x.muscle,
      );
  return new Map(
    solved.short.map(({ muscle }): [Muscle, Cause] => {
      if (!still.includes(muscle)) return [muscle, "time"];
      const holds = MAX_SLOT_SETS * eligibleExercises(profile, muscle).length;
      return [muscle, holds < dayCap(profile) ? "exercises" : "days"];
    }),
  );
}

export interface Fit {
  solved: Solved;
  /** 0 when everything fits, null when no workout length does. */
  extraMinutes: number | null;
  causes: Map<Muscle, Cause>;
}

/** The week for a profile, what is missing, and what would really help. */
export function fitOf(input: Profile): Fit {
  const at = prepare(input);
  const solved = solve(at);
  const extraMinutes = extraFor(at);
  return { solved, extraMinutes, causes: causesOf(at, solved, extraMinutes) };
}

/** True when one more training day leaves fewer sets out. */
export function anotherDayHelps(input: Profile): boolean {
  const at = prepare(input);
  if (at.profile.days >= 6) return false;
  const missing = (x: Solved) => sum(x.short.map((s) => s.target - s.planned));
  const { schedule: _, ...profile } = at.profile;
  const limits = limitsOf(at);
  const more = prepare({
    ...profile,
    days: profile.days + 1,
    minutes: Math.round(sum(limits) / limits.length),
  });
  return missing(solve(more)) < missing(solve(at));
}
