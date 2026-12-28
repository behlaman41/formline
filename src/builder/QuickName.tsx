import { ChevronRight } from "lucide-react";
import { useState } from "react";
import type { Day } from "../model";
import { dayMinutes, plural } from "../planning/dose";
import { Mark } from "../ui/marks";
import { Sheet } from "../ui/Sheet";
import { shapes, type Shape } from "./lifts";
import { counted, type Draft } from "./model";

/** Days whose lifts an empty day can take. */
export const sourcesFor = (draft: Draft, target: Day): Day[] =>
  target.slots.length
    ? []
    : draft.plan.days.filter((day) => day !== target && day.slots.length > 0);

/**
 * Names an empty day in one tap, or fills it with a copy. On a day with lifts
 * the same buttons open the lifts for a shape and leave its name alone.
 */
export function QuickName({
  naming,
  open,
  copies,
  onShape,
  onMore,
  onCopy,
}: {
  naming: boolean;
  /** The shape whose lifts come first now. */
  open: Shape | undefined;
  /** False while no other day has anything to copy. */
  copies: boolean;
  onShape: (shape: Shape) => void;
  onMore: () => void;
  onCopy: () => void;
}) {
  const near: Shape[] = ["Upper", "Lower"];
  const other = open && !near.includes(open) ? open : undefined;
  return (
    <div
      className="sb-quick"
      role="group"
      aria-label={naming ? "Start this day" : "Lifts to show first"}
    >
      {near.map((shape) => (
        <button
          type="button"
          key={shape}
          aria-pressed={open === shape || (naming ? undefined : false)}
          onClick={() => onShape(shape)}
        >
          {shape}
        </button>
      ))}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={other && `More, ${other} is open`}
        data-open={other && true}
        onClick={onMore}
      >
        More
      </button>
      {copies && (
        <button type="button" aria-haspopup="dialog" onClick={onCopy}>
          Copy day
        </button>
      )}
    </div>
  );
}

/** Every shape, for a day that keeps its name. */
export function ShortlistSheet({
  open,
  onShape,
  onClose,
}: {
  open: Shape | undefined;
  onShape: (shape: Shape) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Lifts to show first" view="shortlist" onClose={onClose}>
      <div className="ui-chips" role="group" aria-label="Kinds of day">
        {shapes.map((shape) => (
          <button
            type="button"
            className="ui-chip"
            key={shape}
            aria-pressed={open === shape}
            onClick={() => onShape(shape)}
          >
            <span>{shape}</span>
            <Mark />
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export function NameSheet({
  draft,
  day,
  onShape,
  onName,
  onBack,
  onClose,
}: {
  draft: Draft;
  day: Day;
  onShape: (shape: Shape) => void;
  onName: (name: string) => void;
  onBack?: () => void;
  onClose: () => void;
}) {
  const supplied = draft.shapes[day.id];
  const plain = /^Day \d+$/.test(day.name);
  const [text, setText] = useState(supplied || plain ? "" : day.name);
  const name = text.trim();
  return (
    <Sheet
      title="Name this day"
      view="name"
      onBack={onBack}
      onClose={onClose}
      footer={
        <button
          type="submit"
          form="sb-name"
          className="ui-primary"
          disabled={!name}
        >
          Save name
        </button>
      }
    >
      <div className="ui-chips" role="group" aria-label="Common names">
        {shapes.map((shape) => (
          <button
            type="button"
            className="ui-chip"
            key={shape}
            aria-pressed={supplied === shape}
            onClick={() => onShape(shape)}
          >
            <span>{shape}</span>
            <Mark />
          </button>
        ))}
      </div>
      <form
        id="sb-name"
        className="sb-name"
        onSubmit={(event) => {
          event.preventDefault();
          if (name) onName(name);
        }}
      >
        <label htmlFor="sb-name-field">Or your own name</label>
        <input
          id="sb-name-field"
          className="ui-input"
          value={text}
          maxLength={40}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => setText(event.target.value)}
        />
      </form>
    </Sheet>
  );
}

export function CopySheet({
  draft,
  day,
  onCopy,
  onBack,
  onClose,
}: {
  draft: Draft;
  day: Day;
  onCopy: (sourceId: string) => void;
  onBack?: () => void;
  onClose: () => void;
}) {
  const { days } = counted(draft.plan);
  return (
    <Sheet title="Copy a day" view="copy" onBack={onBack} onClose={onClose}>
      <div className="sb-rows">
        {sourcesFor(draft, day).map((source) => {
          const at = draft.plan.days.indexOf(source);
          return (
            <button
              type="button"
              key={source.id}
              onClick={() => onCopy(source.id)}
            >
              <b className="sb-number">{at + 1}</b>
              <span className="ui-row-text">
                <b>{source.name}</b>
                <small>
                  {plural(source.slots.length, "lift")} · ~
                  {dayMinutes(days[at])} min
                </small>
              </span>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

export function MenuSheet({
  copies,
  onName,
  onCopy,
  onSetup,
  onClose,
}: {
  copies: boolean;
  onName: () => void;
  onCopy: () => void;
  onSetup: () => void;
  onClose: () => void;
}) {
  const rows = [
    ["Rename this day", onName],
    ...(copies ? [["Copy another day here", onCopy] as const] : []),
    ["Equipment and time", onSetup],
  ] as const;
  return (
    <Sheet title="Day options" view="menu" onClose={onClose}>
      <div className="sb-rows">
        {rows.map(([title, open]) => (
          <button type="button" key={title} onClick={open}>
            <span className="ui-row-text">
              <b>{title}</b>
            </span>
            <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
          </button>
        ))}
      </div>
    </Sheet>
  );
}
