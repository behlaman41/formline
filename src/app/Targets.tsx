import { Check } from "lucide-react";
import { exercise } from "../model";
import type { Day, Entry, State } from "../model";
import { Notes, Reason } from "../notes";
import { prescribe } from "../progression";
import { at, dateText, effortText, isLogged, setText, trend } from "./data";
import { Chevron, TargetFigures } from "./Screen";

/** The lineup in training order. Each exercise opens to show why its target was
 * chosen and what was logged last. A workout under way shows its own entries. */
export function Targets({
  day,
  state,
  entries,
  current,
}: {
  day: Day;
  state: State;
  entries?: Entry[];
  /** Index of the exercise that is open in the workout. */
  current?: number;
}) {
  const rows: { slot: Entry["slot"]; entry?: Entry }[] =
    entries?.map((entry) => ({ slot: entry.slot, entry })) ??
    day.slots.map((slot) => ({ slot }));
  return (
    <ol className="fl-lineup">
      {rows.map(({ slot, entry }, index) => {
        const id = slot.exerciseId;
        const target = entry?.target ?? prescribe(slot, state);
        const last = trend(state.history, id).at(-1);
        const done = entry?.sets.every((set) => set !== null);
        const logged = entry?.sets.filter(isLogged).length ?? 0;
        return (
          <li key={slot.id}>
            <details className="fl-target">
              <summary>
                <span
                  className={`fl-node ${done && logged ? "is-done" : entry && index === current ? "is-now" : ""}`}
                  aria-hidden
                >
                  {done && logged ? (
                    <Check size={16} strokeWidth={2.5} />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="fl-lift">
                  <strong>{exercise(id).name}</strong>
                  {entry && logged > 0 ? (
                    <small>
                      {logged} of {entry.sets.length} logged
                    </small>
                  ) : entry && done ? (
                    <small>Skipped</small>
                  ) : (
                    target.tryExtra && (
                      <small className="fl-try">Try {target.reps + 1}</small>
                    )
                  )}
                </span>
                <TargetFigures target={target} id={id} />
                <Chevron />
              </summary>
              <div className="nt-body">
                <p className="nt-lead">{effortText(target)}</p>
                <Reason text={target.reason} />
                <Notes
                  items={[
                    last
                      ? `Last time, ${dateText(at(last.session))}${last.session.deload ? " (deload)" : ""}: ${last.sets
                          .map((set) => setText(set, id))
                          .join(", ")}.`
                      : "Not logged yet. Pick a weight you can control and adjust from there.",
                  ]}
                />
              </div>
            </details>
          </li>
        );
      })}
    </ol>
  );
}
