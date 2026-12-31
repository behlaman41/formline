import { Check, ChevronDown, ChevronRight, Minus } from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Day, Session, State } from "../model";
import { dayMinutes } from "../planning/dose";
import { nextBlock, passProgress } from "../session";
import { DeloadSheet } from "./Deload";
import { useApp, useSaveStatus } from "./context";
import {
  at,
  dateText,
  dayText,
  DELOAD,
  daysBetween,
  daySets,
  deloadEndedEarly,
  isDeload,
  isLogged,
  isSkipped,
  plural,
  sessionStats,
  whenNext,
  weekdayName,
} from "./data";
import { LongTitle } from "../builder/LongTitle";
import { StatusAt } from "../ui/InlineStatus";
import { consumeFirstPlanArrival, play, still } from "../ui/motion";
import { Whole } from "../ui/Whole";
import { loadable } from "./loadable";
import { OfferList, useReview } from "./Offers";
import { go } from "./route";
import { passName, scheduledDay, Screen } from "./Screen";
import { Targets } from "./Targets";
import { Sheet } from "./ui";
import "./today.css";

const SwapSheet = loadable(
  () => import("./SwapSheet").then((m) => ({ default: m.SwapSheet })),
  { inline: true },
);

const logOf = (state: State, day: Day) =>
  state.history.findLast(
    (s) =>
      s.blockId === state.blockId &&
      s.pass === state.pass &&
      s.dayId === day.id,
  );

/** The weekday this workout is planned for, if weekdays were chosen. */
const weekdayOf = ({ plan }: State, day: Day) =>
  plan.profile.schedule?.[plan.days.indexOf(day)]?.weekday;

const nextDay = (state: State) => {
  const day = state.plan.days.find((d) => d.id === state.nextDayId);
  if (!day) throw new Error("The next workout is missing from the plan.");
  return day;
};

/** What is open on top of Today. Each leads back to the one before it. */
type Layer =
  | { kind: "timing" }
  | { kind: "workouts" }
  | { kind: "preview"; dayId: string; listed: boolean; opened: Set<string> }
  | { kind: "swap"; slotId: string; from?: Layer };

/** "59 min · 5 exercises · 19 sets" */
function Facts({ children }: { children: ReactNode[] }) {
  return (
    <p className="td-facts">
      {children.map((fact, i) => (
        <span key={i}>
          {fact}
          {i < children.length - 1 && <i> · </i>}
        </span>
      ))}
    </p>
  );
}

function DayFacts({ state, day }: { state: State; day: Day }) {
  const { slots } = day;
  const scheduled = scheduledDay(state, day);
  const sets = daySets(scheduled.slots);
  return (
    <Facts>
      {[
        <>
          <b>{Math.round(dayMinutes(scheduled))}</b> min
        </>,
        <>
          <b>{slots.length}</b> {slots.length === 1 ? "exercise" : "exercises"}
        </>,
        <>
          <b>{sets}</b> {sets === 1 ? "set" : "sets"}
        </>,
      ]}
    </Facts>
  );
}

/** Where the block is, and the way to move its lighter week. */
function Timing({ onOpen }: { onOpen: () => void }) {
  const { state } = useApp();
  const deload = isDeload(state);
  return (
    <button
      className="td-line"
      aria-haspopup="dialog"
      data-deload
      onClick={onOpen}
    >
      <span>
        <strong>{deload ? DELOAD : passName(state)}</strong> ·{" "}
        {deload
          ? "Leave reps in reserve"
          : state.skipDeload
            ? "No deload (lighter week) planned"
            : `${DELOAD} after week ${state.buildingPasses}`}
      </span>
      <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
    </button>
  );
}

const SMALL = "(max-height: 680px), (max-width: 359px)";
const useSmall = () =>
  useSyncExternalStore(
    (changed) => {
      const query = matchMedia(SMALL);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => matchMedia(SMALL).matches,
  );

/** Four short names fit side by side on a tall phone. Others get a list, and so
 * does a word that a tile would have to break, which larger text does sooner. */
const fitTiles = (days: Day[], text: number) => {
  const letters = [Infinity, Infinity, 20, 13, 10][days.length] ?? 0;
  return days.every(
    ({ name }) =>
      name.length <= 20 &&
      name.split(/\s+/).every((word) => word.length * text <= letters),
  );
};
/** How much larger than usual the text is. */
const textScale = () =>
  parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;

/** One day of this week, as a tile or a row. A done one leads to its log. */
function useWeek(onPreview: (day: Day) => void) {
  const { state } = useApp();
  const { done, total, days } = passProgress(state);
  return {
    done,
    total,
    days: days.map((day) => {
      const weekday = weekdayOf(state, day);
      const log = logOf(state, day);
      const finished = state.doneDayIds.includes(day.id);
      const scheduled = finished ? day : scheduledDay(state, day);
      return {
        day,
        weekday,
        finished,
        skipped: !!log && isSkipped(log),
        next: day.id === state.nextDayId,
        label:
          weekday === undefined
            ? `Day ${state.plan.days.indexOf(day) + 1}`
            : weekdayName(weekday).slice(0, 3),
        about: log
          ? isSkipped(log)
            ? `Skipped ${dateText(at(log))}`
            : `Done ${dateText(at(log))}, ${sessionStats(log).logged} of ${plural(sessionStats(log).planned, "set")}`
          : finished
            ? "Done"
            : `${plural(daySets(scheduled.slots), "set")}, ${Math.round(dayMinutes(scheduled))} min`,
        open: () => (log ? go("session", log.id) : onPreview(day)),
      };
    }),
  };
}

function Week({
  onList,
  onPreview,
}: {
  onList: () => void;
  onPreview: (day: Day) => void;
}) {
  const { state } = useApp();
  const { done, total, days } = useWeek(onPreview);
  const small = useSmall();
  const [text] = useState(textScale);
  // With one workout a week there is nothing to choose between.
  if (days.length < 2) return null;
  if (
    small ||
    !fitTiles(
      days.map(({ day }) => day),
      text,
    )
  )
    return (
      <button className="td-line" aria-haspopup="dialog" onClick={onList}>
        <span>
          <strong>Workouts</strong> · {done} of {total} done
        </span>
        <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
      </button>
    );
  return (
    <ul
      className="td-week"
      role="list"
      aria-label={`Workouts, ${done} of ${total} done`}
      style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
    >
      {days.map(
        ({ day, weekday, label, finished, skipped, next, about, open }) => {
          const content = (
            <>
              <span className="td-day">
                <span aria-hidden>{label}</span>
                <span className="fl-sr">
                  {weekday === undefined ? label : weekdayName(weekday)},{" "}
                </span>
                {finished &&
                  (skipped ? (
                    <Minus size={16} strokeWidth={2.5} aria-hidden />
                  ) : (
                    <Check size={16} strokeWidth={2.5} aria-hidden />
                  ))}
                {next && (
                  <span className="td-tag">
                    <span className="fl-sr">
                      {state.active ? "Now" : "Next"}
                    </span>
                  </span>
                )}
              </span>
              <span className="td-day-name">{day.name}</span>
            </>
          );
          return (
            <li key={day.id}>
              {next ? (
                // Already on screen, so there is nothing for a tap to do.
                <div className="td-tile is-next" aria-current="step">
                  {content}
                </div>
              ) : (
                <button
                  className={`td-tile ${finished ? "is-done" : ""}`}
                  onClick={open}
                >
                  {content} <span className="fl-sr">{about}</span>
                </button>
              )}
            </li>
          );
        },
      )}
    </ul>
  );
}

/** The whole week, where there is no room for it on the screen itself. */
function WorkoutList({
  onPreview,
  onClose,
}: {
  onPreview: (day: Day) => void;
  onClose: () => void;
}) {
  const { state } = useApp();
  const { days } = useWeek(onPreview);
  return (
    <ul className="td-days" role="list">
      {days.map(({ day, label, finished, skipped, next, about, open }) => (
        <li key={day.id}>
          <button
            aria-current={next ? "step" : undefined}
            onClick={() => {
              if (next || (finished && logOf(state, day))) onClose();
              if (!next) open();
            }}
          >
            <span className="td-day">{label}</span>
            <span className="ui-row-text">
              <b>{day.name}</b>
              <small>{about}</small>
            </span>
            {next && (
              <span className="td-next">{state.active ? "Now" : "Next"}</span>
            )}
            {skipped ? (
              <Minus
                className="td-done"
                size={18}
                strokeWidth={2.5}
                aria-hidden
              />
            ) : (
              finished && (
                <Check
                  className="td-done"
                  size={18}
                  strokeWidth={2.5}
                  aria-hidden
                />
              )
            )}
            {!next && <ChevronRight size={18} strokeWidth={1.8} aria-hidden />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The way to what was logged on this day before. */
function LastTime({ day }: { day: Day }) {
  const { state } = useApp();
  const last = state.history.findLast(
    (s) => s.blockId === state.blockId && s.dayId === day.id,
  );
  if (!last) return null;
  return (
    <button className="td-line" onClick={() => go("session", last.id)}>
      <span>
        <strong>Last {last.name}</strong> · {dateText(at(last))}
      </span>
      <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
    </button>
  );
}

/** Looking ahead. It can change an exercise, and never which workout starts. */
function Preview({
  day,
  opened,
  onSwap,
}: {
  day: Day;
  opened: Set<string>;
  onSwap: (slotId: string) => void;
}) {
  const { state } = useApp();
  const shown = whenNext(state, day);
  const weekday = weekdayOf(state, day);
  const next = nextDay(state);
  return (
    <div className="td-preview">
      <LongTitle>{`Preview · ${day.name}`}</LongTitle>
      {shown && <DayFacts state={shown} day={day} />}
      <p className="td-say">
        {state.doneDayIds.includes(day.id) &&
          (shown ? "Done this week. " : "Done for this block. ")}
        {weekday !== undefined && `Planned for ${weekdayName(weekday)}. `}
        {next.name} is {state.active ? "in progress" : "next"}.
      </p>
      {shown && (
        <Targets day={day} state={shown} opened={opened} onSwap={onSwap} />
      )}
      <LastTime day={day} />
    </div>
  );
}

function Sheets({
  layer,
  show,
}: {
  layer: Layer | null;
  show: (layer: Layer | null) => void;
}) {
  const { state } = useApp();
  const close = () => show(null);
  /** The swap that is open has been made. */
  const swapped = useRef(false);
  switch (layer?.kind) {
    case "timing":
      return <DeloadSheet onClose={close} />;
    case "workouts":
    case "preview": {
      const preview = layer.kind === "preview" ? layer : null;
      // A swap made from here has changed it.
      const day = state.plan.days.find(({ id }) => id === preview?.dayId);
      return (
        <Sheet
          title={day ? `Preview · ${day.name}` : "Workouts"}
          onClose={close}
          onBack={
            preview?.listed ? () => show({ kind: "workouts" }) : undefined
          }
        >
          {preview && day ? (
            <Preview
              day={day}
              opened={preview.opened}
              onSwap={(slotId) => show({ kind: "swap", slotId, from: preview })}
            />
          ) : (
            <WorkoutList
              onClose={close}
              onPreview={(day) =>
                show({
                  kind: "preview",
                  dayId: day.id,
                  listed: true,
                  opened: new Set(),
                })
              }
            />
          )}
        </Sheet>
      );
    }
    case "swap": {
      const { from } = layer;
      return (
        <SwapSheet
          slotId={layer.slotId}
          startable={!from}
          onLasting={() => (swapped.current = true)}
          // Made from the preview, the change shows there, in its row.
          onClose={() => {
            show((swapped.current && from) || null);
            swapped.current = false;
          }}
          onBack={from && (() => show(from))}
        />
      );
    }
    default:
      return null;
  }
}

export function Today() {
  const { state } = useApp();
  if (state.blockComplete) return <BlockComplete />;
  return <NextWorkout />;
}

/** One line whatever it says, so nothing moves when a save completes. */
function SaveState() {
  const { kind } = useSaveStatus();
  return (
    <span className={kind === "failed" ? "is-failed" : undefined}>
      {kind === "saved"
        ? "Saved on this device"
        : kind === "saving"
          ? "Saving…"
          : "Not saved"}
    </span>
  );
}

function NextWorkout() {
  const { state, act, ask, begin } = useApp();
  const [layer, show] = useState<Layer | null>(null);
  const review = useReview();
  const offers = useRef<HTMLHeadingElement>(null);

  // The first plan arrives as one, with every row in its place from the start.
  // Asked for here and not while it is drawn: that can be ahead of time, and
  // then nobody sees it.
  useLayoutEffect(() => {
    if (!consumeFirstPlanArrival()) return;
    const column = document.querySelector(".fl-today [data-pane] > .fl-column");
    const anim = play(column, [{ opacity: 0 }, { opacity: 1 }], 240, "--e-out");
    return () => anim?.cancel();
  }, []);
  const { active } = state;
  const day = nextDay(state);
  const last = state.history.at(-1);
  const gap = last ? daysBetween(at(last), Date.now()) : 0;
  const weekday = weekdayOf(state, day);
  const stats = active && sessionStats(active);
  // Finished a moment ago, or this morning. What follows is not for today then.
  // It can have been started the day before, and belongs to that day.
  const today =
    last &&
    daysBetween(last.finishedAt ?? at(last), Date.now()) === 0 &&
    last.blockId === state.blockId &&
    last.dayId !== day.id
      ? last
      : null;
  // In its first week, a plan with weekdays says what they are worth.
  const waits =
    weekday !== undefined &&
    state.pass === 1 &&
    weekday !== (new Date().getDay() + 6) % 7;
  // The title says it in full, right above.
  const long = day.name.length > (useSmall() ? 22 : 30);

  const discard = () =>
    ask({
      title: "Discard this workout?",
      body: active!.entries.some((e) => e.sets.some(isLogged))
        ? `The ${plural(stats!.logged, "set")} you logged will be deleted. ${active!.name} stays next.`
        : `Nothing is logged yet. ${active!.name} stays next.`,
      action: "Discard workout",
      danger: true,
      onConfirm: () =>
        act(
          "Workout discarded",
          (s) => ({ ...s, active: null }),
          undefined,
          "workout",
        ),
    });

  return (
    <Screen
      className="fl-today"
      eyebrow={
        active
          ? "In progress"
          : weekday === undefined
            ? "Next workout"
            : `Next workout · planned for ${weekdayName(weekday)}`
      }
      title={active ? active.name : day.name}
      footer={
        active ? (
          <button className="ui-primary" onClick={() => go("workout")}>
            Resume workout
          </button>
        ) : (
          <button
            className="ui-primary"
            aria-label={long ? `Start workout, ${day.name}` : undefined}
            onClick={() => begin()}
          >
            {long ? "Start workout" : `Start ${day.name}`}
          </button>
        )
      }
    >
      {active ? (
        <>
          <Facts>
            {[
              <>
                <b>{stats!.logged}</b> of <b>{stats!.planned}</b>{" "}
                {stats!.planned === 1 ? "set" : "sets"}
              </>,
              <>Started {dayText(active.startedAt)}</>,
            ]}
          </Facts>
          <div className="td-status">
            <SaveState />
            <button className="ui-quiet" onClick={discard}>
              Discard workout
            </button>
          </div>
        </>
      ) : (
        <>
          <DayFacts state={state} day={day} />
          {waits && (
            <p className="td-say">
              Planned days wait for you. You can train on any day.
            </p>
          )}
          {today && (
            <button className="td-line" onClick={() => go("session", today.id)}>
              <span>
                <strong>{today.name}</strong> ·{" "}
                {isSkipped(today)
                  ? "Skipped today"
                  : gap === 0
                    ? "Done today"
                    : "Finished today"}
              </span>
              <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
            </button>
          )}
          {gap >= 10 && (
            <p className="td-say">
              After {gap} days, check your first set and go lighter if needed.
            </p>
          )}
        </>
      )}
      <StatusAt
        at="workout"
        vacated
        className={active ? "fl-sr" : "td-said"}
        returnTo=".td-status button"
      />
      <StatusAt at="block" className="td-said" />
      <Timing onOpen={() => show({ kind: "timing" })} />
      <StatusAt at="deload" className="td-said" returnTo="[data-deload]" />
      <Week
        onList={() => show({ kind: "workouts" })}
        onPreview={(day) =>
          show({
            kind: "preview",
            dayId: day.id,
            listed: false,
            opened: new Set(),
          })
        }
      />
      {review.offers.length > 0 && (
        <button
          className="td-line"
          onClick={() => {
            const heading = offers.current!;
            heading.focus({ preventScroll: true });
            heading.scrollIntoView({
              behavior: still() ? "auto" : "smooth",
              block: "start",
            });
          }}
        >
          <span>
            <strong>
              {plural(review.offers.length, "suggested set change")}
            </strong>
          </span>
          <ChevronDown size={18} strokeWidth={1.8} aria-hidden />
        </button>
      )}
      <section className="td-targets" aria-label="Targets">
        <Targets
          day={day}
          state={state}
          entries={active?.entries}
          current={active?.index}
          onSwap={(slotId) => show({ kind: "swap", slotId })}
        />
        <LastTime day={day} />
      </section>
      <OfferList review={review} heading={offers} />
      <Sheets layer={layer} show={show} />
    </Screen>
  );
}

/** Past this many a mark for each week is too small to count. */
const MARKS = 8;

/** What the block came to: a mark for every week, then its totals. */
function BlockTotals({
  sessions,
  early,
}: {
  sessions: Session[];
  /** The deload was ended before its last workout. */
  early: boolean;
}) {
  // In the order they were trained. All of a deload is one of them.
  const passes = new Map<number | "deload", number>();
  for (const s of sessions) {
    const pass = s.deload ? "deload" : s.pass;
    passes.set(pass, (passes.get(pass) ?? 0) + sessionStats(s).logged);
  }
  const each = [...passes.values()];
  const sets = each.reduce((sum, n) => sum + n, 0);
  const most = Math.max(...each);
  const lighter = passes.has("deload");
  const marks = passes.size;
  const weeks = marks - (lighter ? 1 : 0);
  const shape = marks > 1 && marks <= MARKS && sets > 0;
  return (
    <div className="td-totals">
      {shape && (
        <div className="td-shape" aria-hidden>
          {each.map((n, i) => (
            <span key={i}>
              {n}
              <i style={{ height: `${(n / most) * 78}%` }} />
            </span>
          ))}
        </div>
      )}
      <div className="td-marks" aria-hidden>
        {Array.from({ length: marks > MARKS ? 1 : marks }, (_, i) => (
          <span key={i}>
            <Check strokeWidth={2.75} />
          </span>
        ))}
      </div>
      <p className="td-span">
        <Whole>
          {`${[
            weeks > 0 && plural(weeks, "week"),
            lighter &&
              `a deload (lighter week)${early ? ", ended early" : ""}`,
          ]
            .filter(Boolean)
            .join(
              " and ",
            )} · ${dateText(sessions[0].startedAt)} to ${dateText(at(sessions.at(-1)!))}`}
        </Whole>
      </p>
      <div className="td-sums">
        <p>
          <b>{sessions.length}</b>{" "}
          {sessions.length === 1 ? "workout" : "workouts"}
        </p>
        <p>
          <b>{sets}</b> {sets === 1 ? "set" : "sets"}
        </p>
        {shape && <p className="fl-sr">Sets by week: {each.join(", ")}</p>}
      </div>
    </div>
  );
}

function BlockComplete() {
  const { state, act } = useApp();
  const sessions = state.history.filter((s) => s.blockId === state.blockId);
  return (
    <Screen
      className="fl-today td-complete"
      title="Block complete"
      footer={
        <button
          className="ui-primary"
          onClick={() =>
            act(
              "New block started",
              (s) => nextBlock(s, Date.now()),
              undefined,
              "block",
            )
          }
        >
          Start next block
        </button>
      }
    >
      {sessions.length > 0 && (
        <BlockTotals sessions={sessions} early={deloadEndedEarly(state)} />
      )}
      <StatusAt at="deload" className="td-said" />
      <StatusAt at="block" className="fl-sr" />
      <div className="td-ahead">
        <p className="td-say">
          The next block keeps your days and exercises. Sets return to your
          starting plan. Weights carry on from your normal weeks, not the
          deload.
        </p>
        <div className="td-after">
          <button className="td-line" onClick={() => go("edit")}>
            <strong>Edit the plan first</strong>
            <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
          </button>
          <button className="td-line" onClick={() => go("new")}>
            <strong>Make a new plan instead</strong>
            <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
          </button>
          <button className="td-line" onClick={() => go("history")}>
            <strong>Look back at this block</strong>
            <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
          </button>
        </div>
      </div>
    </Screen>
  );
}
