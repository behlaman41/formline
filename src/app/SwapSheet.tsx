import { Check, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { Exercise, Session, State } from "../model";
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
import { start } from "../session";
import {
  accessoryNames,
  equipmentNames,
  hiddenBySetup,
} from "../setup/equipment";
import { whenIdle } from "../setup/plan-facts";
import { afterFrame } from "../ui/frame";
import { SwitchRow } from "../ui/marks";
import { Segments } from "../ui/Segmented";
import { LongTitle } from "../builder/LongTitle";
import { loadDrafts } from "../workout/drafts";
import { swapChoices, swapToday } from "../workout/swap";
import "../workout/swap.css";
import { useApp } from "./context";
import { isLogged, muscleName, plural } from "./data";
import { go } from "./route";
import { Sheet } from "./ui";

/** What a swap changes. */
type Scope = "workout" | "plan";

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
      <span className="swap-choice-text">
        <span className="swap-choice-name">{item.name}</span>
        <small>{equipmentOf(item)}</small>
      </span>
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

/**
 * Swaps one planned exercise, in this workout or in every workout that has it.
 * It is the same wherever it is opened, and always says which of the two.
 */
export function SwapSheet({
  slotId,
  prefer = "workout",
  startable = false,
  onToday,
  onLasting,
  onClose,
  onBack,
}: {
  slotId: string;
  /** What to show first. One workout needs nothing logged for it there. */
  prefer?: Scope;
  /** Opened at the next workout, which a swap in it then starts. */
  startable?: boolean;
  /** The workout screen saves its own changes, without a message. */
  onToday?: (session: Session) => void;
  /** Lets the screen behind show the result where the change happened. */
  onLasting?: (from: string, to: string) => void;
  onClose: () => void;
  /** Leads back to the sheet it was opened from, if there was one. */
  onBack?: () => void;
}) {
  const { state, act, begin } = useApp();
  const { plan, baseline, active } = state;
  const planned = slotIn(plan, slotId);
  const starts = startable && !active;
  // As the workout will be once it is started.
  const open = useMemo(
    () => (starts ? start(state, Date.now()) : state),
    [starts, state],
  );
  const index =
    open.active?.entries.findIndex((e) => e.slot.id === slotId) ?? -1;
  const entry = open.active?.entries[index];
  const logged = !!entry?.sets.some(isLogged);
  const both = !!entry && !logged;
  const [chosen, setChosen] = useState<Scope>(prefer);
  const [avoid, setAvoid] = useState(false);
  const from = planned?.exerciseId;
  const scope = both ? chosen : "plan";
  const always = scope === "plan";
  const typed = useMemo(
    () =>
      !!active &&
      Object.keys(loadDrafts(active)).some((key) =>
        key.startsWith(`${slotId}:`),
      ),
    [active, slotId],
  );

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
  const once = both ? swapChoices(open, index) : [];
  const options = always
    ? swaps.map((s) => s.exercise)
    : once.filter((x) => x.id !== from);
  const near = options.filter((x) => pattern(x.id) === pattern(from));
  const other = options.filter((x) => pattern(x.id) !== pattern(from));
  const hidden = hiddenBySetup(plan.profile, muscleGroup, from);
  const days = daysWith(plan, from).map((day) => day.name);
  const own = plan.days.find((day) =>
    day.slots.some((slot) => slot.id === slotId),
  )!;
  const isNext = own.id === state.nextDayId;

  const swapOnce = (id: string) =>
    apply((draw) => {
      const swapped = (s: State) => {
        const session = swapToday(s, index, id);
        return session ? { ...s, active: session } : s;
      };
      if (starts) draw(() => begin(swapped));
      else if (onToday) {
        const session = swapToday(state, index, id);
        if (session) onToday(session);
      } else
        act(
          id === from ? `${name} is back` : `Replaced ${name} in this workout`,
          swapped,
          undefined,
          `slot:${slotId}`,
          draw,
        );
    });
  const swapEverywhere = (id: string) =>
    apply((draw) => {
      onLasting?.(from, id);
      const back = plan.profile.excluded.includes(id);
      act(
        // Said at the new lift, so only what it stands for needs a name.
        [
          `Replaced ${name}`,
          days.length > 1 && ` in ${days.length} workouts`,
          avoid && ". New plans avoid it",
          back && `. ${exercise(id).name} is allowed again`,
        ]
          .filter(Boolean)
          .join(""),
        (s) => swapFromNowOn(s, from, id, { avoid, opened: slotId }),
        undoPlanSwap,
        `slot:${slotId}`,
        draw,
      );
    });
  // The open workout may already have another exercise here. The title names the
  // one that is there, as the button that opened the sheet does.
  const replaced = both ? exercise(entry.slot.exerciseId).name : name;
  const pick = always ? swapEverywhere : swapOnce;
  const verb = always || !starts ? "Use" : "Start";
  const spoken = verb === "Start" ? "Start with" : verb;
  const kept = typed && `What you typed for ${replaced} stays with it`;
  const says = always
    ? [
        !both || starts
          ? `Changes ${listed(days)} from now on.`
          : replaced === name
            ? `Changes this workout, and ${listed(days)} from now on.`
            : `Replaces ${replaced} in this workout, and ${name} in ${listed(days)} from now on.`,
        logged && "This workout stays as it is, because you logged a set.",
        both && kept && `${kept}. Undo brings it back.`,
      ]
    : starts
      ? [`Starts ${own.name} now, with this swap. Your plan stays the same.`]
      : [
          "Changes only this workout. Your plan stays the same.",
          kept && `${kept}. Swapping back brings it back.`,
        ];

  return (shown.current = (
    <Sheet title={`Swap ${replaced}`} onClose={onClose} onBack={onBack}>
      <div className={both ? "swap-root is-scoped" : "swap-root"}>
        <LongTitle>{`Swap ${replaced}`}</LongTitle>
        <div className="swap-scope">
          {both && (
            <Segments<Scope>
              label="What the swap changes"
              options={[
                { value: "workout", label: "This workout" },
                { value: "plan", label: "Every workout" },
              ]}
              value={scope}
              onChange={setChosen}
            />
          )}
          <p>{says.filter(Boolean).join(" ")}</p>
          {always && (
            <div className="swap-exclude">
              <SwitchRow
                title={`Avoid ${name} in future plans`}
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
          verb={verb}
          spoken={spoken}
          onPick={pick}
        />
        <Choices
          title="Same muscle, different movement"
          items={other}
          verb={verb}
          spoken={spoken}
          onPick={pick}
        />
        {!options.length && (
          <p className="swap-meta">
            Nothing else you can do trains your{" "}
            {muscleName(muscleGroup).toLowerCase()} directly.
          </p>
        )}
        {!both && !logged && !state.blockComplete && (
          <p className="swap-meta">
            Only want this once?{" "}
            {isNext ? "Swap it on Today." : `Swap it when ${own.name} is next.`}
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
            <p className="swap-meta">Using one allows it again.</p>
            <Choices
              items={avoided}
              verb="Use"
              spoken="Allow and use"
              onPick={swapEverywhere}
            />
          </details>
        )}
      </div>
    </Sheet>
  ));
}
