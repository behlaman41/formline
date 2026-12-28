import { Check, Minus } from "lucide-react";
import { useLayoutEffect, useRef, type Ref } from "react";
import type { Entry } from "../model";
import {
  draftReps,
  formatLoad,
  formatNumber,
  formatRir,
  formatSet,
  formatSides,
  isBodyweight,
  isLogged,
  parseKg,
  speakSides,
  STOP_SHORT,
  type Draft,
} from "./logic";
import "./set-log.css";

export interface SetLogProps {
  entry: Entry;
  previousEntry?: Entry;
  /** Below zero when every set is accounted for. */
  selected: number;
  /** What an open set holds: typed values, or what it starts from. */
  draftAt: (i: number) => Draft;
  select: (i: number) => void;
  rowRef: Ref<HTMLButtonElement>;
}

function LoadReps({
  bodyweight,
  kg,
  reps,
}: {
  bodyweight: boolean;
  kg: number | null;
  reps: number | null;
}) {
  return (
    <span className="wk-log-load">
      {kg === null ? (
        <>
          –<small> kg</small>
        </>
      ) : bodyweight && kg === 0 ? (
        "BW"
      ) : (
        <>
          {bodyweight && "BW+"}
          {formatNumber(kg)}
          <small> kg</small>
        </>
      )}
      <i> × </i>
      {reps ?? "–"}
    </span>
  );
}

export default function SetLog({
  entry,
  previousEntry,
  selected,
  draftAt,
  select,
  rowRef,
}: SetLogProps) {
  const bodyweight = isBodyweight(entry);
  const list = useRef<HTMLOListElement>(null);
  const plate = useRef<HTMLElement>(null);

  // One marker travels between the rows. Only its transform is animated.
  useLayoutEffect(() => {
    const place = () => {
      const row = list.current?.children[selected] as HTMLElement | undefined;
      if (!row || !plate.current) return;
      plate.current.style.height = `${row.offsetHeight}px`;
      plate.current.style.transform = `translateY(${row.offsetTop}px)`;
    };
    place();
    // Larger text can wrap a row.
    const watch = new ResizeObserver(place);
    watch.observe(list.current!);
    return () => watch.disconnect();
  }, [selected]);

  return (
    <div className="wk-log">
      <i ref={plate} className="wk-log-plate" hidden={selected < 0} />
      <ol
        ref={list}
        className="wk-log-list"
        role="list"
        aria-label="Working sets"
      >
        {entry.sets.map((set, i) => {
          const active = i === selected;
          const logged = isLogged(set);
          const skipped = set === "skip";
          const draft = set === null ? draftAt(i) : null;
          const value = logged
            ? { kg: set.kg, reps: set.reps }
            : draft && { kg: parseKg(draft.kg), reps: draftReps(draft) };
          // A weight nobody has chosen yet is only missing where it is asked.
          const bare = !active && value?.kg === null;

          const detail = (
            logged
              ? [
                  formatSides(set),
                  set.partial && "One side",
                  set.stop && STOP_SHORT[set.stop],
                ]
              : draft
                ? [
                    draft.side === "unequal" &&
                      `L ${draft.left.trim() || "–"}, R ${draft.right.trim() || "–"}`,
                    draft.side === "one" && "One side",
                  ]
                : []
          )
            .filter(Boolean)
            .join(", ");

          const rir = logged ? set.rir : draft?.rir;
          const text = !value
            ? "Skipped"
            : bare
              ? `${value.reps ?? "–"} reps`
              : `${value.kg === null ? "– kg" : formatLoad(entry, value.kg)} × ${value.reps ?? "–"}`;
          const status = logged
            ? "logged"
            : skipped
              ? "skipped"
              : active
                ? "current"
                : "planned";
          const before = previousEntry?.sets[i];
          const last = isLogged(before)
            ? [formatSet(entry, before, false), speakSides(before)]
                .filter(Boolean)
                .join(", ")
            : "not logged";

          return (
            <li key={i}>
              <button
                ref={active ? rowRef : undefined}
                type="button"
                className="wk-log-row"
                data-state={logged ? "logged" : (set ?? "open")}
                aria-current={active || undefined}
                aria-label={`Set ${i + 1}, ${status}. ${text}${typeof rir === "number" ? `, ${formatRir(rir)} in reserve` : ""}${detail ? `, ${detail}` : ""}. Last time ${last}`}
                onClick={() => !active && select(i)}
              >
                <span className="wk-log-idx" aria-hidden>
                  {i + 1}
                </span>
                <span className="wk-log-main">
                  {value && !bare ? (
                    <LoadReps bodyweight={bodyweight} {...value} />
                  ) : (
                    <span className="wk-log-text">{text}</span>
                  )}
                  {detail && <span className="wk-log-sub">{detail}</span>}
                </span>
                {typeof rir === "number" && (
                  <span className="wk-log-rir">{formatRir(rir)} RIR</span>
                )}
                {/* Always there, so a check never moves the row. */}
                <span className="wk-log-mark" aria-hidden>
                  {skipped ? (
                    <Minus size={16} strokeWidth={2.25} />
                  ) : (
                    <Check
                      className="wk-log-tick"
                      size={20}
                      strokeWidth={2.5}
                    />
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
