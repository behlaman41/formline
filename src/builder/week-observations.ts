import type { Draft } from "./model";
import { observe, type Observation } from "./observations";

/*
 * The one place that says what a week someone built is worth checking for. It
 * is pure and works offline: it reads the draft and nothing else.
 *
 * A new rule goes into `observe` in ./observations, with a rank among the ones
 * that are there. Week, its list and what was put away then have it as well.
 * A hint for one day is a finding with that day in `dayIds`, so a day can
 * filter this list and needs no rules of its own.
 */

/**
 * `text` is the message. `fix` is a place that Week can open already, and
 * `action` is what its button says. Nothing changes until someone acts there.
 */
export type WeekObservation = Observation;

/** Everything worth a look, the most useful first. */
export const reviewWeek = ({
  plan,
  unknown,
}: Pick<Draft, "plan" | "unknown">): WeekObservation[] =>
  observe(plan, unknown);
