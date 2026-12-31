import { Notes } from "../notes";
import { canDelayDeload, passProgress, scheduleDeload } from "../session";
import { useApp } from "./context";
import { isDeload } from "./data";
import { Sheet } from "./ui";
import "./today.css";

export function DeloadSheet({ onClose }: { onClose: () => void }) {
  const { state, act } = useApp();
  const under = isDeload(state);
  const options: {
    when: "next" | "later" | "skip";
    label: string;
    note: string;
    /** What it says once it is done. */
    done: string;
  }[] = [];
  if (!under && (state.skipDeload || state.buildingPasses !== state.pass))
    options.push({
      when: "next",
      label: "Deload next week",
      note: `Finish week ${state.pass}, then deload.`,
      done: "Deload moved to next week",
    });
  if (canDelayDeload(state))
    options.push({
      when: "later",
      label: "Build for one more week",
      note: `Deload after week ${state.buildingPasses + 1}.`,
      done: `Deload moved to after week ${state.buildingPasses + 1}`,
    });
  if (!state.skipDeload)
    options.push({
      when: "skip",
      label: under ? "End the block now" : "Skip the deload",
      note: under
        ? "Leave the rest of this deload."
        : `The block ends after week ${state.buildingPasses}.`,
      done: under ? "Block ended" : "Deload skipped",
    });

  const now = state.skipDeload
    ? `No deload (lighter week) is planned. The block ends after week ${state.buildingPasses}.`
    : under
      ? "You’re in the deload (lighter week) now."
      : `Your deload (lighter week) comes after week ${state.buildingPasses}.`;

  return (
    <Sheet title="Deload timing" onClose={onClose}>
      <p className="fl-sheet-note">{now}</p>
      {state.active ? (
        <p className="fl-note">
          Finish your current workout to change the timing.
        </p>
      ) : (
        <div className="fl-card">
          {options.map(({ when, label, note, done }) => (
            <button
              key={when}
              className="fl-row"
              onClick={() => {
                act(done, (s) => scheduleDeload(s, when), undefined, "deload");
                onClose();
              }}
            >
              <span className="fl-row-text">
                <strong>{label}</strong>
                <span>{note}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="td-notes">
        <Notes
          items={[
            "A week is one trip through your workouts, however long it takes.",
            "A deload cuts sets and effort so you start the next block fresh.",
            "Move it earlier if several muscles stay sore or performance keeps slipping.",
            ...(passProgress(state).done > state.doneDayIds.length
              ? ["Earlier deload workouts still count after your edits."]
              : []),
          ]}
        />
      </div>
    </Sheet>
  );
}
