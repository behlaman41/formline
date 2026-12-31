import { muscles, type Profile, type VolumeLevel } from "../model";
import {
  ORDER,
  WARM_UP,
  priorityOf,
  recentOf,
  sum,
  targetSets,
} from "../planning/dose";
import { defaultVolume } from "../planning/levels";
import { prepare } from "../planning/solve";
import { volumeNames } from "./volume-meta";

type Level = Profile["experience"];

/**
 * Three short answers about training, never a test. null = not answered yet,
 * "unsure" = the person said Not sure. Duration "never" is the whole answer for
 * someone who has never lifted: the other two are then ignored.
 */
export interface ExperienceAnswers {
  duration: "never" | "under1" | "1to3" | "3plus" | "unsure" | null;
  /** How often in the last few months. */
  consistency: "rarely" | "some" | "most" | "unsure" | null;
  /** How familiar exercises like squats, presses and rows feel. */
  familiarity: "learning" | "comfortable" | "confident" | "unsure" | null;
  /** A level the person picked themselves. Wins over every answer. */
  override: Level | null;
}

export const emptyAnswers: ExperienceAnswers = {
  duration: null,
  consistency: null,
  familiarity: null,
  override: null,
};

const OPTIONS = {
  duration: ["never", "under1", "1to3", "3plus", "unsure"],
  consistency: ["rarely", "some", "most", "unsure"],
  familiarity: ["learning", "comfortable", "confident", "unsure"],
  override: ["beginner", "intermediate", "advanced"],
} as const;

/** For drafts read back from storage. */
export function isExperienceAnswers(v: unknown): v is ExperienceAnswers {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (Object.keys(OPTIONS) as (keyof typeof OPTIONS)[]).every(
    (k) => o[k] === null || (OPTIONS[k] as readonly unknown[]).includes(o[k]),
  );
}

export const isFirstTimer = (a: ExperienceAnswers): boolean =>
  a.duration === "never";

const untouched = (a: ExperienceAnswers) =>
  !a.override && !a.duration && !a.consistency && !a.familiarity;

const SCORE: Record<string, number> = {
  under1: 0,
  "1to3": 1,
  "3plus": 2,
  rarely: 0,
  some: 1,
  most: 2,
  learning: 0,
  comfortable: 1,
  confident: 2,
};

/**
 * The level the answers point to, or null when nothing was answered. Not sure
 * on everything starts as a beginner, without claiming zero training.
 */
export function suggestedLevel(a: ExperienceAnswers): Level | null {
  if (a.duration === "never") return "beginner";
  // The other two questions stay hidden until this one is answered.
  if (a.duration === null) return null;
  const answered = [a.duration, a.consistency, a.familiarity];
  const scores = answered.flatMap((x) => (x && x in SCORE ? [SCORE[x]] : []));
  if (!scores.length) return "beginner";
  const mean = sum(scores) / scores.length;
  if (mean < 0.75) return "beginner";
  // Advanced needs years, regular recent training and familiar lifts, all said.
  if (
    mean >= 1.5 &&
    a.duration === "3plus" &&
    a.consistency === "most" &&
    (a.familiarity === "comfortable" || a.familiarity === "confident")
  )
    return "advanced";
  return "intermediate";
}

const levelOf = (a: ExperienceAnswers, fallback: Level): Level =>
  a.override ?? suggestedLevel(a) ?? fallback;

/** The person chose this level. Their answers stay for when they undo it. */
export const overrideExperience = (
  a: ExperienceAnswers,
  level: Level | null,
): ExperienceAnswers => ({ ...a, override: level });

/** Rough minutes per direct set with its share of changeovers. */
const SET_MINUTES = 2.75;

/**
 * Weekly direct sets the available days and minutes can hold, roughly, read
 * from the same cleaned days, minutes and weekdays the planner uses.
 */
function capacity(p: Profile): number {
  const { profile, schedule } = prepare(p);
  return sum(
    (
      schedule?.map((d) => d.minutes) ??
      Array<number>(profile.days).fill(profile.minutes)
    ).map((m) => Math.max(0, m - WARM_UP) / SET_MINUTES),
  );
}

/**
 * The level for someone who did not pick one: the usual default for their
 * experience, or Lean when Standard clearly will not fit their days and time.
 * Never High, which is always a choice.
 */
// A time estimate, not the real week: volumeOption(...).fits is exact but
// builds plans. It agrees within a few sets on the default muscles.
export function autoVolume(p: Profile): VolumeLevel {
  const level = defaultVolume(p.experience);
  if (level === "lean") return level;
  const asked = sum(ORDER.map((m) => targetSets({ ...p, volume: level }, m)));
  return asked > capacity(p) * 1.15 ? "lean" : level;
}

/**
 * The profile the planner should use. Pass the raw profile each time, with only
 * recent sets the person entered or chose from their log: zeroes for someone
 * who has never lifted are added here, for trained muscles left blank, and
 * never stored back as their own entries. volumeChosen keeps profile.volume.
 * Nothing answered leaves the profile as it was.
 */
export function personalize(
  profile: Profile,
  answers: ExperienceAnswers,
  volumeChosen: boolean,
): Profile {
  if (untouched(answers)) return profile;
  const next: Profile = {
    ...profile,
    experience: levelOf(answers, profile.experience),
  };
  // A deliberate level replaces the first-week shortcut. Real counts the
  // lifter entered or selected from their log still win over that level.
  if (isFirstTimer(answers) && !answers.override && !volumeChosen) {
    const recent = { ...profile.recent };
    for (const m of muscles)
      if (
        priorityOf(profile, m) !== "off" &&
        recentOf(profile, m) === undefined
      )
        recent[m] = 0;
    next.recent = recent;
  }
  next.volume =
    volumeChosen && profile.volume ? profile.volume : autoVolume(next);
  return next;
}

const LEVEL_NAMES: Record<Level, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

/** One line to show beside the answers, for a personalized profile p. */
export function experienceSummary(a: ExperienceAnswers, p: Profile): string {
  const level = LEVEL_NAMES[p.experience];
  const tight =
    p.volume === "lean" &&
    defaultVolume(p.experience) !== "lean" &&
    autoVolume(p) === "lean";
  const volume = `${volumeNames[p.volume ?? defaultVolume(p.experience)]} volume${tight ? " to fit your time" : ""}`;
  if (a.override) return `${level}, your choice · ${volume}`;
  if (isFirstTimer(a)) {
    const zeroes = muscles
      .filter((m) => priorityOf(p, m) !== "off")
      .every((m) => p.recent[m] === 0);
    return zeroes
      ? `${level} · ${volume} · Starts light`
      : `${level} · ${volume}`;
  }
  const suggested = suggestedLevel(a);
  if (!suggested) return `${level} · ${volume}`;
  const unsure = [a.duration, a.consistency, a.familiarity].every(
    (x) => x === null || x === "unsure",
  );
  return unsure
    ? `Starting with ${level} · ${volume}`
    : `${level} from your answers · ${volume}`;
}
