import { Notes } from "../notes";
import { canDelayDeload, scheduleDeload } from "../session";
import { useApp } from "./context";
import { isDeload } from "./data";
import { Sheet } from "./ui";

export function DeloadSheet({ onClose }: { onClose: () => void }) {
  const { state, act } = useApp();
  const under = isDeload(state);
  const options: {
    when: "next" | "later" | "skip";
    label: string;
    note: string;
  }[] = [];
  if (!under && (state.skipDeload || state.buildingPasses !== state.pass))
    options.push({
      when: "next",
      label: "Go lighter next week",
      note: `Finish week ${state.pass}, then deload.`,
    });
  if (canDelayDeload(state))
    options.push({
      when: "later",
      label: "Build for one more week",
      note: `Deload after week ${state.buildingPasses + 1}.`,
    });
  if (!state.skipDeload)
    options.push({
      when: "skip",
      label: under ? "End the block now" : "Skip the deload",
      note: under
        ? "Leave the rest of this lighter week."
        : `The block ends after week ${state.buildingPasses}.`,
    });

  const now = state.skipDeload
    ? `No deload is planned. The block ends after week ${state.buildingPasses}.`
    : under
      ? "You’re in the lighter week now."
      : `Your lighter week comes after week ${state.buildingPasses}.`;

  return (
    <Sheet title="Deload timing" onClose={onClose}>
      <div className="nt-body fl-sheet-notes">
        <p className="nt-lead">{now}</p>
        <Notes
          items={[
            "A week is one trip through your workouts, however long it takes.",
            "A deload cuts sets and effort so you start the next block fresh.",
            "Move it earlier if several muscles stay sore or performance keeps slipping.",
          ]}
        />
      </div>
      {state.active ? (
        <p className="fl-note">
          Finish your current workout to change the timing.
        </p>
      ) : (
        <div className="fl-card">
          {options.map(({ when, label, note }) => (
            <button
              key={when}
              className="fl-row"
              onClick={() => {
                act("Deload timing changed", (s) => scheduleDeload(s, when));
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
    </Sheet>
  );
}
