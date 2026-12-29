import {
  accessories,
  equipment,
  exercise,
  exercises,
  muscles,
  type Accessory,
  type Equipment,
  type Exercise,
  type Muscle,
  type Plan,
  type Profile,
} from "../model";
import { available, missing, movement, needs, pattern } from "../movements";
import { eligibleExercises, type directOptions } from "../planning/dose";

export const equipmentNames: Record<Equipment, string> = {
  barbell: "Barbell",
  dumbbell: "Dumbbells",
  machine: "Machines",
  cable: "Cables",
  bodyweight: "Bodyweight",
};

export const accessoryNames: Record<Accessory, string> = {
  bench: "Flat bench",
  incline_bench: "Incline bench",
  rack: "Rack",
  support: "Sturdy support to lean on",
  pullup_bar: "Pull-up bar",
  dip_bars: "Dip bars",
  ab_wheel: "Ab wheel",
  two_pulleys: "Two cable pulleys",
  ankle_cuff: "Ankle cuff",
  pulldown_station: "Lat pulldown",
  row_station: "Seated cable row",
};
/** The same items inside a sentence. */
const spoken: Record<Accessory, string> = {
  bench: "a flat bench",
  incline_bench: "an incline bench",
  rack: "a rack",
  support: "a sturdy support",
  pullup_bar: "a pull-up bar",
  dip_bars: "dip bars",
  ab_wheel: "an ab wheel",
  two_pulleys: "a second cable pulley",
  ankle_cuff: "an ankle cuff",
  pulldown_station: "a lat pulldown",
  row_station: "a seated cable row",
};

const spokenEquipment: Record<Equipment, string> = {
  barbell: "a barbell",
  dumbbell: "dumbbells",
  machine: "machines",
  cable: "cables",
  bodyweight: "bodyweight",
};

const join = (items: string[], word: string) =>
  items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`;

/** What someone has told us, as opposed to what a full gym usually has. */
export type Confirmed = Partial<Record<Accessory, boolean>>;

/** Small items people tend to bring themselves are never assumed. */
const PERSONAL: Accessory[] = ["ankle_cuff", "ab_wheel"];

/** Items that change what the chosen equipment can do. */
export const relevantAccessories = (types: Equipment[]): Accessory[] =>
  accessories.filter((a) =>
    exercises.some((x) => types.includes(x.type) && needs(x.id).includes(a)),
  );

/**
 * Machines and cables together suggest a full gym, so its usual fixtures are the
 * starting point. Anything less, such as dumbbells at home, starts with none.
 */
export const assumedAccessories = (types: Equipment[]): Accessory[] =>
  types.includes("machine") && types.includes("cable")
    ? relevantAccessories(types).filter((a) => !PERSONAL.includes(a))
    : [];

export function applySetup(profile: Profile, confirmed: Confirmed): Profile {
  const assumed = assumedAccessories(profile.equipment);
  return {
    ...profile,
    accessories: accessories.filter((a) => confirmed[a] ?? assumed.includes(a)),
  };
}

/** Answers in a saved plan stand. Items its equipment never raised stay open. */
export function confirmedFrom(profile?: Profile): Confirmed {
  const saved = profile?.accessories;
  if (!saved) return {};
  const asked = relevantAccessories(profile.equipment);
  return Object.fromEntries(
    accessories
      .filter((a) => saved.includes(a) || asked.includes(a))
      .map((a) => [a, saved.includes(a)]),
  );
}

export function setupSummary(profile: Profile, confirmed: Confirmed): string {
  if (!profile.accessories)
    return "Not set for this plan, so nothing is ruled out. Check it to hide exercises you can’t set up.";
  const shown = relevantAccessories(profile.equipment);
  const on = shown.filter((a) => profile.accessories!.includes(a));
  if (!on.length)
    return "None included. Add what you have to allow more exercises.";
  const names = on.map((a) => accessoryNames[a].toLowerCase()).join(", ");
  return on.some((a) => confirmed[a] === undefined)
    ? `Assumed for a full gym: ${names}.`
    : `Included: ${names}.`;
}

/** The exercises one item is needed for, within the chosen equipment. */
export const exercisesFor = (item: Accessory, types: Equipment[]): Exercise[] =>
  exercises.filter((x) => types.includes(x.type) && needs(x.id).includes(item));

/**
 * The smallest additions that would allow direct work for a muscle again.
 * `optionsOf` says which lifts give it that.
 */
export function restores(
  profile: Profile,
  muscle: Muscle,
  optionsOf: typeof directOptions = eligibleExercises,
): string | null {
  const options = optionsOf(
    { ...profile, equipment: [...equipment], accessories: [...accessories] },
    muscle,
  ).map((x) => {
    const owned = profile.equipment.includes(x.type);
    const parts = [
      ...(owned ? [] : [spokenEquipment[x.type]]),
      ...missing(profile, x.id).map((a) => spoken[a]),
    ];
    return { owned, cost: parts.length, text: join(parts, "and") };
  });
  const least = Math.min(...options.map((o) => o.cost));
  if (!options.length || !least) return null;
  // Something for equipment already chosen is the closest fix, so it goes first.
  const texts = options
    .filter((o) => o.cost === least)
    .sort((a, b) => Number(b.owned) - Number(a.owned))
    .map((o) => o.text);
  return join([...new Set(texts)].slice(0, 3), "or");
}

/** Focus muscles that would get no direct sets at all. */
export function missingFocus(plan: Plan): Muscle[] {
  const trained = new Set(
    plan.days.flatMap((d) =>
      d.slots
        .filter((s) => s.sets > 0)
        .map((s) => exercise(s.exerciseId).muscleGroup),
    ),
  );
  return muscles.filter(
    (m) => plan.profile.priorities[m] === "emphasize" && !trained.has(m),
  );
}

export interface Swap {
  exercise: Exercise;
  /** Same movement pattern, so it does the same job in the workout. */
  close: boolean;
}

const middleReps = (x: Exercise) => (x.repLow + x.repHigh) / 2;

/**
 * Best substitute first. The movement counts most, then the muscle and whether
 * one joint moves or several. After those come weight against bodyweight only,
 * and the version of the lift, such as incline or overhead. Equipment, sides,
 * grip, how heavy it is and its reps decide between near equals.
 */
export function rankSwaps(from: string, options: readonly Exercise[]): Swap[] {
  const old = exercise(from);
  const was = movement(from);
  const cost = (x: Exercise) => {
    const is = movement(x.id);
    const differs = (a: unknown, b: unknown, by: number) => (a === b ? 0 : by);
    return (
      differs(is.pattern, was.pattern, 200) +
      differs(x.muscleGroup, old.muscleGroup, 100) +
      differs(is.multiJoint, was.multiJoint, 40) +
      differs(x.loadIncrement > 0, old.loadIncrement > 0, 20) +
      // An incline press is one step from a flat one and two from a floor press.
      (is.variant === was.variant
        ? 0
        : (is.variant ? 15 : 0) + (was.variant ? 15 : 0)) +
      differs(x.type, old.type, 2) +
      differs(x.isUnilateral, old.isUnilateral, 2) +
      differs(is.grip, was.grip, 2) +
      Math.abs(is.demand - was.demand) / 2 +
      Math.abs(middleReps(x) - middleReps(old)) / 2
    );
  };
  return options
    .filter((x) => x.id !== from)
    .map((x, i) => ({ x, i, cost: cost(x) }))
    .sort((a, b) => a.cost - b.cost || a.i - b.i)
    .map(({ x }) => ({
      exercise: x,
      close:
        pattern(x.id) === pattern(from) && x.muscleGroup === old.muscleGroup,
    }));
}

/**
 * Exercises hidden only because something they need is not included. With
 * `like`, only close matches for that exercise count.
 */
export const hiddenBySetup = (
  profile: Profile,
  muscle: Muscle | "all",
  like?: string,
): number =>
  exercises.filter(
    (x) =>
      (muscle === "all" || x.muscleGroup === muscle) &&
      (!like || (x.id !== like && pattern(x.id) === pattern(like))) &&
      profile.equipment.includes(x.type) &&
      !profile.excluded.includes(x.id) &&
      !available(profile, x.id),
  ).length;
