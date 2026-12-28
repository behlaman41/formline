import { Check, Minus, Plus } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import type { Feedback, Muscle, Session } from "../model";
import { still } from "../ui/motion";
import { Choice } from "../ui/Segmented";
import {
  exerciseOf,
  formatClock,
  isDone,
  loggedSets,
  muscleName,
  replacing,
  REST_MS,
} from "./logic";

export { Sheet } from "../ui/Sheet";

/** After this long a caret that moves was moved by someone. */
const SETTLED = 500;
const CARET = ["ArrowLeft", "ArrowRight", "Home", "End"];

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
  const by = unit === "reps" ? delta : `${delta} ${unit}`;
  // A tap on a number is there to replace it. Selecting it says so, but
  // whether that outlives the tap differs between browsers. So the first
  // thing typed replaces the number either way, unless someone has put the
  // caret somewhere since: with a second tap, with a key or by dragging it.
  const fresh = useRef(false);
  const since = useRef(0);
  useEffect(() => {
    const moved = () => {
      const input = document.activeElement;
      if (!fresh.current || !(input instanceof HTMLInputElement)) return;
      const { selectionStart, selectionEnd, value } = input;
      if (input.id !== id) return;
      if (selectionStart === 0 && selectionEnd === value.length) return;
      // WebKit puts the caret where the tap ended, just after the click.
      if (performance.now() - since.current < SETTLED) input.select();
      else fresh.current = false;
    };
    document.addEventListener("selectionchange", moved);
    return () => document.removeEventListener("selectionchange", moved);
  }, [id]);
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
          placeholder={placeholder}
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onPointerDown={({ currentTarget }) => {
            if (document.activeElement === currentTarget) fresh.current = false;
          }}
          onFocus={(event) => {
            fresh.current = true;
            since.current = performance.now();
            event.currentTarget.select();
          }}
          onBlur={() => (fresh.current = false)}
          onChange={(event) => {
            const typed = event.target.value;
            const next = fresh.current
              ? replacing(value, typed, event.nativeEvent as InputEvent)
              : typed;
            // Not by `maxLength`, which would refuse the key that replaces it.
            if (next.length > 6) return;
            fresh.current = false;
            if ((name === "kg" ? /^\d*[.,]?\d*$/ : /^\d*$/).test(next))
              onChange(next);
          }}
          onKeyDown={(event) => {
            // The keyboard's Done key closes it. Only Log records a set.
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
            if (CARET.includes(event.key)) fresh.current = false;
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
      <h2>
        How was your {name} work? <small>Optional</small>
      </h2>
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
 * It owns its clock to keep ticks from re-rendering the set editor. Its row is
 * always there: what is shown without a timer is `idle`.
 */
export function RestBar({
  until,
  onChange,
  idle,
}: {
  until: number | null;
  onChange: (until: number | null) => void;
  idle: ReactNode;
}) {
  const [now, setNow] = useState(Date.now);
  const fill = useRef<HTMLElement>(null);
  const left = until === null ? 0 : until - now;
  const running = left > 0;

  // Before paint, so a new deadline never shows against an old clock.
  useLayoutEffect(() => {
    if (until === null) return;
    const total = Math.max(REST_MS, until - Date.now());
    let timer: ReturnType<typeof setTimeout>;
    let drain: Animation | undefined;
    const tick = () => {
      clearTimeout(timer);
      const time = Date.now();
      const rest = until - time;
      setNow(time);
      const node = fill.current;
      if (node && rest > 0) {
        node.style.transform = `scaleX(${rest / total})`;
        if (still()) drain?.cancel();
      }
      // Exactly when the shown second changes, then once more to clear away.
      const wait = rest > 0 ? rest % 1000 || 1000 : rest + STALE_MS;
      if (wait > 0) timer = setTimeout(tick, wait + 5);
    };
    /** The bar follows real time by itself, without a frame of script. */
    const start = () => {
      drain?.cancel();
      const rest = until - Date.now();
      if (rest > 0 && !still())
        drain = fill.current?.animate(
          [
            { transform: `scaleX(${rest / total})` },
            { transform: "scaleX(0)" },
          ],
          { duration: rest, fill: "forwards" },
        );
    };
    const resume = () => {
      tick();
      start();
    };
    resume();
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearTimeout(timer);
      drain?.cancel();
      document.removeEventListener("visibilitychange", resume);
    };
  }, [until]);

  const wasRunning = useRef(false);
  useEffect(() => {
    // Only buzz for a countdown seen ending just now, not one found expired.
    if (wasRunning.current && !running && until !== null && left > -2000)
      navigator.vibrate?.(120);
    wasRunning.current = running;
  }, [running, until, left]);

  const shown = until !== null && left >= -STALE_MS;
  if (!shown && !idle) return null;
  return (
    <div className="wk-slot">
      {/* Always present, so that the first frame of a rest can move it. */}
      <span className="wk-drain" hidden={!running} aria-hidden>
        <i ref={fill} />
      </span>
      {shown ? (
        <>
          <span className="wk-rest-info" data-over={!running || undefined}>
            <span role="status">{running ? "Rest" : "Rest done"}</span>
            {running && (
              <span className="wk-rest-time" role="timer">
                {formatClock(left)}
              </span>
            )}
          </span>
          {/* Each keeps its column when the time is up. */}
          <span className="wk-rest-actions">
            <button
              type="button"
              aria-label="Shorten rest by 15 seconds"
              disabled={left <= 15_000}
              style={running ? undefined : { visibility: "hidden" }}
              onClick={() => onChange(until - 15_000)}
            >
              <span className="wk-figure">−15</span>
            </button>
            <button
              type="button"
              aria-label="Extend rest by 15 seconds"
              onClick={() => onChange(Math.max(until, Date.now()) + 15_000)}
            >
              <span className="wk-figure">+15</span>
            </button>
            <button type="button" onClick={() => onChange(null)}>
              {running ? "Skip" : "Dismiss"}
            </button>
          </span>
        </>
      ) : (
        <p className="wk-context wk-num">{idle}</p>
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
