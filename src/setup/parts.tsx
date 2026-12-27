import { Minus, Plus } from "lucide-react";
import type { Profile } from "../model";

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
