import { useId } from "react";
import type { Muscle, Plan } from "../model";
import { ORDER, dayMinutes, setsByMuscle, targetSets } from "../planning/dose";
import { optionLabels } from "../planning/explain";
import { muscleNames } from "./edit";
import "./split-choices.css";

/* Different weeks for the same answers, side by side on Review. What each
   says comes from its own days, never from the goal that was asked for. */

export interface MuscleSets {
  muscle: Muscle;
  planned: number;
  /** What the answers ask for, counted even when nothing can train it. */
  target: number;
}

export interface SplitFacts {
  /** Names of the days with work, in their order. */
  days: string[];
  minutes: number;
  offered: number;
  sets: MuscleSets[];
  planned: number;
  target: number;
}

export function splitFacts(plan: Plan): SplitFacts {
  const { profile } = plan;
  const worked = plan.days.filter((d) => d.slots.some((s) => s.sets > 0));
  const totals = setsByMuscle(worked);
  const sets = ORDER.flatMap((muscle) => {
    const planned = totals[muscle] ?? 0;
    const target = targetSets(profile, muscle);
    return planned || target ? [{ muscle, planned, target }] : [];
  });
  return {
    days: worked.map((d) => d.name),
    minutes: Math.max(0, ...worked.map(dayMinutes)),
    offered: profile.schedule?.length ?? profile.days,
    sets,
    planned: sets.reduce((n, s) => n + s.planned, 0),
    target: sets.reduce((n, s) => n + s.target, 0),
  };
}

const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

/** What this week gives and takes compared with the recommended one. */
export function versus(facts: SplitFacts, best: SplitFacts): string {
  const before = new Map(best.sets.map((s) => [s.muscle, s.planned]));
  const after = new Map(facts.sets.map((s) => [s.muscle, s.planned]));
  const diffs = ORDER.map(
    (m) => [m, (after.get(m) ?? 0) - (before.get(m) ?? 0)] as const,
  )
    .filter(([, d]) => d)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const days =
    facts.days.length !== best.days.length
      ? `${facts.days.length} days instead of ${best.days.length}. `
      : "";
  return diffs.length
    ? `${days}Compared with recommended: ${diffs
        .map(([m, d]) => `${muscleNames[m]} ${signed(d)}`)
        .join(", ")}.`
    : `${days}Same sets as recommended, arranged differently.`;
}

/** The same exercises and sets on the same days, in the same order. */
export const sameWeek = (a: Plan, b: Plan): boolean =>
  a.days.length === b.days.length &&
  a.days.every((day, i) => {
    const other = b.days[i].slots;
    return (
      day.slots.length === other.length &&
      day.slots.every(
        (s, j) =>
          s.exerciseId === other[j].exerciseId && s.sets === other[j].sets,
      )
    );
  });

/** The first reason of an option that compares it with the others. */
const COMPARES = /^(?:Recommended\b|Instead of )/;
/** A number stays on the line of its unit. */
const together = (text: string) =>
  text.replace(/(\d) (sets?|min|days?)\b/g, "$1\u00a0$2");
const comparison = (plan: Plan): string | undefined =>
  plan.reasons[0] && COMPARES.test(plan.reasons[0])
    ? plan.reasons[0]
    : undefined;

/**
 * The option as the plan it becomes. Its comparison is for Review, where the
 * others are beside it; saved, it would compare with weeks no one can see.
 */
export const asPlan = (option: Plan): Plan =>
  comparison(option) ? { ...option, reasons: option.reasons.slice(1) } : option;

function Facts({ facts, id }: { facts: SplitFacts; id: string }) {
  const used =
    facts.days.length < facts.offered
      ? `${facts.days.length} of ${facts.offered}\u00a0days`
      : `${facts.days.length}\u00a0days`;
  return (
    <span className="sc-facts" id={id}>
      <span className="sc-line">
        {used}: {facts.days.join(", ")}
      </span>
      <span className="sc-line">
        {facts.planned} of {facts.target}&nbsp;sets · Up to {facts.minutes}
        &nbsp;min
      </span>
    </span>
  );
}

function WeeklySets({ facts }: { facts: SplitFacts }) {
  return (
    <details className="sc-week">
      <summary>Weekly sets by muscle</summary>
      <div className="sc-sets">
        {facts.sets.map(({ muscle, planned, target }) => (
          <span
            key={muscle}
            className={planned < target ? "is-short" : undefined}
          >
            {muscleNames[muscle]}{" "}
            {planned < target ? `${planned} of ${target}` : planned}
          </span>
        ))}
      </div>
    </details>
  );
}

export default function SplitChoices({
  plan,
  options,
  onSelect,
}: {
  /** The week on screen now, which may be edited. */
  plan: Plan;
  /** The recommended one first. */
  options: readonly Plan[];
  onSelect: (next: Plan) => void;
}) {
  const id = useId();
  if (!options.length) return null;
  const facts = options.map(splitFacts);
  // The names the sentences use, so a card and a sentence never disagree.
  const names = optionLabels(options);
  const selected = splitFacts(plan);
  const missing = selected.sets.filter((s) => !s.planned && s.target);
  const totals = (
    <>
      {missing.length > 0 && (
        <p className="fs-alert">
          No direct sets for{" "}
          {missing.map((s) => muscleNames[s.muscle].toLowerCase()).join(", ")}.
          Check your equipment and priorities.
        </p>
      )}
      <WeeklySets facts={selected} />
    </>
  );
  if (options.length === 1)
    return (
      <section className="sc" aria-labelledby={`${id}h`}>
        <h2 className="sc-head" id={`${id}h`}>
          Your split
        </h2>
        <div className="sc-row is-only">
          <span className="sc-body">
            <b className="sc-name">{names[0]}</b>
            <Facts facts={facts[0]} id={`${id}d0`} />
          </span>
        </div>
        {totals}
      </section>
    );
  return (
    <fieldset className="sc">
      <legend className="sc-head">Choose a split</legend>
      <p className="sc-hint">
        {together(
          comparison(options[0]) ??
            "The one you choose fills the workouts below.",
        )}
      </p>
      {options.map((option, i) => {
        const on = sameWeek(option, plan);
        return (
          <label key={i} className={`sc-row${on ? " is-on" : ""}`}>
            <input
              type="radio"
              className="sc-input"
              name={id}
              checked={on}
              aria-labelledby={`${id}n${i}`}
              aria-describedby={i ? `${id}d${i} ${id}v${i}` : `${id}d0`}
              onChange={() => onSelect(option)}
            />
            <span className="sc-mark" aria-hidden="true" />
            <span className="sc-body">
              <span className="sc-top" id={`${id}n${i}`}>
                <b className="sc-name">{names[i]}</b>
                {i === 0 && <span className="sc-rec">Recommended</span>}
              </span>
              <Facts facts={facts[i]} id={`${id}d${i}`} />
              {i > 0 && (
                <span className="sc-versus" id={`${id}v${i}`}>
                  {/* Its own reason names the set differences already. */}
                  {together(comparison(option) ?? versus(facts[i], facts[0]))}
                </span>
              )}
            </span>
          </label>
        );
      })}
      {totals}
    </fieldset>
  );
}
