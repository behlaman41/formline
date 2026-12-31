import { ChevronRight } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import type { Entry } from "../model";
import {
  exerciseOf,
  formatNumber,
  incrementOf,
  MAX_KG,
  parseKg,
  parseReps,
} from "./logic";
import { MAX_SET_REPS, startingWeight } from "./starting-weight";
import "./starting-weight.css";

/** What is wrong with the two fields, in words, or null when both are usable. */
export function problem(kg: string, reps: string): string | null {
  if (!kg.trim() || !reps.trim()) return "Enter both kg and reps, or skip.";
  const w = parseKg(kg);
  if (w === null)
    return /^\s*\d+([.,]\d*)?\s*$/.test(kg)
      ? `Use ${MAX_KG} kg or less, or skip.`
      : "Enter kg as a number, or skip.";
  if (w <= 0) return "Enter a weight above 0 kg, or skip.";
  if (!/^\s*\d+\s*$/.test(reps))
    return "Enter reps as a whole number, or skip.";
  const r = Number(reps);
  if (r < 1) return "Enter at least 1 rep, or skip.";
  if (r > MAX_SET_REPS)
    return `Use a set of ${MAX_SET_REPS} reps or fewer, or skip.`;
  return null;
}

/**
 * An optional reference for a first weight. What is typed lives only here, so
 * closing the sheet, a swap or leaving the workout forgets it. Nothing is
 * logged, prefilled or saved.
 */
export default function StartingWeight({ entry }: { entry: Entry }) {
  const id = useId();
  const [kg, setKg] = useState("");
  const [reps, setReps] = useState("");
  const [result, setResult] = useState<
    { error: string } | { load: number; kg: number; reps: number } | null
  >(null);
  const name = exerciseOf(entry).name;
  const target = entry.target.reps;

  const show = (event: FormEvent) => {
    event.preventDefault();
    const error = problem(kg, reps);
    if (error) return setResult({ error });
    const w = parseKg(kg)!;
    const r = parseReps(reps)!;
    const load = startingWeight(w, r, target, incrementOf(entry));
    setResult(
      load === null
        ? {
            error: "No estimate for that set. Choose a weight you can control.",
          }
        : { load, kg: w, reps: r },
    );
  };

  const clear = () => {
    setKg("");
    setReps("");
    setResult(null);
  };

  return (
    <details
      className="wk-fold sw"
      onToggle={(e) => {
        if (!e.currentTarget.open) clear();
      }}
    >
      <summary>
        <span>Remember a recent set?</span>
        <small>Optional</small>
        <ChevronRight size={18} aria-hidden />
      </summary>
      <form className="sw-body" onSubmit={show} autoComplete="off" noValidate>
        <p>
          Use a controlled set of {name} from the last four weeks, up to{" "}
          {MAX_SET_REPS} reps. Don’t test your max.
        </p>
        <div className="sw-fields">
          <label htmlFor={`${id}-kg`}>
            Total kg, including the bar
            <input
              id={`${id}-kg`}
              inputMode="decimal"
              autoComplete="off"
              value={kg}
              onChange={(e) => {
                setKg(e.target.value);
                setResult(null);
              }}
            />
          </label>
          <label htmlFor={`${id}-reps`}>
            Reps
            <input
              id={`${id}-reps`}
              inputMode="numeric"
              autoComplete="off"
              value={reps}
              onChange={(e) => {
                setReps(e.target.value);
                setResult(null);
              }}
            />
          </label>
        </div>
        <div className="sw-actions">
          <button type="submit" className="wk-quiet">
            Show estimate
          </button>
          <button
            type="button"
            className="wk-quiet"
            onClick={(e) => {
              clear();
              if (result) return;
              const fold = e.currentTarget.closest("details");
              if (fold) {
                fold.open = false;
                fold.querySelector("summary")?.focus();
              }
            }}
          >
            {result ? "Clear" : "Skip"}
          </button>
        </div>
        <p className="sw-result" role="status">
          {result &&
            ("error" in result ? (
              result.error
            ) : (
              <>
                Try about <b>{formatNumber(result.load)} kg</b> for {target}{" "}
                reps. Based on {formatNumber(result.kg)} kg × {result.reps},
                with a 10% margin and rounded down. Start lighter if unsure.
                Stop if it hurts.
              </>
            ))}
        </p>
        <p className="sw-note">
          Reference only. Not saved. Sets you log are saved.
        </p>
      </form>
    </details>
  );
}
