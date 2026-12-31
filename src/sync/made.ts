import { muscles, type Plan, type State } from "../model";

/*
 * What a plan says about who made it, as Setup writes it. These sentences are
 * stored with every plan, so another wording there is one more sentence here,
 * not a change to one of these. The test holds the two together.
 */

/** The reason that a plan keeps for as long as its workouts are someone's own. */
const CHOSEN_REASON = "You chose these workouts.";
const EDITED_REASON =
  "You changed the original suggestion, so some of these reasons may describe exercises or days you have since edited.";
const KEPT_REASON =
  "You kept your workouts when changing goals. Your days, exercises and sets are unchanged.";

const labels = new Set<string>(muscles.map((m) => m.replaceAll("_", " ")));
const SHAPES = [
  "Maintenance",
  "Specialized growth",
  "Partial growth plan",
  "Balanced growth",
];

/** A name that the planner gives. Any other was typed by someone. */
function suggestedName(name: string): boolean {
  const plain = name.replace(/ · cut$/, "");
  if (SHAPES.includes(plain)) return true;
  const focus = / focus$/.test(plain) && plain.slice(0, -" focus".length);
  return (
    !!focus &&
    focus.split(" + ").every((label) => labels.has(label.toLowerCase()))
  );
}

/**
 * A suggestion that nobody has changed: Setup makes the same one again from the
 * same answers, so it is no loss. Anything that is not known for sure to be one
 * counts as someone's own plan.
 */
export const isSuggestion = ({
  plan,
  baseline,
}: Pick<State, "plan" | "baseline">): boolean =>
  plan.reasons.length > 0 &&
  !([CHOSEN_REASON, EDITED_REASON, KEPT_REASON] as Plan["reasons"]).some(
    (reason) => plan.reasons.includes(reason),
  ) &&
  suggestedName(plan.name) &&
  JSON.stringify(plan.days) === JSON.stringify(baseline.days);
