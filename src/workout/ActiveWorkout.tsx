import { useState } from "react";
import { SwapSheet } from "../app/SwapSheet";
import { useApp } from "../app/context";
import { leave } from "../app/route";
import type { WorkoutProps } from "../model";
import Workout from "../Workout";

export default function ActiveWorkout(props: WorkoutProps) {
  const session = props.state.active!;
  const { act } = useApp();
  const [picker, setPicker] = useState<{
    slot: string;
    back: () => void;
  } | null>(null);
  const listKey = JSON.stringify(session.entries.map((e) => e.slot.exerciseId));

  // Remount only when the exercise list changes. A previous Undo or editor
  // must never write the old movement's load onto its replacement.
  return (
    <>
      <Workout
        key={listKey}
        {...props}
        onDiscard={() => {
          leave("today");
          act(
            "Workout discarded",
            (s) => ({ ...s, active: null }),
            undefined,
            "workout",
          );
        }}
        onSwap={(index, back) =>
          setPicker({ slot: session.entries[index].slot.id, back })
        }
      />
      {picker && (
        <SwapSheet
          slotId={picker.slot}
          onToday={props.onChange}
          onClose={() => setPicker(null)}
          onBack={() => {
            setPicker(null);
            picker.back();
          }}
        />
      )}
    </>
  );
}
