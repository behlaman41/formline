import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { exercise, type Exercise } from "../model";
import { plural } from "../planning/dose";
import { equipmentNames } from "../setup/equipment";
import { Sheet } from "../ui/Sheet";
import { LiftRow } from "./LiftEditor";
import { tellChange } from "./LiftStatus";
import { swapLift, type BuilderProps } from "./model";
import { repeats } from "./observations";
import { changeOf, minutesOf, range, stepText } from "./slot-edits";
import { lower } from "./week-facts";
import "./day.css";

/**
 * Lifts on one day that do the same job, and what else trains the muscle. It
 * starts from the other lift, and then asks which one that should replace.
 */
export default function Repeats({
  draft,
  update,
  id,
  onOpen,
  onKeep,
  onClose,
  onBack,
}: BuilderProps & {
  id: string;
  onOpen: (dayId: string, slotId: string) => void;
  onKeep: () => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const [other, setOther] = useState<Exercise | null>(null);
  const found = repeats(draft.plan).find((repeat) => repeat.id === id);
  if (!found) return null;
  const { day, muscle, title, sets, slots, others } = found;
  const minutes = minutesOf(draft.plan, day.id);

  if (other)
    return (
      <Sheet
        title={`Use ${other.name}`}
        view={`repeat-${other.id}`}
        onClose={onClose}
        onBack={() => setOther(null)}
      >
        <p className="be-note">
          Which lift should it replace on {day.name}? Its sets stay.
        </p>
        {slots.map((slot) => {
          const lift = exercise(slot.exerciseId);
          const next = swapLift(draft, slot.id, other.id);
          const after = minutesOf(next.plan, day.id);
          return (
            <LiftRow
              key={slot.id}
              lift={lift}
              note={`${plural(slot.sets, "set")} · ${after === minutes ? `~${minutes} min, as now` : `~${minutes} → ~${after} min`}`}
              step={
                slot.increment === undefined
                  ? undefined
                  : stepText({ was: slot.increment, now: other.loadIncrement })
              }
              onPick={() => {
                tellChange(
                  changeOf(draft, next, {
                    text: `${other.name} replaced ${lift.name}`,
                    at: slot.id,
                    dayId: day.id,
                  }),
                );
                update(next);
                onClose();
              }}
            />
          );
        })}
      </Sheet>
    );

  return (
    <Sheet
      title={title}
      view="repeat"
      onClose={onClose}
      onBack={onBack}
      footer={
        <button type="button" className="ui-secondary" onClick={onKeep}>
          Keep as is
        </button>
      }
    >
      <section aria-label={`On ${day.name}`}>
        <h3 className="be-label">
          On {day.name} · {plural(sets, "set")}
        </h3>
        {slots.map((slot) => {
          const lift = exercise(slot.exerciseId);
          return (
            <button
              type="button"
              className="be-row be-day"
              key={slot.id}
              onClick={() => onOpen(day.id, slot.id)}
            >
              <span className="ui-row-text">
                <b>{lift.name}</b>
                <small>
                  {slot.sets} × {range(lift)}
                </small>
              </span>
              <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
            </button>
          );
        })}
      </section>
      {others.length > 0 ? (
        <section aria-label={`Other ${lower(muscle)} lifts`}>
          <h3 className="be-label">Other {lower(muscle)} lifts</h3>
          {others.map((x) => (
            <LiftRow
              key={x.id}
              lift={x}
              note={`${range(x)} · ${equipmentNames[x.type]}`}
              onPick={() => setOther(x)}
            />
          ))}
        </section>
      ) : (
        <p className="be-note">
          Nothing else you can use trains {lower(muscle)} with another movement.
        </p>
      )}
    </Sheet>
  );
}
