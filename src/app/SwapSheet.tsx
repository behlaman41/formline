import { useState } from "react";
import type { Exercise, Session } from "../model";
import { exercise } from "../model";
import { needs, pattern } from "../movements";
import {
  daysWith,
  planChoices,
  slotIn,
  swapFromNowOn,
  undoPlanSwap,
} from "../plan-swap";
import {
  accessoryNames,
  equipmentNames,
  hiddenBySetup,
} from "../setup/equipment";
import { swapChoices, swapToday } from "../workout/swap";
import "../workout/swap.css";
import { useApp } from "./context";
import { isLogged, muscleName, plural } from "./data";
import { go } from "./route";
import { Chevron } from "./Screen";
import { Sheet } from "./ui";

type Length = "today" | "always";

const listed = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** "Barbell, flat bench": what to look for in the gym. */
const equipmentOf = (item: Exercise) =>
  [
    equipmentNames[item.type],
    ...needs(item.id).map((need) => accessoryNames[need].toLowerCase()),
  ].join(", ");

function Choices({
  title,
  items,
  action,
  tone = "quiet",
  onPick,
}: {
  title?: string;
  items: Exercise[];
  action: string;
  tone?: "featured" | "restore" | "quiet";
  onPick: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <>
      {title && (
        <h3
          className={
            tone === "featured" ? "swap-label is-featured" : "swap-label"
          }
        >
          {title}
        </h3>
      )}
      <div
        className={
          tone === "quiet" ? "swap-choices" : `swap-choices is-${tone}`
        }
      >
        {items.map((item, index) => (
          <button
            type="button"
            key={item.id}
            className={
              tone === "featured" && index === 0 ? "is-best" : undefined
            }
            onClick={() => onPick(item.id)}
          >
            <span className="swap-choice-text">
              <span className="swap-choice-name">{item.name}</span>{" "}
              <small>{equipmentOf(item)}</small>
            </span>{" "}
            <span className="swap-choice-action">{action}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** Swaps one planned exercise, for the open workout or from now on. */
export function SwapSheet({
  slotId,
  prefer = "today",
  onToday,
  onClose,
}: {
  slotId: string;
  /** What to show first. Today needs an open workout with nothing logged. */
  prefer?: Length;
  /** The workout screen saves its own changes, without a message. */
  onToday?: (session: Session) => void;
  onClose: () => void;
}) {
  const { state, act } = useApp();
  const { plan, active } = state;
  const planned = slotIn(plan, slotId);
  const index = active?.entries.findIndex((e) => e.slot.id === slotId) ?? -1;
  const entry = active?.entries[index];
  const logged = !!entry?.sets.some(isLogged);
  const both = !!entry && !logged;
  const [chosen, setChosen] = useState<Length>(prefer);
  const [avoid, setAvoid] = useState(true);
  if (!planned) return null;

  const from = planned.exerciseId;
  const { name, muscleGroup, type } = exercise(from);
  const length = both ? chosen : "always";
  const always = length === "always";
  const { swaps, avoided, elsewhere } = planChoices(state, from, slotId);
  const today = both ? swapChoices(state, index) : [];
  const options = always
    ? swaps.map((s) => s.exercise)
    : today.filter((x) => x.id !== from);
  const close = options.filter((x) => pattern(x.id) === pattern(from));
  const other = options.filter((x) => pattern(x.id) !== pattern(from));
  const hidden = hiddenBySetup(plan.profile, muscleGroup, from);
  const next = plan.days.find((day) => day.id === state.nextDayId);
  const waiting =
    !active &&
    !state.blockComplete &&
    next?.slots.some((slot) => slot.id === slotId);
  const owned = type !== "bodyweight" || needs(from).length > 0;

  const pickToday = (id: string) => {
    onClose();
    if (onToday) {
      const session = swapToday(state, index, id);
      if (session) onToday(session);
    } else
      act(
        id === from
          ? `${name} is back for today`
          : `${exercise(id).name} replaces ${name} today`,
        (s) => {
          const session = swapToday(s, index, id);
          return session ? { ...s, active: session } : s;
        },
      );
  };
  const pickAlways = (id: string, exclude: boolean) => {
    onClose();
    act(
      `${exercise(id).name} replaces ${name} from now on`,
      (s) => swapFromNowOn(s, from, id, { avoid: exclude, opened: slotId }),
      undoPlanSwap,
    );
  };
  const pick = (id: string) => (always ? pickAlways(id, avoid) : pickToday(id));
  const action = always ? "Use" : "Use today";

  return (
    <Sheet
      title={`Swap ${name}`}
      onClose={onClose}
      footer={
        always ? (
          <div className="swap-avoid-foot">
            <div className="fl-card swap-avoid-card">
              <label className="fs-switch-row">
                <span>
                  <b>
                    {owned
                      ? `My gym doesn’t have ${name}`
                      : `Don’t suggest ${name} again`}
                  </b>
                  <small>
                    Leaves it out of new plans and swaps. You can allow it again
                    in Plan.
                  </small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={avoid}
                  onChange={(event) => setAvoid(event.target.checked)}
                />
                <i aria-hidden />
              </label>
            </div>
          </div>
        ) : undefined
      }
    >
      <div className="swap-root">
        {both && (
          <div className="swap-duration">
            <div
              className="fl-segment swap-segment"
              role="group"
              aria-label="How long"
            >
              {(
                [
                  ["today", "Just today"],
                  ["always", "From now on"],
                ] as const
              ).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={length === value}
                  onClick={() => setChosen(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="fl-sheet-note swap-note">
          {always
            ? `Changes ${listed(daysWith(plan, from).map((day) => day.name))} from now on. Your block and history carry on as they are.`
            : "Changes this workout only. Your plan stays the same."}
          {always &&
            logged &&
            " You’ve logged sets in the open workout, so that one stays as it is."}
          {always &&
            waiting &&
            ` Only need it once? Start ${next!.name}, then swap it there.`}
        </p>
        {!always && entry!.slot.exerciseId !== from && (
          <Choices
            title="In your plan"
            items={[exercise(from)]}
            action="Restore"
            tone="restore"
            onPick={pick}
          />
        )}
        <Choices
          title={close.length === 1 ? "Closest match" : "Closest matches"}
          items={close}
          action={action}
          tone="featured"
          onPick={pick}
        />
        {!close.length && other.length > 0 && (
          <p className="fl-hint swap-callout">
            Nothing available does the same movement. These train the same
            muscle.
          </p>
        )}
        <Choices
          title="Same muscle, different movement"
          items={other}
          action={action}
          onPick={pick}
        />
        {!options.length && (
          <p className="fl-hint swap-callout">
            Nothing else you can do trains your{" "}
            {muscleName(muscleGroup).toLowerCase()} directly.
          </p>
        )}
        {always && elsewhere.length > 0 && (
          <p className="fl-hint swap-meta">
            Not listed because another workout already has it:{" "}
            {listed(
              elsewhere.map(
                ({ exercise: x, day }) => `${x.name} (${day.name})`,
              ),
            )}
            .
          </p>
        )}
        {hidden > 0 && (
          <p className="fl-hint swap-equipment">
            {plural(hidden, "close match", "close matches")} hidden by your
            equipment setup.{" "}
            {active ? (
              "You can change it in Plan after this workout."
            ) : (
              <button
                type="button"
                className="fl-link swap-equipment-link"
                onClick={() => {
                  onClose();
                  go("edit", "equipment");
                }}
              >
                Change equipment
              </button>
            )}
          </p>
        )}
        {always && avoided.length > 0 && (
          <details className="fl-target swap-avoided">
            <summary>
              <span className="fl-row-text">
                <strong>Exercises you avoid</strong>
                <span>Choosing one allows it again</span>
              </span>
              <Chevron />
            </summary>
            <div className="swap-avoided-body">
              <Choices
                items={avoided}
                action="Use"
                // Going back to an exercise says nothing against the one it replaces.
                onPick={(id) => pickAlways(id, false)}
              />
            </div>
          </details>
        )}
      </div>
    </Sheet>
  );
}
