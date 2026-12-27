import { Check, Minus } from "lucide-react";
import type { Ref } from "react";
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
  selected: number;
  draft: Draft | null | undefined;
  select: (i: number) => void;
  rowRef: Ref<HTMLButtonElement>;
}

function LoadReps({
  entry,
  kg,
  reps,
}: {
  entry: Entry;
  kg: number | null;
  reps: number | null;
}) {
  const bw = isBodyweight(entry);
  return (
    <span className="wk-log-load">
      {kg === null ? (
        <>
          <span className="wk-log-missing">–</span>
          <span className="wk-log-unit"> kg</span>
        </>
      ) : bw && kg === 0 ? (
        <span className="wk-log-bw">BW</span>
      ) : (
        <>
          {bw && <span className="wk-log-bw">BW+</span>}
          <span className="wk-log-num">{formatNumber(kg)}</span>
          <span className="wk-log-unit"> kg</span>
        </>
      )}
      <span className="wk-log-x"> × </span>
      {reps === null ? (
        <span className="wk-log-missing">–</span>
      ) : (
        <span className="wk-log-num">{reps}</span>
      )}
    </span>
  );
}

export default function SetLog({
  entry,
  previousEntry,
  selected,
  draft,
  select,
  rowRef,
}: SetLogProps) {
  const bodyweight = isBodyweight(entry);
  const targetText =
    `${entry.target.kg === null ? "" : `${formatLoad(entry, entry.target.kg)} × `}${entry.target.reps}${entry.target.kg === null ? " reps" : ""}`.trim();

  return (
    <ol className="wk-log-list" aria-label="Working sets">
      {entry.sets.map((set, i) => {
        const active = i === selected;
        const logged = isLogged(set);
        const skipped = set === "skip";
        const before = previousEntry?.sets[i];
        const hasBefore = isLogged(before);
        const live = active && set === null && !!draft;
        const liveKg = live ? parseKg(draft.kg) : null;
        const liveReps = live ? draftReps(draft) : null;

        const loggedDetail = logged
          ? [
              formatSides(set),
              set.partial && "One side",
              set.stop && STOP_SHORT[set.stop],
            ]
              .filter(Boolean)
              .join(", ")
          : "";

        const liveDetail = live
          ? [
              draft.side === "unequal" &&
                `L ${draft.left.trim() || "–"}, R ${draft.right.trim() || "–"}`,
              draft.side === "one" && "One side",
            ]
              .filter(Boolean)
              .join(", ")
          : "";

        const lastNote = hasBefore
          ? `Last ${formatSet(entry, before)}${before.sides ? ` · ${formatSides(before)}` : ""}`
          : "";

        const subText = logged
          ? loggedDetail
          : live
            ? [liveDetail, lastNote].filter(Boolean).join(" · ")
            : active && set === null
              ? lastNote
              : "";

        const pendingDisplay = hasBefore
          ? `Last ${formatSet(entry, before)}`
          : entry.target.kg !== null
            ? `${formatLoad(entry, entry.target.kg)} × ${entry.target.reps}`
            : bodyweight
              ? `BW × ${entry.target.reps}`
              : `${entry.target.reps} reps`;

        const rir = logged ? set.rir : live ? draft.rir : null;
        const todayText = logged
          ? formatSet(entry, set)
          : live
            ? `${liveKg === null ? "– kg" : formatLoad(entry, liveKg)} × ${liveReps ?? "–"}`
            : skipped
              ? "Skipped"
              : targetText;

        const status = logged
          ? "logged"
          : skipped
            ? "skipped"
            : active
              ? "current"
              : "planned";

        const ariaDetail = logged ? loggedDetail : liveDetail;
        const lastAria = hasBefore
          ? [formatSet(entry, before, false), speakSides(before)]
              .filter(Boolean)
              .join(", ")
          : "not logged";

        const ariaLabel = `Set ${i + 1}, ${status}. ${todayText}${typeof rir === "number" ? `, ${formatRir(rir)} in reserve` : ""}${ariaDetail ? `, ${ariaDetail}` : ""}. Last time ${lastAria}`;

        return (
          <li key={i} className="wk-log-item">
            <button
              ref={active ? rowRef : undefined}
              type="button"
              className="wk-log-row"
              data-state={logged ? "logged" : (set ?? "open")}
              aria-current={active || undefined}
              aria-label={ariaLabel}
              onClick={() => !active && select(i)}
            >
              <span className="wk-log-left">
                <span className="wk-log-idx" aria-hidden>
                  {i + 1}
                </span>
                <span className="wk-log-main">
                  {logged ? (
                    <LoadReps entry={entry} kg={set.kg} reps={set.reps} />
                  ) : live ? (
                    <LoadReps entry={entry} kg={liveKg} reps={liveReps} />
                  ) : skipped ? (
                    <span className="wk-log-skip-val">Skipped</span>
                  ) : (
                    <span className="wk-log-pending-val">{pendingDisplay}</span>
                  )}
                  {subText && <span className="wk-log-sub">{subText}</span>}
                </span>
              </span>

              <span className="wk-log-right">
                {typeof rir === "number" && (
                  <span className="wk-log-rir">
                    <span className="wk-log-rir-num">{formatRir(rir)}</span> RIR
                  </span>
                )}
                {active ? (
                  <span className="wk-log-pill">Editing</span>
                ) : logged ? (
                  <span className="wk-log-tick" aria-hidden>
                    <Check size={12} strokeWidth={2.6} />
                  </span>
                ) : skipped ? (
                  <span className="wk-log-skip-mark" aria-hidden>
                    <Minus size={12} strokeWidth={2.4} />
                  </span>
                ) : (
                  <span className="wk-log-pending-tag">Pending</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
