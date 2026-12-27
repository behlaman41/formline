import { Check, Minus, Plus } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import type { Feedback, Muscle, Session } from "../model";
import { Choice } from "../ui/Segmented";
import {
  exerciseOf,
  formatClock,
  isDone,
  loggedSets,
  muscleName,
  REST_MS,
} from "./logic";

export { Sheet } from "../ui/Sheet";

export function Stepper({
  label,
  unit,
  name,
  value,
  placeholder,
  delta,
  canLower,
  invalid,
  describedBy,
  inputRef,
  caption,
  onChange,
  onStep,
}: {
  label: string;
  unit: string;
  name: "kg" | "reps";
  value: string;
  placeholder?: string;
  delta: number;
  canLower: boolean;
  invalid: boolean;
  describedBy?: string;
  inputRef: Ref<HTMLInputElement>;
  /** Short visible text beside the number. The label is what is announced. */
  caption: string;
  onChange: (value: string) => void;
  onStep: (delta: number) => void;
}) {
  const id = useId();
  const by = `${delta} ${unit}`;
  return (
    <div className="wk-stepper" data-invalid={invalid || undefined}>
      <span
        className="wk-step-value"
        // The caption and any space around the number open it too.
        onClick={(event) => {
          const input = event.currentTarget.querySelector("input");
          if (document.activeElement !== input) input?.focus();
        }}
      >
        <input
          ref={inputRef}
          id={id}
          name={name}
          inputMode={name === "kg" ? "decimal" : "numeric"}
          autoComplete="off"
          enterKeyHint="done"
          maxLength={6}
          placeholder={placeholder}
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            const next = event.target.value;
            if ((name === "kg" ? /^\d*[.,]?\d*$/ : /^\d*$/).test(next))
              onChange(next);
          }}
          onKeyDown={(event) => {
            // The keyboard's Done key closes it. Only Log records a set.
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            if (event.key === "ArrowUp") onStep(delta);
            else if (canLower) onStep(-delta);
          }}
        />
        <label className="wk-step-caption" htmlFor={id}>
          <span className="wk-sr">
            {label}
            {name === "kg" ? ", kg" : ""}
          </span>
          <span aria-hidden>{caption}</span>
        </label>
      </span>
      <span className="wk-step-keys">
        <button
          type="button"
          aria-label={`Decrease ${label.toLowerCase()} by ${by}`}
          disabled={!canLower}
          onClick={() => onStep(-delta)}
        >
          <Minus size={24} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Increase ${label.toLowerCase()} by ${by}`}
          onClick={() => onStep(delta)}
        >
          <Plus size={24} aria-hidden />
        </button>
      </span>
    </div>
  );
}

export function FeedbackCard({
  muscle,
  value = {},
  onChange,
}: {
  muscle: Muscle;
  value?: Feedback;
  onChange: (patch: Feedback) => void;
}) {
  const name = muscleName(muscle);
  return (
    <section className="wk-card wk-feedback" aria-label={`${name} feedback`}>
      <h2>How was your {name} work today?</h2>
      <p className="wk-note">Optional</p>
      <div className="wk-question">
        <span>Workload</span>
        <Choice
          label={`${name} workload`}
          options={[
            ["easy", "Easy"],
            ["right", "About right"],
            ["hard", "Too much"],
          ]}
          value={value.workload}
          onChange={(workload) => onChange({ workload })}
        />
      </div>
      <div className="wk-question">
        <span>Any discomfort?</span>
        <Choice
          label={`${name} discomfort`}
          options={[
            [false, "No"],
            [true, "Yes"],
          ]}
          value={value.discomfort}
          onChange={(discomfort) => onChange({ discomfort })}
        />
      </div>
      {value.discomfort && (
        <p className="wk-note" role="status">
          Noted. Skip or stop any movement that keeps bothering you.
        </p>
      )}
      <div className="wk-question">
        <span>Pump</span>
        <Choice
          label={`${name} pump`}
          options={[
            ["low", "Low"],
            ["good", "Good"],
            ["high", "High"],
          ]}
          value={value.pump}
          onChange={(pump) => onChange({ pump })}
        />
      </div>
    </section>
  );
}

const STALE_MS = 10 * 60_000;

/**
 * Counts to a stored deadline, so a locked phone or reload stays accurate.
 * It owns its clock to keep ticks from re-rendering the set editor.
 */
export function RestBar({
  until,
  onChange,
}: {
  until: number | null;
  onChange: (until: number | null) => void;
}) {
  const [now, setNow] = useState(Date.now);
  const total = useRef(REST_MS);
  const left = until === null ? 0 : until - now;
  const running = left > 0;

  // Before paint, so a new deadline never shows against an old clock.
  useLayoutEffect(() => {
    if (until === null) return;
    total.current = Math.max(REST_MS, until - Date.now());
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [until]);

  const wasRunning = useRef(false);
  useEffect(() => {
    // Only buzz for a countdown seen ending just now, not one found expired.
    if (wasRunning.current && !running && until !== null && left > -2000)
      navigator.vibrate?.(120);
    wasRunning.current = running;
  }, [running, until, left]);

  if (until === null || left < -STALE_MS) return null;
  return (
    <div className="wk-rest" data-done={!running || undefined}>
      <span className="wk-rest-info">
        <span role="status">{running ? "Rest" : "Rest done"}</span>
        {running && (
          <span className="wk-rest-time wk-figure" role="timer">
            {formatClock(left)}
          </span>
        )}
      </span>
      <span className="wk-rest-actions">
        {running && (
          <button
            type="button"
            aria-label="Shorten rest by 15 seconds"
            disabled={left <= 15_000}
            onClick={() => onChange(until - 15_000)}
          >
            <span className="wk-figure">−15</span> s
          </button>
        )}
        <button
          type="button"
          aria-label="Extend rest by 15 seconds"
          onClick={() => onChange(Math.max(until, Date.now()) + 15_000)}
        >
          <span className="wk-figure">+15</span> s
        </button>
        <button type="button" onClick={() => onChange(null)}>
          {running ? "Skip" : "Dismiss"}
        </button>
      </span>
      {running && (
        <span className="wk-rest-progress" aria-hidden>
          <i
            style={{
              transform: `scaleX(${Math.min(1, left / total.current)})`,
            }}
          />
        </span>
      )}
    </div>
  );
}

export function ExerciseList({
  session,
  onPick,
}: {
  session: Session;
  onPick: (index: number) => void;
}) {
  return (
    <ol className="wk-exercises">
      {session.entries.map((entry, i) => {
        const logged = loggedSets(entry).length;
        const done = isDone(entry);
        const status =
          done && !logged
            ? "Skipped"
            : `${logged} of ${entry.sets.length} sets`;
        return (
          <li key={entry.slot.id}>
            <button
              type="button"
              aria-current={i === session.index ? "step" : undefined}
              onClick={() => onPick(i)}
            >
              <span
                className="wk-node"
                data-state={done ? (logged ? "done" : "skip") : undefined}
                aria-hidden
              >
                {!done ? (
                  i + 1
                ) : logged ? (
                  <Check size={17} strokeWidth={2.4} />
                ) : (
                  <Minus size={17} strokeWidth={2.4} />
                )}
              </span>
              <span className="wk-exercise-name">
                <strong>{exerciseOf(entry).name}</strong>
                <small className="wk-num">
                  {status}
                  {done && logged > 0 && logged < entry.sets.length
                    ? ", ended early"
                    : ""}
                </small>
              </span>
              <span className="wk-figure" aria-hidden>
                {entry.sets.length}
                <i>×</i>
                {entry.target.reps}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
