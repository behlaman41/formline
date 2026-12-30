import { useState } from "react";
import type { Entry, LoggedSet } from "../model";
import { exercise } from "../model";
import { Choice } from "../ui/Segmented";
import {
  draftFor,
  incrementOf,
  isBodyweight,
  isLogged,
  MAX_KG,
  MAX_REPS,
  parseKg,
  parseReps,
  RIR_OPTIONS,
  step,
  toLogged,
  usesPair,
  type Draft,
} from "../workout/logic";
import { Stepper } from "../workout/parts";
import { Sheet } from "./ui";
import "../workout.css";

/** Corrects one set of a workout that is in History, with the workout's own fields. */
export function EditSet({
  entry,
  index,
  open,
  onSave,
  onClose,
}: {
  entry: Entry;
  index: number;
  /** A workout is open. Its targets were set when it started. */
  open: boolean;
  onSave: (set: LoggedSet | "skip") => void;
  onClose: () => void;
}) {
  const before = entry.sets[index];
  const [draft, setDraft] = useState(() => draftFor(entry, index));
  const [tried, setTried] = useState(false);
  const item = exercise(entry.slot.exerciseId);
  const change = (patch: Partial<Draft>) =>
    setDraft((now) => ({ ...now, ...patch }));
  const kg = parseKg(draft.kg);
  const set = toLogged(entry, draft, before);
  const unequal = draft.side === "unequal";
  const fields = unequal
    ? ([
        ["left", "Left reps", "left"],
        ["right", "Right reps", "right"],
      ] as const)
    : ([
        ["reps", item.isUnilateral ? "Reps per side" : "Reps", "reps"],
      ] as const);
  const wrong = tried && !set;
  const reps = fields.map(([field, label, caption]) => {
    const count = parseReps(draft[field]);
    return (
      <Stepper
        key={field}
        name="reps"
        label={label}
        unit="reps"
        caption={caption}
        value={draft[field]}
        placeholder="–"
        delta={1}
        canLower={count !== null && count > 1}
        invalid={wrong && count === null}
        describedBy={wrong ? "fl-edit-wrong" : undefined}
        inputRef={null}
        onChange={(value) => change({ [field]: value })}
        onStep={(by) => change({ [field]: step(count, by, 1, MAX_REPS) })}
      />
    );
  });
  return (
    <Sheet
      title={`Edit set ${index + 1}`}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="ui-primary"
            onClick={() => {
              if (set) onSave(set);
              else setTried(true);
            }}
          >
            Save set {index + 1}
          </button>
          {isLogged(before) && (
            <button
              type="button"
              className="ui-secondary"
              onClick={() => onSave("skip")}
            >
              Mark as skipped
            </button>
          )}
        </>
      }
    >
      <p className="fl-sheet-note">
        {item.name}. Your next targets and trends follow what you save.
        {open && " The workout in progress keeps its targets."}
      </p>
      <div className="workout fl-edit-set">
        {item.isUnilateral && (
          <Choice
            label="Sides completed"
            options={[
              ["both", "Both sides"],
              ["unequal", "Unequal"],
              ["one", "One side"],
            ]}
            value={draft.side}
            onChange={(side) => {
              if (side === "unequal")
                change({ side, left: draft.reps, right: draft.reps });
              else if (side) change({ side });
            }}
          />
        )}
        <div className="wk-fields" data-sides={draft.side}>
          <Stepper
            name="kg"
            label={isBodyweight(entry) ? "Added weight" : "Weight"}
            unit="kg"
            caption={
              isBodyweight(entry)
                ? "added kg"
                : usesPair(item)
                  ? "kg each"
                  : "kg"
            }
            value={draft.kg}
            placeholder="–"
            delta={incrementOf(entry)}
            canLower={kg !== null && kg > 0}
            invalid={wrong && kg === null}
            describedBy={wrong ? "fl-edit-wrong" : undefined}
            inputRef={null}
            onChange={(value) => change({ kg: value })}
            onStep={(by) => change({ kg: step(kg, by, 0, MAX_KG) })}
          />
          {unequal ? (
            <div className="wk-sides" role="group" aria-label="Reps">
              {reps}
            </div>
          ) : (
            reps
          )}
        </div>
        <div className="wk-rir">
          {wrong ? (
            <p className="wk-error" id="fl-edit-wrong" role="alert">
              {kg === null
                ? `Enter a weight up to ${MAX_KG} kg.`
                : `Enter 1 to ${MAX_REPS} reps.`}
            </p>
          ) : (
            <p className="wk-field-label" aria-hidden>
              <span>Reps left in reserve</span>
              <span>Optional</span>
            </p>
          )}
          <Choice
            label="Reps in reserve"
            apart
            options={RIR_OPTIONS}
            value={draft.rir}
            onChange={(rir) => change({ rir })}
          />
        </div>
      </div>
    </Sheet>
  );
}
