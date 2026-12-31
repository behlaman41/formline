import { Choice } from "../ui/Segmented";
import {
  isFirstTimer,
  overrideExperience,
  suggestedLevel,
  type ExperienceAnswers,
} from "./experience";
import "./experience.css";

const NAMES = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
} as const;

const DURATION = [
  ["never", "I’ve never lifted"],
  ["under1", "Under a year"],
  ["1to3", "1–3 years"],
  ["3plus", "3+ years"],
  ["unsure", "Not sure"],
] as const;
const CONSISTENCY = [
  ["rarely", "Rarely"],
  ["some", "Some weeks"],
  ["most", "Most weeks"],
  ["unsure", "Not sure"],
] as const;
const FAMILIARITY = [
  ["learning", "Still learning"],
  ["comfortable", "Comfortable"],
  ["confident", "Confident"],
  ["unsure", "Not sure"],
] as const;

/**
 * Training experience in up to three taps. Only how long comes first; the other
 * two appear once it is answered, and not at all for someone who never lifted.
 */
export default function TrainingExperience({
  answers,
  onChange,
}: {
  answers: ExperienceAnswers;
  onChange: (a: ExperienceAnswers) => void;
}) {
  const set = <K extends keyof ExperienceAnswers>(
    key: K,
    value: ExperienceAnswers[K] | undefined,
  ) => onChange({ ...answers, [key]: value ?? null });
  const first = isFirstTimer(answers);
  const suggested = suggestedLevel(answers);
  const level = answers.override ?? suggested;
  const unsure = [
    answers.duration,
    answers.consistency,
    answers.familiarity,
  ].every((x) => x === null || x === "unsure");

  return (
    <section className="fs-field fx">
      <div className="fs-field-head">
        <h2>Training experience</h2>
        <span className="fs-field-value">Optional</span>
      </div>
      <p className="fx-q">How long have you been lifting?</p>
      <Choice
        label="How long have you been lifting?"
        options={DURATION}
        value={answers.duration ?? undefined}
        onChange={(v) =>
          // The follow-ups go with the answer they followed.
          v && v !== "never"
            ? set("duration", v)
            : onChange({
                ...answers,
                duration: v ?? null,
                consistency: null,
                familiarity: null,
              })
        }
        apart
      />
      {answers.duration && !first && (
        <>
          <p className="fx-q">Lately, how often do you train?</p>
          <Choice
            label="Lately, how often do you train?"
            options={CONSISTENCY}
            value={answers.consistency ?? undefined}
            onChange={(v) => set("consistency", v)}
            apart
          />
          <p className="fx-q">Squats, presses and rows feel…</p>
          <Choice
            label="How familiar are squats, presses and rows?"
            options={FAMILIARITY}
            value={answers.familiarity ?? undefined}
            onChange={(v) => set("familiarity", v)}
            apart
          />
        </>
      )}
      <p className="fs-note fx-result" role="status" aria-live="polite">
        {level ? (
          <>
            <b>{NAMES[level]}</b>
            {answers.override
              ? ", your choice. "
              : first
                ? ". Formline starts you with fewer sets and builds from there. "
                : unsure
                  ? " for now. Change it any time. "
                  : " from your answers. "}
            {answers.override && suggested && (
              <button
                type="button"
                className="fx-undo"
                onClick={() => onChange(overrideExperience(answers, null))}
              >
                Use my answers ({NAMES[suggested]})
              </button>
            )}
          </>
        ) : (
          "No test or maxes needed. Sets are estimated for you."
        )}
      </p>
    </section>
  );
}
