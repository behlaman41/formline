import { ChevronDown } from "lucide-react";
import { useRef } from "react";
import type { ReactNode } from "react";
import { exercise } from "../model";
import type { Day, Entry, LoggedSet, State, Target } from "../model";
import { prescribe } from "../progression";
import { usePane } from "../ui/pane";
import { isDeload, isLogged, loadText, totalPasses } from "./data";
import { fitPane } from "./ui";

/** A main screen that opens with its subject instead of the app name. */
export function Screen({
  eyebrow,
  title,
  className = "",
  footer,
  children,
}: {
  eyebrow?: ReactNode;
  title: string;
  className?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  usePane(scroller, heading);
  return (
    <main className={`fl-page ${className}`}>
      <div className="fl-scroll" ref={scroller} data-pane>
        <div className="fl-column" ref={fitPane}>
          {eyebrow && <p className="fl-eyebrow">{eyebrow}</p>}
          <h1 className="fl-title" ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {children}
        </div>
      </div>
      {footer && (
        <div className="fl-footer">
          <div className="fl-column">{footer}</div>
        </div>
      )}
    </main>
  );
}

export const passName = (state: State) =>
  isDeload(state) ? "Deload" : `Week ${state.pass} of ${totalPasses(state)}`;

// The plan keeps normal volume. Estimate this week's work from the actual
// prescription, which can be even smaller than half after an early finish.
export function scheduledDay(state: State, day: Day): Day {
  if (!isDeload(state)) return day;
  return {
    ...day,
    slots: day.slots.map((slot) => ({
      ...slot,
      sets: prescribe(slot, state).sets,
    })),
  };
}

/** A figure with its unit, such as "57 min". */
export const Fact = ({
  value,
  children,
}: {
  value: ReactNode;
  children: ReactNode;
}) => (
  <span>
    <b>{value}</b> {children}
  </span>
);

const Times = () => <span className="fl-times">×</span>;

/** Reads as "3 × 8 each side, 60 kg". The figures carry the weight. */
export function TargetFigures({
  target,
  id,
  always = false,
}: {
  target: Target;
  id: string;
  /** Say so when no weight is suggested yet. */
  always?: boolean;
}) {
  const side = exercise(id).isUnilateral;
  const load =
    target.kg === null
      ? always
        ? "choose a weight"
        : ""
      : loadText(target.kg, id);
  return (
    <span className="fl-figures">
      <span className="fl-figure">
        {target.sets} <Times /> {target.reps}
      </span>
      {(side || load) && (
        <small>
          {side && " each side"}
          {load && (
            <>
              <span className={side ? undefined : "fl-sr"}>, </span>
              {load}
            </>
          )}
        </small>
      )}
    </span>
  );
}

/** Reads as "25 kg × 8". */
export function SetFigures({ set, id }: { set: LoggedSet; id: string }) {
  const load = loadText(set.kg, id);
  const plain = load.match(/^([\d.,]+) kg$/);
  return (
    <span className="fl-figure">
      {plain ? (
        <>
          {plain[1]} <span className="fl-unit">kg</span>
        </>
      ) : (
        <span className="fl-unit">{load}</span>
      )}{" "}
      <Times />{" "}
      <span className="fl-reps">
        {set.sides ? `${set.sides.left} L / ${set.sides.right} R` : set.reps}
      </span>
    </span>
  );
}

/** One mark per planned set, grouped by exercise. Filled once logged. */
export const SetTicks = ({ entries }: { entries: Entry[] }) => (
  <div className="fl-ticks" aria-hidden>
    {entries.map((entry) => (
      <span key={entry.slot.id} style={{ flexGrow: entry.sets.length }}>
        {entry.sets.map((set, i) => (
          <i key={i} className={isLogged(set) ? "is-on" : undefined} />
        ))}
      </span>
    ))}
  </div>
);

export const Chevron = () => (
  <ChevronDown className="fl-chevron" size={17} aria-hidden />
);
