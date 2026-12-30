import { ChevronRight } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { muscleNames } from "../setup/edit";
import { orderNote } from "../setup/order";
import { focusQuietly } from "../ui/focus";
import { Sheet } from "../ui/Sheet";
import { plural } from "../planning/dose";
import { useReorderInFront } from "./in-front";
import LiftEditor from "./LiftEditor";
import {
  dropOldChange,
  LiftStatus,
  tellChange,
  useLastChange,
} from "./LiftStatus";
import { counted, currentDay, type BuilderProps } from "./model";
import {
  changeOf,
  liftOf,
  nameOf,
  placeSlot,
  range,
  suggestedSlots,
  withSlots,
} from "./slot-edits";
import "./day.css";

/** Changing the order: first the lift, then the number it gets. */
type Reordering = { slotId?: string } | null;

const itemOf = (id: string) => `[data-item="${CSS.escape(id)}"]`;
const rowOf = (id: string) => `${itemOf(id)} .bd-lift`;

/** The lifts of the current day in training order. The screen around it names
    the day and holds everything that leads elsewhere. */
export default function Day(props: BuilderProps) {
  const { draft, update } = props;
  const day = currentDay(draft);
  const { slots } = day;
  const [editing, setEditing] = useState<string | null>(null);
  const [reordering, setReordering] = useState<Reordering>(null);
  const [ordering, setOrdering] = useState(false);
  const { list, mark, markFront } = useReorderInFront<HTMLDivElement>();
  const change = useLastChange();
  const toggle = useRef<HTMLButtonElement>(null);
  /** Where the list was when a lift was last changed. */
  const before = useRef<number>(null);

  useLayoutEffect(dropOldChange, [day.id]);
  // Another day, or a lift that went meanwhile, leaves nothing to place.
  useEffect(() => {
    setReordering(null);
    setOrdering(false);
  }, [day.id]);

  // On the document, because WebKit gives no focus to a row that was tapped.
  const choosing = !!reordering;
  useEffect(() => {
    if (!choosing) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setReordering(null);
      toggle.current?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", cancel);
    return () => document.removeEventListener("keydown", cancel);
  }, [choosing]);

  const moving = slots.find((s) => s.id === reordering?.slotId);
  const known = counted(draft.plan).days.find((d) => d.id === day.id)!;
  const note = orderNote(known);
  const better = note ? suggestedSlots(draft.plan, day.id) : null;

  const gone =
    change?.dayId === day.id &&
    change.gone !== undefined &&
    !slots.some((s) => s.id === change.at)
      ? change
      : null;
  const rows: (string | (typeof slots)[number])[] = gone
    ? [...slots.slice(0, gone.gone), gone.at, ...slots.slice(gone.gone)]
    : slots;

  const focusRow = (id: string) => {
    const row = list.current?.querySelector<HTMLElement>(rowOf(id));
    if (row) focusQuietly(row);
    return row;
  };
  /** The line where a lift was takes no room once its time is up. The lifts
      below it travel there, and one of them gets the focus Undo had. */
  const closeUp = () => {
    const held = list.current
      ?.querySelector(".bd-gone")
      ?.contains(document.activeElement);
    const next = gone && (slots[gone.gone!] ?? slots.at(-1));
    mark(() => {
      if (!held) return;
      if (next) focusRow(next.id);
      else
        document
          .querySelector<HTMLElement>("main h1[tabindex]")
          ?.focus({ preventScroll: true });
    });
  };
  const status = (
    at: string,
    vacated = false,
    returnTo = rowOf(at),
    key = "status",
  ) => (
    <LiftStatus
      key={key}
      draft={draft}
      update={update}
      at={at}
      vacated={vacated}
      returnTo={returnTo}
      before={before}
      // The line where a lift was goes at once, and the lift takes its place.
      onUndo={() => markFront(at, vacated ? () => focusRow(at) : undefined)}
      onExpire={vacated ? closeUp : undefined}
      className="bd-status"
    />
  );

  const place = (to: number) => {
    if (!moving) return;
    const from = slots.indexOf(moving);
    setReordering(null);
    if (from === to) return;
    const next = { ...draft, plan: placeSlot(draft.plan, moving.id, to) };
    tellChange(
      changeOf(draft, next, {
        text: `Moved from ${from + 1} to ${to + 1}`,
        at: moving.id,
        dayId: day.id,
      }),
    );
    markFront(moving.id, () =>
      focusRow(moving.id)?.scrollIntoView({ block: "nearest" }),
    );
    update(next);
  };
  const press = (id: string, index: number) => {
    if (!reordering) return setEditing(id);
    if (!moving) return setReordering({ slotId: id });
    // The same lift again picks another one instead.
    if (moving.id === id) return setReordering({});
    place(index);
  };
  const applyOrder = () => {
    if (!better) return;
    const next = {
      ...draft,
      plan: withSlots(draft.plan, day.id, better),
    };
    tellChange(
      changeOf(draft, next, {
        text: "Uses the suggested order",
        at: "order",
        dayId: day.id,
      }),
    );
    setOrdering(false);
    mark();
    update(next);
  };

  return (
    <>
      <div className="bd-day" ref={list}>
        {slots.length > 0 && (
          <div className="bd-head">
            <p role="status">
              {moving
                ? `Choose a number for ${nameOf(draft, moving)}`
                : reordering
                  ? "Choose the lift to move"
                  : plural(slots.length, "lift")}
            </p>
            {slots.length > 1 && (
              <button
                type="button"
                className="ui-quiet"
                ref={toggle}
                onClick={() => setReordering(reordering ? null : {})}
              >
                {reordering ? "Cancel" : "Reorder"}
              </button>
            )}
          </div>
        )}
        {rows.length > 0 ? (
          <div className="bd-card">
            <ol
              className="bd-lifts"
              aria-label="Lifts in training order"
              data-mode={moving ? "place" : reordering ? "pick" : undefined}
            >
              {rows.map((slot) => {
                if (typeof slot === "string")
                  return (
                    <li className="bd-gone" key={slot} data-moves={slot}>
                      {status(slot, true)}
                    </li>
                  );
                const index = slots.indexOf(slot);
                const lift = liftOf(slot);
                const name = nameOf(draft, slot);
                const picked = moving?.id === slot.id;
                return (
                  <Fragment key={slot.id}>
                    <li data-item={slot.id} data-moves={slot.id}>
                      <button
                        type="button"
                        className="bd-lift"
                        aria-haspopup={reordering ? undefined : "dialog"}
                        aria-pressed={reordering ? picked : undefined}
                        aria-label={
                          moving && !picked
                            ? `Position ${index + 1}, now ${name}`
                            : undefined
                        }
                        onClick={() => press(slot.id, index)}
                      >
                        <span className="bd-node" aria-hidden>
                          {index + 1}
                        </span>
                        <b>{name}</b>{" "}
                        {lift ? (
                          <>
                            <span className="bd-dose">
                              {/* Large text can put "a side" on its own line. */}
                              {slot.sets} ×{" "}
                              {range(lift).replace("a side", "a\u00a0side")}
                            </span>{" "}
                            <small>{muscleNames[lift.muscleGroup]}</small>
                          </>
                        ) : (
                          <small className="is-uncounted">
                            Uncounted. Choose a lift
                          </small>
                        )}
                        <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
                      </button>
                    </li>
                    {/* Apart from the lift, so that only the lift is in front. */}
                    <li
                      className="bd-said"
                      role="none"
                      data-moves={`${slot.id}:said`}
                    >
                      {status(slot.id)}
                    </li>
                  </Fragment>
                );
              })}
            </ol>
            <div className="bd-ground">
              <div className="bd-edge" data-moves="edge" />
            </div>
          </div>
        ) : (
          <p className="bd-empty">No lifts yet</p>
        )}
        {/* Every day has this place, and only the day it is about may fill it.
            Each has its own, which finds out on the way back what is history. */}
        {status(
          change?.dayId === day.id ? "order" : "",
          false,
          rowOf(slots[0]?.id ?? ""),
          `order:${day.id}`,
        )}
        {note && better && !reordering && (
          <div className="bd-order" data-moves="order">
            <p>{note}</p>
            <button
              type="button"
              className="ui-quiet"
              onClick={() => setOrdering(true)}
            >
              See suggested order
            </button>
          </div>
        )}
      </div>

      {editing && (
        <LiftEditor
          {...props}
          slotId={editing}
          onClose={() => setEditing(null)}
          onChanged={() => {
            before.current =
              list.current?.closest("[data-pane]")?.scrollTop ?? null;
            mark();
          }}
        />
      )}
      {ordering && better && (
        <Sheet
          title="Suggested order"
          onClose={() => setOrdering(false)}
          footer={
            <button type="button" className="ui-primary" onClick={applyOrder}>
              Use this order
            </button>
          }
        >
          <ol className="bd-preview">
            {better.map((slot, i) => {
              const was = slots.findIndex((s) => s.id === slot.id);
              return (
                <li key={slot.id}>
                  <span className="bd-node">{i + 1}</span>
                  <b>{nameOf(draft, slot)}</b>
                  {was !== i && <small>was {was + 1}</small>}
                </li>
              );
            })}
          </ol>
        </Sheet>
      )}
    </>
  );
}
