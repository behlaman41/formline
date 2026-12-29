import { Check, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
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
import { planWarnings } from "../planning/explain";
import {
  accessoryNames,
  equipmentNames,
  hiddenBySetup,
} from "../setup/equipment";
import { whenIdle } from "../setup/plan-facts";
import { afterFrame } from "../ui/frame";
import { SwitchRow } from "../ui/marks";
import { Segments } from "../ui/Segmented";
import { swapChoices, swapToday } from "../workout/swap";
import "../workout/swap.css";
import { useApp } from "./context";
import { isLogged, muscleName, plural } from "./data";
import { go } from "./route";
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

/**
 * One replacement: the lift, and at the right edge what a tap does with it. The
 * answer shows on the very next frame, before anything else is worked out.
 */
function Choice({
  item,
  verb,
  spoken = verb,
  onPick,
}: {
  item: Exercise;
  verb: string;
  spoken?: string;
  onPick: (id: string) => void;
}) {
  const [picked, setPicked] = useState(false);
  return (
    <button
      type="button"
      data-picked={picked || undefined}
      aria-label={`${spoken} ${item.name} ${equipmentOf(item)}`}
      onClick={() => {
        setPicked(true);
        onPick(item.id);
      }}
    >
      <span className="swap-choice-name">{item.name}</span>
      <small>{equipmentOf(item)}</small>
      <span className="swap-choice-verb">
        <span>{verb}</span>
        <Check size={18} strokeWidth={2.4} aria-hidden />
      </span>
    </button>
  );
}

/** No row stands out: nothing is chosen until one is tapped. */
function Choices({
  title,
  items,
  verb,
  spoken,
  onPick,
}: {
  title?: string;
  items: Exercise[];
  /** What the tap does with the lift it names. */
  verb: string;
  /** The same for someone who does not see what is around the list. */
  spoken?: string;
  onPick: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <>
      {title && <h3 className="swap-label">{title}</h3>}
      <div className="swap-choices">
        {items.map((item) => (
          <Choice
            key={item.id}
            item={item}
            verb={verb}
            spoken={spoken}
            onPick={onPick}
          />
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
  onLasting,
  onClose,
  onBack,
}: {
  slotId: string;
  /** What to show first. Today needs an open workout with nothing logged. */
  prefer?: Length;
  /** The workout screen saves its own changes, without a message. */
  onToday?: (session: Session) => void;
  /** Lets the screen behind show the result where the change happened. */
  onLasting?: (from: string, to: string) => void;
  onClose: () => void;
  /** Leads back to the sheet it was opened from, if there was one. */
  onBack?: () => void;
}) {
  const { state, act } = useApp();
  const { plan, baseline, active } = state;
  const planned = slotIn(plan, slotId);
  const index = active?.entries.findIndex((e) => e.slot.id === slotId) ?? -1;
  const entry = active?.entries[index];
  const logged = !!entry?.sets.some(isLogged);
  const both = !!entry && !logged;
  const [chosen, setChosen] = useState<Length>(prefer);
  const [avoid, setAvoid] = useState(true);
  const from = planned?.exerciseId;
  const length = both ? chosen : "always";
  const always = length === "always";

  // Leaving an exercise out means a new look at the whole week. It is the same
  // for every replacement, so it is ready before one is chosen.
  useEffect(() => {
    if (!always || !avoid || !from) return;
    const stops = [plan, baseline].map((p) =>
      whenIdle(() => {
        const { excluded } = p.profile;
        if (!excluded.includes(from))
          planWarnings({
            ...p,
            profile: { ...p.profile, excluded: [...excluded, from] },
          });
      }),
    );
    return () => stops.forEach((stop) => stop());
  }, [always, avoid, from, plan, baseline]);

  /** What the sheet showed when a replacement was chosen. */
  const picked = useRef<ReactNode>(null);
  const shown = useRef<ReactNode>(null);
  const latest = useRef(onClose);
  latest.current = onClose;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  /**
   * The change is made and stored at once, and the row answers in the next
   * frame. Right after it the screen behind is drawn with the change as the
   * sheet leaves: that is one layout, at the start of a frame, and never an old
   * plan without a sheet.
   */
  const apply = (change: (draw: (show: () => void) => void) => void) => {
    if (picked.current) return;
    picked.current = shown.current;
    let show = () => {};
    change((work) => (show = work));
    afterFrame(() =>
      // Drawn now, while it has the frame to itself.
      flushSync(() => {
        show();
        if (here.current) latest.current();
      }),
    );
  };

  // The lift can go while this is open, as when another device changes the plan.
  const gone = !planned && !picked.current;
  useEffect(() => {
    if (gone) latest.current();
  }, [gone]);

  if (picked.current) return picked.current;
  if (!planned || !from) return null;

  const { name, muscleGroup } = exercise(from);
  const { swaps, avoided, elsewhere } = planChoices(state, from, slotId);
  const today = both ? swapChoices(state, index) : [];
  const options = always
    ? swaps.map((s) => s.exercise)
    : today.filter((x) => x.id !== from);
  const near = options.filter((x) => pattern(x.id) === pattern(from));
  const other = options.filter((x) => pattern(x.id) !== pattern(from));
  const hidden = hiddenBySetup(plan.profile, muscleGroup, from);
  const next = plan.days.find((day) => day.id === state.nextDayId);
  const waiting =
    !active &&
    !state.blockComplete &&
    next?.slots.some((slot) => slot.id === slotId);

  const pickToday = (id: string) =>
    apply((draw) => {
      if (onToday) {
        const session = swapToday(state, index, id);
        if (session) onToday(session);
      } else
        act(
          id === from
            ? `${name} is back for today`
            : `Replaced ${name} for today`,
          (s) => {
            const session = swapToday(s, index, id);
            return session ? { ...s, active: session } : s;
          },
          undefined,
          `slot:${slotId}`,
          draw,
        );
    });
  const pickAlways = (id: string, exclude: boolean) =>
    apply((draw) => {
      onLasting?.(from, id);
      const days = daysWith(plan, from).length;
      const back = plan.profile.excluded.includes(id);
      act(
        // Said at the new lift, so only what it stands for needs a name.
        [
          `Replaced ${name}`,
          days > 1 && ` in ${days} workouts`,
          exclude && " and excluded it",
          back && `. ${exercise(id).name} is allowed again`,
        ]
          .filter(Boolean)
          .join(""),
        (s) => swapFromNowOn(s, from, id, { avoid: exclude, opened: slotId }),
        undoPlanSwap,
        `slot:${slotId}`,
        draw,
      );
    });
  const pick = (id: string) => (always ? pickAlways(id, avoid) : pickToday(id));

  return (shown.current = (
    <Sheet title={`Swap ${name}`} onClose={onClose} onBack={onBack}>
      <div className={both ? "swap-root is-scoped" : "swap-root"}>
        <div className="swap-scope">
          {both && (
            <Segments<Length>
              label="How long"
              options={[
                { value: "today", label: "Just today" },
                { value: "always", label: "From now on" },
              ]}
              value={length}
              onChange={setChosen}
            />
          )}
          <p>
            {always
              ? `Changes ${listed(daysWith(plan, from).map((day) => day.name))}.`
              : "Clears unlogged inputs for this lift. Your plan stays the same."}
            {always && logged && " This workout stays unchanged."}
          </p>
          {always && (
            <div className="swap-exclude">
              <SwitchRow
                title={`Exclude ${name}`}
                note="Not suggested again until you allow it in Plan."
                checked={avoid}
                onChange={setAvoid}
              />
            </div>
          )}
        </div>
        {!always && entry!.slot.exerciseId !== from && (
          <Choices
            title="In your plan"
            items={[exercise(from)]}
            verb="Restore"
            onPick={pick}
          />
        )}
        <Choices
          title={near.length === 1 ? "Closest match" : "Closest matches"}
          items={near}
          verb="Use"
          onPick={pick}
        />
        <Choices
          title="Same muscle, different movement"
          items={other}
          verb="Use"
          onPick={pick}
        />
        {!options.length && (
          <p className="swap-meta">
            Nothing else you can do trains your{" "}
            {muscleName(muscleGroup).toLowerCase()} directly.
          </p>
        )}
        {always && waiting && (
          <p className="swap-meta">
            Only want this once? Start {next!.name} first.
          </p>
        )}
        {always && elsewhere.length > 0 && (
          <p className="swap-meta">
            Already in another workout:{" "}
            {listed(
              elsewhere.map(
                ({ exercise: x, day }) => `${x.name} (${day.name})`,
              ),
            )}
            .
          </p>
        )}
        {hidden > 0 && (
          <p className="swap-meta">
            {plural(hidden, "close match", "close matches")} hidden by your
            equipment setup.{" "}
            {active ? (
              "You can change it in Plan after this workout."
            ) : (
              <button
                type="button"
                className="ui-quiet"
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
          <details className="swap-avoided">
            <summary>
              <span>Exercises you avoid · {avoided.length}</span>
              <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
            </summary>
            {/* Going back to an exercise says nothing against the one it replaces. */}
            <p className="swap-meta">
              Using one allows it again. {name} stays allowed too.
            </p>
            <Choices
              items={avoided}
              verb="Use"
              spoken="Allow and use"
              onPick={(id) => pickAlways(id, false)}
            />
          </details>
        )}
      </div>
    </Sheet>
  ));
}
