import { Check, ChevronRight, Repeat2 } from "lucide-react";
import { useMemo } from "react";
import { exercise } from "../model";
import type { Day, Entry, State } from "../model";
import { Notes, Prose, Reason } from "../notes";
import { prescribe } from "../progression";
import { StatusAt } from "../ui/InlineStatus";
import { at, dateText, isLogged, lastTrendPoint, loadText } from "./data";
import { guide, setsText } from "./lineup";
import { unfoldSoon } from "./unfold";
import { extraRep } from "../workout/logic";
import "./today.css";

/** Points right while closed and down while open. */
export const Turn = () => (
  <ChevronRight className="td-turn" size={18} strokeWidth={1.8} aria-hidden />
);

/** The lineup in training order. Each exercise opens to show why its target was
 * chosen and what was logged last. A workout under way shows its own entries. */
export function Targets({
  day,
  state,
  entries,
  current,
  opened,
  onSwap,
}: {
  day: Day;
  state: State;
  entries?: Entry[];
  /** Index of the exercise that is open in the workout. */
  current?: number;
  /** Remembers which rows are open, for a sheet that comes back. */
  opened?: Set<string>;
  onSwap: (slotId: string) => void;
}) {
  const items = useMemo(() => {
    const rows: { slot: Entry["slot"]; entry?: Entry }[] =
      entries?.map((entry) => ({ slot: entry.slot, entry })) ??
      day.slots.map((slot) => ({ slot }));
    return rows.map(({ slot, entry }) => {
      const id = slot.exerciseId;
      const target = entry?.target ?? prescribe(slot, state);
      const last = lastTrendPoint(state.history, id);
      const done = entry?.sets.every((set) => set !== null);
      const logged = entry?.sets.filter(isLogged).length ?? 0;
      return { slot, entry, id, target, last, done, logged };
    });
  }, [day, state, entries]);
  /** Its date is on the line below the lineup already. */
  const lastOfDay = state.history.findLast(
    (s) => s.blockId === state.blockId && s.dayId === day.id,
  );
  return (
    <ol className={`td-lineup ${items.length > 5 ? "" : "is-short"}`}>
      {items.map((item, index) => {
        const { slot, entry, id, target, last, done, logged } = item;
        const { name, isUnilateral } = exercise(id);
        const { lead, why } = guide(
          target,
          !!entry && extraRep(entry) === null,
        );
        const now = !!entry && index === current;
        const note =
          entry && logged > 0
            ? `${logged} of ${entry.sets.length} logged`
            : entry && done
              ? "Skipped"
              : null;
        const load = target.kg !== null && loadText(target.kg, id);
        return (
          <li key={slot.id} data-item={slot.id}>
            <details
              ref={(node) => {
                if (node && opened?.has(slot.id)) node.open = true;
              }}
            >
              <summary
                onClick={(event) => {
                  if (unfoldSoon(event)) opened?.add(slot.id);
                  else opened?.delete(slot.id);
                }}
              >
                <span
                  className={`td-node ${done && logged ? "is-done" : now ? "is-now" : ""}`}
                  aria-hidden
                >
                  {done && logged ? (
                    <Check size={14} strokeWidth={2.75} />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="td-lift">
                  <strong>{name}</strong>{" "}
                  {(load || note) && (
                    <small>
                      {load}
                      {load && note && " · "}
                      {note && <b>{note}</b>}
                    </small>
                  )}
                </span>{" "}
                <span className="fl-figures">
                  <span className="fl-figure">
                    {target.sets} <span className="fl-times">×</span>{" "}
                    {target.reps}
                  </span>{" "}
                  {isUnilateral && <small>each side</small>}
                </span>
                <Turn />
              </summary>
              <div className="nt-body">
                <p className="nt-lead">
                  <Prose text={lead} />
                </p>
                <Reason text={why} />
                {last && (
                  <Notes
                    items={[
                      [
                        "Last time",
                        setsText(last, id),
                        last.session.id !== lastOfDay?.id &&
                          dateText(at(last.session)),
                        last.session.deload && "Deload",
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    ]}
                  />
                )}
                <button
                  type="button"
                  className="ui-quiet td-swap"
                  aria-haspopup="dialog"
                  aria-label={`Swap ${name}`}
                  onClick={() => onSwap(slot.id)}
                >
                  <Repeat2 size={18} strokeWidth={1.8} aria-hidden />
                  Swap
                </button>
              </div>
            </details>
            <StatusAt
              at={`slot:${slot.id}`}
              className="td-said"
              returnTo={`[data-item="${slot.id}"] summary`}
            />
          </li>
        );
      })}
    </ol>
  );
}
