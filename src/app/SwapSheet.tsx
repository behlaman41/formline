import { ChevronRight } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
import { SwitchRow } from "../ui/marks";
import { play } from "../ui/motion";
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

/** No row stands out: nothing is chosen until one is tapped. */
function Choices({
  title,
  items,
  action,
  onPick,
}: {
  title?: string;
  items: Exercise[];
  /** Says what the tap does, on every row. */
  action: string;
  onPick: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <>
      {title && <h3 className="swap-label">{title}</h3>}
      <div className="swap-choices">
        {items.map((item) => (
          <button type="button" key={item.id} onClick={() => onPick(item.id)}>
            <span className="swap-choice-name">{item.name}</span>{" "}
            <small>{equipmentOf(item)}</small>{" "}
            <span className="swap-choice-action">{action}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** How tall the sheet is that this one takes over from, if there is one. */
const openHeight = () =>
  document.querySelector<HTMLElement>(".ui-modal[open] > .ui-panel")
    ?.offsetHeight ?? 0;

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

  // Taking over from a shorter sheet, the panel grows from where that ended.
  const root = useRef<HTMLDivElement>(null);
  const [before] = useState(openHeight);
  useLayoutEffect(() => {
    const panel = root.current?.closest<HTMLElement>(".ui-panel");
    const grown = before && panel ? panel.offsetHeight - before : 0;
    if (grown <= 0) return;
    const motion = play(
      panel,
      [{ transform: `translateY(${grown}px)` }, { transform: "none" }],
      "--t-move",
      "--e-move",
    );
    return () => motion?.cancel();
  }, [before]);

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
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  // The change is made and saved at once. The sheet goes a frame later, as it
  // was, because doing both in one frame is more than a phone can draw.
  const leave = () => {
    picked.current = shown.current;
    requestAnimationFrame(() =>
      setTimeout(() => {
        if (here.current) onClose();
      }),
    );
  };

  if (picked.current) return picked.current;
  if (!planned || !from) return null;

  const { name, muscleGroup } = exercise(from);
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
    if (picked.current) return;
    leave();
    onLasting?.(from, id);
    act(
      exclude
        ? `${exercise(id).name} added · ${name} excluded`
        : `${exercise(id).name} replaces ${name}`,
      (s) => swapFromNowOn(s, from, id, { avoid: exclude, opened: slotId }),
      undoPlanSwap,
    );
  };
  const pick = (id: string) => (always ? pickAlways(id, avoid) : pickToday(id));
  const action = !always
    ? "Use today"
    : avoid
      ? "Update + exclude"
      : "Update plan";

  return (shown.current = (
    <Sheet
      title={`Swap ${name}`}
      onClose={onClose}
      onBack={onBack}
      footer={
        always ? (
          <div className="swap-exclude">
            <SwitchRow
              title={`Exclude ${name} from future suggestions`}
              note="You can allow it again in Plan."
              checked={avoid}
              onChange={setAvoid}
            />
          </div>
        ) : undefined
      }
    >
      <div className={both ? "swap-root is-scoped" : "swap-root"} ref={root}>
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
              ? `Updates ${listed(daysWith(plan, from).map((day) => day.name))}.`
              : "Clears unlogged inputs for this lift. Your plan stays the same."}
            {always && logged && " This workout stays unchanged."}
            {always &&
              waiting &&
              ` To swap it once, start ${next!.name} first.`}
          </p>
        </div>
        {!always && entry!.slot.exerciseId !== from && (
          <Choices
            title="In your plan"
            items={[exercise(from)]}
            action="Restore planned lift"
            onPick={pick}
          />
        )}
        <Choices
          title={close.length === 1 ? "Closest match" : "Closest matches"}
          items={close}
          action={action}
          onPick={pick}
        />
        <Choices
          title="Same muscle, different movement"
          items={other}
          action={action}
          onPick={pick}
        />
        {!options.length && (
          <p className="swap-meta">
            Nothing else you can do trains your{" "}
            {muscleName(muscleGroup).toLowerCase()} directly.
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
              action="Use + allow again"
              onPick={(id) => pickAlways(id, false)}
            />
          </details>
        )}
      </div>
    </Sheet>
  ));
}
