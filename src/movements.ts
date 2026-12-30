import { exercises, muscles } from "./model";
import type { Accessory, Day, Muscle, Profile, Slot } from "./model";

// Movement facts and session order. Tags follow
// research/programming-v2/04-movement-library.md and the hard conflicts follow
// section 3 of 07-independent-review.md. They are coaching judgments, not
// measurements. Nothing here affects time estimates or set counts.

/** main can open a session, support is a smaller compound, accessory is neither. */
export type Role = "main" | "support" | "accessory";

export interface Movement {
  pattern: string;
  role: Role;
  /** More than one joint moves. A fact about the lift, not a session role. */
  multiJoint: boolean;
  /** 3 heavy and technical, 2 other free compound, 1 supported, 0 accessory. */
  demand: 0 | 1 | 2 | 3;
  /** Contributing muscles, never the one its sets count towards. */
  overlaps: Muscle[];
  /** Every item is required, in addition to the library equipment type. */
  needs: Accessory[];
  grip: boolean;
  /** Unsupported trunk or lower back demand. */
  trunk: boolean;
  /**
   * Sets a lift apart within its pattern, by the angle of a joint that changes
   * what works. `flexed` has the upper arms in front of the body, `overhead`
   * beside the head. Used to rank swaps and to tell whether two lifts are alike.
   */
  variant?: "incline" | "floor" | "overhead" | "flexed" | "bent_knee";
}

type Options = Partial<
  Pick<Movement, "multiJoint" | "needs" | "grip" | "trunk" | "variant">
>;
const G = { grip: true };
const T = { trunk: true };

const lift = (
  pattern: string,
  role: Role,
  demand: Movement["demand"],
  overlaps: Muscle[] = [],
  options: Options = {},
): Movement => ({
  pattern,
  role,
  demand,
  overlaps,
  multiJoint: role !== "accessory",
  needs: [],
  grip: false,
  trunk: false,
  ...options,
});
const accessory = (
  pattern: string,
  overlaps: Muscle[] = [],
  options: Options = {},
) => lift(pattern, "accessory", 0, overlaps, options);
const main = (
  pattern: string,
  demand: Movement["demand"],
  overlaps: Muscle[],
  options?: Options,
) => lift(pattern, "main", demand, overlaps, options);

const PRESS: Muscle[] = ["triceps", "front_delts"];
const ROW: Muscle[] = ["biceps", "rear_delts"];

const MOVEMENTS: Record<string, Movement> = {
  // Chest
  "barbell-bench-press": main("horizontal_push", 3, PRESS, {
    needs: ["bench", "rack"],
  }),
  "incline-barbell-press": main("horizontal_push", 3, PRESS, {
    needs: ["incline_bench", "rack"],
    variant: "incline",
  }),
  "incline-dumbbell-press": main("horizontal_push", 2, PRESS, {
    needs: ["incline_bench"],
    variant: "incline",
  }),
  "dumbbell-bench-press": main("horizontal_push", 2, PRESS, {
    needs: ["bench"],
  }),
  "machine-chest-press": main("horizontal_push", 1, PRESS),
  "dumbbell-floor-press": main("horizontal_push", 2, PRESS, {
    variant: "floor",
  }),
  "push-up": main("horizontal_push", 2, PRESS),
  "cable-fly": accessory("fly", ["front_delts"], { needs: ["two_pulleys"] }),
  "pec-deck": accessory("fly", ["front_delts"]),

  // Back. A deadlift is a hinge and does not stand in for a row or pulldown.
  deadlift: main("hinge", 3, ["glutes", "hamstrings", "quads", "traps"], {
    ...G,
    ...T,
  }),
  "barbell-row": main("row", 3, ROW, { ...G, ...T }),
  "pull-up": main("vertical_pull", 2, ["biceps"], {
    ...G,
    needs: ["pullup_bar"],
  }),
  "lat-pulldown": main("vertical_pull", 1, ["biceps"], {
    ...G,
    needs: ["pulldown_station"],
  }),
  "seated-cable-row": main("row", 1, ROW, { ...G, needs: ["row_station"] }),
  "dumbbell-row": main("row", 2, ROW, { ...G, needs: ["support"] }),
  "dumbbell-pullover": accessory("shoulder_extension", ["chest", "triceps"], {
    needs: ["bench"],
  }),
  "cable-pullover": accessory("shoulder_extension", ["chest", "triceps"]),

  // Quads
  "back-squat": main("squat", 3, ["glutes"], { ...T, needs: ["rack"] }),
  "front-squat": main("squat", 3, ["glutes"], { ...T, needs: ["rack"] }),
  "leg-press": main("squat", 1, ["glutes"]),
  "hack-squat": main("squat", 1, ["glutes"]),
  "goblet-squat": main("squat", 2, ["glutes"], G),
  "bodyweight-squat": lift("squat", "support", 1, ["glutes"]),
  "leg-extension": accessory("knee_extension"),

  // Hamstrings
  "romanian-deadlift": main("hinge", 3, ["glutes"], { ...G, ...T }),
  "stiff-leg-deadlift": main("hinge", 3, ["glutes"], { ...G, ...T }),
  "db-romanian-deadlift": main("hinge", 2, ["glutes"], { ...G, ...T }),
  "lying-leg-curl": accessory("knee_flexion"),
  "seated-leg-curl": accessory("knee_flexion"),
  "hamstring-walkout": accessory("knee_flexion", ["glutes"], {
    multiJoint: true,
  }),

  // Glutes. The split squat keeps its historical muscle but trains the quads too.
  "hip-thrust": main("hip_extension", 2, ["hamstrings", "quads"], {
    needs: ["bench"],
  }),
  "bulgarian-split-squat": main("split_squat", 2, ["quads"], {
    ...G,
    needs: ["support"],
  }),
  "glute-bridge": lift("hip_extension", "support", 2, ["hamstrings"]),
  "bodyweight-glute-bridge": accessory("hip_extension", ["hamstrings"], {
    multiJoint: true,
  }),
  "cable-kickback": accessory("hip_extension", ["hamstrings"], {
    needs: ["ankle_cuff"],
  }),

  // Shoulders
  "db-lateral-raise": accessory("lateral_raise", ["front_delts", "traps"]),
  "cable-lateral-raise": accessory("lateral_raise", ["front_delts", "traps"]),
  "machine-lateral-raise": accessory("lateral_raise"),
  "upright-row": accessory("upright_row", ["traps", "front_delts", "biceps"], {
    ...G,
    multiJoint: true,
  }),
  "reverse-pec-deck": accessory("reverse_fly", ["traps"]),
  "db-reverse-fly": accessory("reverse_fly", ["traps"], T),
  "cable-reverse-fly": accessory("reverse_fly", ["traps"], {
    needs: ["two_pulleys"],
  }),
  "face-pull": accessory("face_pull", ["traps", "biceps"], {
    ...G,
    multiJoint: true,
  }),
  "overhead-press": main("vertical_push", 3, ["side_delts", "triceps"], T),
  "db-shoulder-press": main("vertical_push", 2, ["side_delts", "triceps"]),
  "machine-shoulder-press": main("vertical_push", 1, ["side_delts", "triceps"]),
  "db-front-raise": accessory("front_raise", ["chest"]),
  "cable-front-raise": accessory("front_raise", ["chest"]),

  // Arms. The library lists the preacher curl as a machine, so that is its need.
  "barbell-curl": accessory("elbow_flexion", ["forearms"], G),
  "dumbbell-curl": accessory("elbow_flexion", ["forearms"], G),
  "incline-db-curl": accessory("elbow_flexion", ["forearms"], {
    ...G,
    needs: ["incline_bench"],
    variant: "incline",
  }),
  "cable-curl": accessory("elbow_flexion", ["forearms"], G),
  "preacher-curl": accessory("elbow_flexion", ["forearms"], G),
  "hammer-curl": accessory("elbow_flexion", ["biceps"], G),
  "reverse-curl": accessory("elbow_flexion", ["biceps"], G),
  "wrist-curl": accessory("wrist_flexion", [], G),
  "reverse-wrist-curl": accessory("wrist_extension", [], G),
  "close-grip-bench": main("horizontal_push", 3, ["chest", "front_delts"], {
    needs: ["bench", "rack"],
  }),
  dip: main("dip", 2, ["chest", "front_delts"], { needs: ["dip_bars"] }),
  "triceps-pushdown": accessory("elbow_extension"),
  "overhead-triceps-ext": accessory("elbow_extension", [], {
    variant: "overhead",
  }),
  "db-overhead-triceps-ext": accessory("elbow_extension", [], {
    variant: "overhead",
  }),
  // The long head works longer here than beside the body, as in a pushdown.
  skullcrusher: accessory("elbow_extension", [], {
    needs: ["bench"],
    variant: "flexed",
  }),

  // Calves
  "standing-calf-raise": accessory("calf_raise"),
  "seated-calf-raise": accessory("calf_raise", [], { variant: "bent_knee" }),
  "leg-press-calf-raise": accessory("calf_raise"),
  "db-calf-raise": accessory("calf_raise", [], G),
  "bodyweight-calf-raise": accessory("calf_raise"),

  // Trunk and traps
  "cable-crunch": accessory("trunk_flexion"),
  "machine-crunch": accessory("trunk_flexion"),
  "hanging-leg-raise": accessory("leg_raise", [], {
    ...G,
    multiJoint: true,
    needs: ["pullup_bar"],
  }),
  "ab-wheel": accessory("anti_extension", ["back"], {
    ...T,
    multiJoint: true,
    needs: ["ab_wheel"],
  }),
  "barbell-shrug": accessory("shrug", ["forearms"], G),
  "dumbbell-shrug": accessory("shrug", ["forearms"], G),
  "cable-shrug": accessory("shrug", ["forearms"], G),
  "machine-shrug": accessory("shrug", ["forearms"], G),
};

const byId = new Map(exercises.map((x) => [x.id as string, x]));
const libraryById = new Map<string, readonly Muscle[]>(
  exercises.map((x) => [x.id, [x.muscleGroup]]),
);
const movementById = new Map<string, Movement>(
  exercises
    .filter((x) => Object.hasOwn(MOVEMENTS, x.id))
    .map((x) => [x.id, MOVEMENTS[x.id]!]),
);

export function movement(id: string): Movement {
  const m = movementById.get(id);
  if (!m) throw new Error("Unknown exercise");
  return m;
}
const muscleOf = (id: string): Muscle => byId.get(id)!.muscleGroup;

/**
 * A compound that can lead or support a session. Multi-joint accessories such
 * as face pulls and leg raises are not included. See Movement.multiJoint.
 */
export const isCompound = (id: string): boolean =>
  movement(id).role !== "accessory";
export const isMain = (id: string): boolean => movement(id).role === "main";
export const pattern = (id: string): string => movement(id).pattern;
/** Read-only overlaps for hot internal callers (never mutate the returned array). */
export const overlapsReadonly = (id: string): readonly Muscle[] =>
  movement(id).overlaps;
/**
 * The muscles a set counts towards in full, for the lifts where that is not
 * just the muscle in the library. All 76 were checked against sections 2 and 3
 * of research/programming-v2/04-movement-library.md. Only weeks built by hand
 * are counted this way, in the builder and once they are saved. The planner
 * picks a lift for its library muscle, so it and its notes count towards that
 * one. See `countFor` in planning/dose.ts.
 */
const DIRECT: Record<string, readonly Muscle[]> = {
  // The back only holds still. Never a stand-in for a row or a pulldown, and no
  // muscle gets a full set out of it.
  deadlift: [],
  "bulgarian-split-squat": ["quads", "glutes"],
  // An elbow flexor lift, next to the other curls.
  "hammer-curl": ["forearms", "biceps"],
  // Presses with a narrow grip or on bars. The chest does much of the work.
  "close-grip-bench": ["triceps", "chest"],
  dip: ["triceps", "chest"],
};
const directById = new Map<string, readonly Muscle[]>(
  exercises.map((x) => [x.id, DIRECT[x.id] ?? [x.muscleGroup]]),
);
const usedById = new Map<string, readonly Muscle[]>(
  exercises.map((x) => [
    x.id,
    directById
      .get(x.id)!
      .filter((m) => !(m === "chest" && x.muscleGroup === "triceps")),
  ]),
);
const helpedById = new Map<string, readonly Muscle[]>(
  exercises.map((x) => [
    x.id,
    [x.muscleGroup, ...MOVEMENTS[x.id]!.overlaps].filter(
      (m) => !directById.get(x.id)!.includes(m),
    ),
  ]),
);
/** Muscles that get a direct set from each set. Usually one, never the helpers. */
export const directMuscles = (id: string): readonly Muscle[] =>
  directById.get(id) ?? [];
/**
 * Whether someone would call this a lift for the muscle. A dip or a close-grip
 * bench is there for the triceps, so it makes no day too full of chest work.
 * Every "too much" about a week built by hand counts by this. What a screen
 * shows as the sets of a muscle still has them all, from `directSets`.
 */
export const isFor = ({ exerciseId }: { exerciseId: string }, muscle: Muscle) =>
  usedMuscles(exerciseId).includes(muscle);
/** Every muscle that a lift is for, in the sense of `isFor`. Maybe none. */
export const usedMuscles = (id: string): readonly Muscle[] =>
  usedById.get(id) ?? [];
/** The one muscle that the library files a lift under, as a list. */
export const libraryMuscles = (id: string): readonly Muscle[] =>
  libraryById.get(id) ?? [];
/** Muscles that also work, without a direct set. */
export const helpedMuscles = (id: string): readonly Muscle[] =>
  helpedById.get(id) ?? [];
/** Muscles that also work. Planned sets never count towards them. */
export const overlaps = (id: string): Muscle[] => [...movement(id).overlaps];
/** What to ask for beyond the equipment type. Every item is required. */
export const needs = (id: string): Accessory[] => [...movement(id).needs];

/** Other apparatus that does the same job as the one an exercise names. */
const ALTERNATIVES: Partial<Record<Accessory, Accessory[]>> = {
  bench: ["incline_bench"],
  support: ["bench", "incline_bench"],
};
/** Everything that satisfies one need, simplest first. */
export const satisfiedBy = (need: Accessory): Accessory[] => [
  need,
  ...(ALTERNATIVES[need] ?? []),
];

/** Needs that the profile says are missing. Older profiles were never asked. */
export function missing(profile: Profile, id: string): Accessory[] {
  const owned = profile.accessories;
  if (!owned) return [];
  return needs(id).filter(
    (need) => !satisfiedBy(need).some((x) => owned.includes(x)),
  );
}

export function available(profile: Profile, id: string): boolean {
  const item = byId.get(id);
  return (
    !!item &&
    profile.equipment.includes(item.type) &&
    !profile.excluded.includes(id) &&
    !missing(profile, id).length
  );
}

// --- Order -----------------------------------------------------------------

const chestPress = (id: string) =>
  muscleOf(id) === "chest" && pattern(id) === "horizontal_push";
const tricepsCompound = (id: string) =>
  muscleOf(id) === "triceps" && isCompound(id);

/**
 * True when the first lift has to come before the second on a generated day.
 * This is the whole list. Grip and trunk demand only break ties.
 *
 * It cannot form a cycle: chest presses lead triceps compounds, and every
 * other rule leads from a compound to an accessory.
 */
export function mustPrecede(first: string, second: string): boolean {
  const lead = pattern(first);
  const follow = pattern(second);
  if (!isCompound(first)) return false;
  if (tricepsCompound(second)) return chestPress(first);
  if (isCompound(second)) return false;
  switch (follow) {
    case "elbow_flexion":
      return lead === "row" || lead === "vertical_pull";
    case "elbow_extension":
      return ["horizontal_push", "vertical_push", "dip"].includes(lead);
    case "knee_flexion":
    case "hip_extension":
      return lead === "hinge";
    case "knee_extension":
      return lead === "squat" || lead === "split_squat";
    case "fly":
      // Close-grip bench and dips press with the chest as well.
      return chestPress(first) || tricepsCompound(first);
    default:
      return false;
  }
}

const validSets = (slot: Slot) =>
  Number.isFinite(slot.sets) && slot.sets > 0 ? slot.sets : 0;

/** First difference wins. Lower is earlier. */
function compare(a: (number | string)[], b: (number | string)[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

/**
 * Suggested order for one day: a main lift, then focus work as soon as nothing
 * left needs that muscle fresh, then the rest. Only the order changes. Call it
 * for generated days or an explicit reset, never on an order the user chose.
 */
export function sequenceDay(day: Day, profile: Profile): Day {
  const focused = (id: string) =>
    profile.goal !== "maintain" &&
    profile.priorities[muscleOf(id)] === "emphasize";
  const left = [...day.slots];
  const done: Slot[] = [];
  const blockers = (slot: Slot) =>
    left.filter((x) => mustPrecede(x.exerciseId, slot.exerciseId));

  /** How close this lift brings a waiting focus lift. Infinity if it does not. */
  const unlocks = (slot: Slot) =>
    Math.min(
      Infinity,
      ...left
        .filter(
          (x) =>
            focused(x.exerciseId) && mustPrecede(slot.exerciseId, x.exerciseId),
        )
        .map((x) => blockers(x).length),
    );

  const rank = (slot: Slot): (number | string)[] => {
    const id = slot.exerciseId;
    const { role, demand, grip, trunk, multiJoint } = movement(id);
    const compound = isCompound(id);
    const focus = focused(id);
    const muscle = muscleOf(id);
    const last = done.at(-1);
    const previous = last && movement(last.exerciseId);
    const shared =
      Number(!!previous?.grip && grip) + Number(!!previous?.trunk && trunk);
    const tail = [
      -validSets(slot),
      muscles.indexOf(muscle),
      Number(!multiJoint),
      id,
      slot.id,
    ];
    if (!done.length)
      return [
        ["main", "support", "accessory"].indexOf(role),
        Number(!focus),
        -demand,
        shared,
        unlocks(slot),
        ...tail,
      ];
    // Alternate focus muscles so the second one is not left until the end.
    const served = done.filter((x) => muscleOf(x.exerciseId) === muscle).length;
    return [
      focus ? 0 : compound ? 1 : 2,
      Number(!compound),
      focus && !compound ? served : 0,
      compound && !focus ? unlocks(slot) : 0,
      -demand,
      shared,
      ...tail,
    ];
  };

  while (left.length) {
    const next = left
      .filter((slot) => !blockers(slot).length)
      .map((slot) => ({ slot, rank: rank(slot) }))
      .reduce((a, b) => (compare(b.rank, a.rank) < 0 ? b : a)).slot;
    left.splice(left.indexOf(next), 1);
    done.push(next);
  }
  return { ...day, slots: done };
}
