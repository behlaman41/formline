import {
  equipment,
  exercise,
  exercises,
  hasExercise,
  type Exercise,
  type Muscle,
  type Profile,
  type State,
} from "../model";
import { missing } from "../movements";
import {
  ARMS,
  DELTS,
  LEGS,
  ORDER,
  PULL,
  PUSH,
  TORSO,
  eligibleExercises,
} from "../planning/dose";
import { muscleNames } from "../setup/edit";
import {
  accessoryNames,
  assumedAccessories,
  equipmentNames,
  rankSwaps,
} from "../setup/equipment";
import { VAGUE, alsoOf, becomes, cueOf, gist } from "./descriptions";

/* What the lift list shows and in which order. It only reads the library and
   the profile, never the picks, so a pick can never move a row. */

/** Names Formline supplies for a day. Each opens a shortlist of its own. */
export const shapes = [
  "Upper",
  "Lower",
  "Push",
  "Pull",
  "Legs",
  "Full body",
] as const;
export type Shape = (typeof shapes)[number];
export const shapeOf = (name: string | undefined): Shape | undefined =>
  shapes.find((shape) => shape === name);

const UPPER = [
  "barbell-bench-press",
  "seated-cable-row",
  "lat-pulldown",
  "db-lateral-raise",
  "cable-curl",
  "triceps-pushdown",
];
const LOWER = [
  "back-squat",
  "romanian-deadlift",
  "leg-extension",
  "seated-leg-curl",
  "standing-calf-raise",
];
const STARTERS: Record<Shape, string[]> = {
  Upper: UPPER,
  Lower: LOWER,
  Push: [
    "barbell-bench-press",
    "db-shoulder-press",
    "incline-dumbbell-press",
    "db-lateral-raise",
    "triceps-pushdown",
    "overhead-triceps-ext",
  ],
  Pull: [
    "lat-pulldown",
    "seated-cable-row",
    "reverse-pec-deck",
    "face-pull",
    "cable-curl",
    "hammer-curl",
  ],
  Legs: [
    "back-squat",
    "romanian-deadlift",
    "leg-press",
    "leg-extension",
    "seated-leg-curl",
    "standing-calf-raise",
  ],
  "Full body": [
    "back-squat",
    "barbell-bench-press",
    "seated-cable-row",
    "romanian-deadlift",
    "lat-pulldown",
    "db-lateral-raise",
  ],
};
const TRAINS: Record<Shape, readonly Muscle[]> = {
  Upper: [...TORSO, ...DELTS, ...ARMS, "traps"],
  Lower: LEGS,
  Push: PUSH,
  Pull: PULL,
  Legs: LEGS,
  "Full body": ORDER,
};
/** Someone's own lifts come first, but the list below them stays close. */
const MOST_USED = 8;
const LONGEST = 12;

/** Lifts with a logged set, the latest first. */
export function usedLifts(state: State | null): string[] {
  const found = new Set<string>();
  const history = state?.history ?? [];
  for (let i = history.length - 1; i >= 0; i--)
    for (const { slot, sets } of history[i]!.entries)
      if (
        hasExercise(slot.exerciseId) &&
        sets.some((set) => set !== null && set !== "skip")
      )
        found.add(slot.exerciseId);
  return [...found];
}

/** The first rows of Browse. A lift that cannot be set up gives its row away. */
export function shortlist(
  profile: Profile,
  shape: Shape | undefined,
  used: readonly string[] = [],
): Exercise[] {
  const starters = shape ? STARTERS[shape] : [...UPPER, ...LOWER];
  const trains = shape ? TRAINS[shape] : ORDER;
  const eligible = eligibleExercises(profile);
  const usable = new Set<string>(eligible.map((x) => x.id));
  const ids = new Set(
    used
      .filter(
        (id) => usable.has(id) && trains.includes(exercise(id).muscleGroup),
      )
      .slice(0, MOST_USED),
  );
  for (const id of starters) {
    if (usable.has(id)) ids.add(id);
    else {
      const { muscleGroup } = exercise(id);
      const stand = rankSwaps(
        id,
        eligible.filter(
          (x) =>
            x.muscleGroup === muscleGroup &&
            !ids.has(x.id) &&
            !starters.includes(x.id),
        ),
      )[0];
      if (stand) ids.add(stand.exercise.id);
    }
  }
  return [...ids].slice(0, LONGEST).map(exercise);
}

export interface Group {
  muscle: Muscle;
  lifts: Exercise[];
}
/** Everything the profile allows, by muscle. */
export function library(profile: Profile): Group[] {
  const eligible = eligibleExercises(profile);
  return ORDER.map((muscle) => ({
    muscle,
    lifts: eligible.filter((x) => x.muscleGroup === muscle),
  })).filter(({ lifts }) => lifts.length > 0);
}

/* Search */

/** What people type for a word in a name. Only for whole words. */
const SHORT = new Map<string, string>([
  ["db", "dumbbell"],
  ["dbs", "dumbbell"],
  ["bb", "barbell"],
  ["bw", "bodyweight"],
  ["rdl", "romanian deadlift"],
  ["rdls", "romanian deadlift"],
  ["sldl", "stiff leg deadlift"],
  ["ohp", "overhead press"],
  ["bss", "bulgarian split squat"],
  ["cgbp", "close grip bench press"],
  ["tri", "triceps"],
  ["tris", "triceps"],
  ["bis", "biceps"],
  ["hammies", "hamstrings"],
  ["shoulders", "delts"],
  ["calves", "calf"],
  ["flye", "fly"],
  ["flyes", "fly"],
  ["flies", "fly"],
]);
/** Other names of the very same lift. Never a lift that is merely similar. */
const ALSO: Record<string, string> = {
  "barbell-bench-press": "flat",
  "dumbbell-bench-press": "flat",
  "incline-dumbbell-press": "bench",
  "cable-fly": "crossover",
  "pec-deck": "fly",
  "reverse-pec-deck": "fly",
  "dumbbell-row": "single",
  "overhead-press": "military shoulder barbell",
  "db-shoulder-press": "overhead",
  "machine-shoulder-press": "overhead",
  "triceps-pushdown": "pressdown",
  skullcrusher: "lying extension",
  "ab-wheel": "roller",
};

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
/** "Dips" finds Dip. "Press" is not a plural. */
const single = (word: string) =>
  word.length > 2 && word.endsWith("s") && !word.endsWith("ss")
    ? word.slice(0, -1)
    : word;
const wordsOf = (text: string) =>
  plain(text)
    .split(" ")
    .filter(Boolean)
    .flatMap((word) => (SHORT.get(word) ?? word).split(" "))
    .map(single);

const index = exercises.map((x) => {
  const known = `${x.name} ${muscleNames[x.muscleGroup]} ${x.type} ${ALSO[x.id] ?? ""}`;
  const cue = new Set(wordsOf(gist(cueOf(x.id))));
  const told = new Set([...cue, ...wordsOf(gist(alsoOf(x.id)))]);
  return {
    exercise: x,
    name: wordsOf(x.name),
    closed: plain(x.name).replaceAll(" ", ""),
    all: wordsOf(known),
    cue,
    told,
    described: new Set([...told, ...wordsOf(gist(known))]),
  };
});
type Entry = (typeof index)[number];

/** 0 for a name that starts this way, then names, then anything else known. */
function rank(entry: Entry, words: string[], closed: string): number | null {
  const covers = (known: string[]) =>
    words.every((word) => known.some((other) => other.startsWith(word)));
  if (words.every((word, i) => entry.name[i]?.startsWith(word))) return 0;
  // "Pullup" and "skull crusher" are written both ways.
  if (
    covers(entry.name) ||
    (closed.length > 3 && entry.closed.includes(closed))
  )
    return 1;
  return covers(entry.all) ? 2 : null;
}

/** Two telling words of a description, or it could be any lift. */
const ENOUGH = 2;
/**
 * How well a lift fits what someone remembers of it: the lower, the better. It
 * has to know every word, so a lift that is not in the library stays unknown.
 * Only the last word can be unfinished, once the others say enough.
 */
function fit(
  { cue, told, described }: Entry,
  words: readonly string[],
): number | null {
  const last = words[words.length - 1];
  const whole =
    last && !described.has(last) && becomes(last, described)
      ? words.slice(0, -1)
      : words;
  const telling = whole.filter((word) => told.has(word) && !VAGUE.has(word));
  if (new Set(telling).size < ENOUGH) return null;
  if (!whole.every((word) => described.has(word))) return null;
  // What the cue says counts most. Of two that say it all, the shorter one.
  return cue.size / 100 - whole.filter((word) => cue.has(word)).length;
}

const join = (items: string[]) =>
  items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
const withArticle = (name: string) => {
  const text = name.toLowerCase();
  if (text.endsWith("s")) return text;
  return `${/^[aeiou]/.test(text) ? "an" : "a"} ${text}`;
};

/** Why a known lift is not offered, or null when it is. */
export function blocked(profile: Profile, id: string): string | null {
  if (profile.excluded.includes(id)) return "On your avoid list";
  const { type } = exercise(id);
  const owned = profile.equipment.includes(type);
  if (!owned && type === "bodyweight") return "Bodyweight lifts are off";
  const parts = [
    ...(owned ? [] : [equipmentNames[type]]),
    ...missing(profile, id).map((item) => accessoryNames[item]),
  ];
  return parts.length ? `Needs ${join(parts.map(withArticle))}` : null;
}

/** How many lifts the setup and the avoid list leave out. */
export const hiddenLifts = (profile: Profile, muscle?: Muscle): number =>
  exercises.filter(
    (x) =>
      (!muscle || x.muscleGroup === muscle) && blocked(profile, x.id) !== null,
  ).length;

export interface Blocked {
  exercise: Exercise;
  reason: string;
  avoided: boolean;
}
export interface Found {
  lifts: Exercise[];
  /** Real matches that the setup or the avoid list keeps out. */
  blocked: Blocked[];
  /** No name matched. These only fit the description, so it may be none. */
  described?: true;
}

export function search(profile: Profile, query: string): Found {
  const words = wordsOf(query);
  if (!words.length) return { lifts: [], blocked: [] };
  const closed = plain(query).replaceAll(" ", "");
  const place = new Map<string, number>(
    eligibleExercises(profile).map((x, i) => [x.id, i]),
  );
  const best = (scoreOf: (entry: Entry) => number | null) =>
    index
      .flatMap((entry, i) => {
        const score = scoreOf(entry);
        if (score === null) return [];
        const x = entry.exercise;
        return [{ x, score, at: place.get(x.id) ?? 1_000 + i }];
      })
      .sort((a, b) => a.score - b.score || a.at - b.at)
      .map(({ x }) => x);
  // A name always wins. What someone remembers only counts without one.
  const named = best((entry) => rank(entry, words, closed));
  const remembered = wordsOf(gist(query));
  const matches = named.length
    ? named
    : best((entry) => fit(entry, remembered));
  return {
    described: (!named.length && matches.length > 0) || undefined,
    lifts: matches.filter((x) => place.has(x.id)),
    blocked: matches.flatMap((x) => {
      const reason = blocked(profile, x.id);
      return reason
        ? [
            {
              exercise: x,
              reason,
              avoided: profile.excluded.includes(x.id),
            },
          ]
        : [];
    }),
  };
}

/** A typed name as it is kept in the draft. */
export const labelOf = (query: string) => {
  const text = query.trim().replace(/\s+/g, " ").slice(0, 60);
  return text.charAt(0).toUpperCase() + text.slice(1);
};
export const sameLabel = (a: string, b: string) => plain(a) === plain(b);

/** The equipment in a few words, such as "Full gym". */
export function gymName(profile: Profile): string {
  const types = equipment.filter((type) => profile.equipment.includes(type));
  const { accessories } = profile;
  if (!types.length) return "No equipment selected";
  if (types.length <= 2)
    return types
      .map((type, i) =>
        i ? equipmentNames[type].toLowerCase() : equipmentNames[type],
      )
      .join(", ");
  const whole =
    types.length === equipment.length &&
    (!accessories ||
      assumedAccessories(types).every((item) => accessories.includes(item)));
  return whole ? "Full gym" : "Partial gym";
}
