import { useState } from "react";
import { Sheet } from "../app/ui";
import { exercise, type WorkoutProps } from "../model";
import Workout from "../Workout";
import { loadDrafts, saveDrafts } from "./drafts";
import { plannedSlot, swapChoices, swapToday } from "./swap";
import "./swap.css";

export default function ActiveWorkout(props: WorkoutProps) {
  const { state, onChange } = props;
  const session = state.active!;
  const [picker, setPicker] = useState<number | null>(null);
  const index = picker ?? session.index;
  const current = session.entries[index];
  const planned = plannedSlot(state, index);
  const choices = swapChoices(state, index);
  const choose = (exerciseId: string) => {
    const next = swapToday(state, index, exerciseId);
    if (!next) return;
    const drafts = loadDrafts(session);
    current.sets.forEach((_, i) => delete drafts[`${current.slot.id}:${i}`]);
    saveDrafts(next, drafts);
    setPicker(null);
    onChange(next);
  };
  // Remount only when the exercise list changes. A previous Undo or editor
  // must never write the old movement's load onto its replacement.
  return (
    <>
      <Workout
        key={JSON.stringify(session.entries.map((e) => e.slot.exerciseId))}
        {...props}
        onSwap={choices.length ? setPicker : undefined}
      />
      {picker !== null && current && planned && (
        <Sheet title="Swap for today" onClose={() => setPicker(null)}>
          <p className="fl-sheet-note">
            Replace {exercise(current.slot.exerciseId).name} for this workout
            only. Your plan stays the same.
          </p>
          <div className="swap-choices">
            {choices.map((item) => (
              <button
                type="button"
                key={item.id}
                onClick={() => choose(item.id)}
              >
                <span>
                  {item.name}
                  <small>
                    {item.id === planned.exerciseId
                      ? "Planned exercise"
                      : item.type}
                  </small>
                </span>
                <span>
                  {item.id === planned.exerciseId ? "Restore" : "Use today"}
                </span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}
