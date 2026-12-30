import { ChevronRight, Minus, Plus } from "lucide-react";
import { useId, type ReactNode } from "react";
import type { Profile } from "../model";
import { Whole } from "../ui/Whole";

export { Sheet } from "../ui/Sheet";

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="ui-stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`Fewer ${label.toLowerCase()}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        <Minus size={17} aria-hidden="true" />
      </button>
      <output aria-live="polite">{value}</output>
      <button
        type="button"
        aria-label={`More ${label.toLowerCase()}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus size={17} aria-hidden="true" />
      </button>
    </div>
  );
}

/** One of the ways to a first plan: a whole card to tap. */
export function Way({
  glyph,
  title,
  text,
  disabled,
  onClick,
}: {
  glyph: ReactNode;
  title: string;
  text: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      className="fs-way"
      aria-labelledby={`${id}title`}
      aria-describedby={`${id}text`}
      disabled={disabled}
      onClick={onClick}
    >
      {glyph}
      <span className="fs-way-text">
        <b id={`${id}title`}>
          <Whole>{title}</Whole>
        </b>{" "}
        <small id={`${id}text`}>{text}</small>
      </span>
      <ChevronRight size={22} aria-hidden="true" />
    </button>
  );
}

/** Days side by side, each with its lifts, and room for the next one. */
export function SplitGlyph() {
  const lifts = [3, 2, 3, 1];
  return (
    <svg
      className="fs-goal-glyph"
      width="44"
      height="36"
      viewBox="0 0 44 36"
      aria-hidden="true"
    >
      {lifts.flatMap((count, day) =>
        Array.from({ length: count }, (_, i) => (
          <rect
            key={`${day}${i}`}
            className={i ? undefined : "is-tall"}
            x={2 + day * 10.5}
            y={4 + i * 10}
            width="8.5"
            height="7.5"
            rx="1.8"
          />
        )),
      )}
    </svg>
  );
}

/* Each goal is drawn as the set distribution it produces. */
const bars: Record<Profile["goal"], number[]> = {
  balanced: [20, 20, 20, 20, 20],
  specialize: [13, 28, 13, 28, 13],
  maintain: [12, 12, 12, 12, 12],
};
export function GoalGlyph({ goal }: { goal: Profile["goal"] }) {
  return (
    <svg
      className="fs-goal-glyph"
      width="44"
      height="36"
      viewBox="0 0 44 36"
      aria-hidden="true"
    >
      {bars[goal].map((h, i) => (
        <rect
          key={i}
          className={h > 24 ? "is-tall" : undefined}
          x={3 + i * 8.25}
          y={32 - h}
          width="5"
          height={h}
          rx="1.6"
        />
      ))}
      {goal === "maintain" && (
        <path d="M2 14.5h40" strokeDasharray="3 3" strokeLinecap="round" />
      )}
    </svg>
  );
}
