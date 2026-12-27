import { Check, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { Day, State } from "../model";
import { dayMinutes } from "../planning/dose";
import { nextBlock, passProgress } from "../session";
import { DeloadSheet } from "./Deload";
import { useKept } from "../ui/pane";
import { useApp, useSaveStatus } from "./context";
import {
  at,
  dateText,
  daysBetween,
  daySets,
  isDeload,
  isLogged,
  plural,
  sessionStats,
  totalPasses,
  whenNext,
  weekdayName,
} from "./data";
import { Offers } from "./Offers";
import { go } from "./route";
import { Fact, passName, scheduledDay, Screen, SetTicks } from "./Screen";
import { Targets } from "./Targets";
import { Section } from "./ui";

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

const minutesOf = (state: State, day: Day) =>
  Math.round(dayMinutes(scheduledDay(state, day)));

/** One segment per week of the block, with the lighter week in a softer tone. */
function Cadence({ state }: { state: State }) {
  const count = totalPasses(state);
  const progress = passProgress(state);
  return (
    <div className={`fl-block ${count > 7 ? "is-long" : ""}`}>
      <p aria-hidden>
        <span>Block</span> {isDeload(state) ? "Deload week" : passName(state)}
      </p>
      <ol
        className="fl-cadence"
        style={{
          gridTemplateColumns: `repeat(${Math.min(count, 7)}, minmax(0, 1fr))`,
        }}
        aria-label="Weeks in this block"
      >
        {Array.from({ length: count }, (_, i) => {
          const pass = i + 1;
          const light = pass > state.buildingPasses;
          const done = pass < state.pass;
          const now = pass === state.pass;
          return (
            <li
              key={pass}
              className={
                done ? "is-done" : now ? "is-now" : light ? "is-light" : ""
              }
              aria-current={now ? "step" : undefined}
            >
              <span className="fl-sr">
                {light ? "Deload week" : `Week ${pass}`}
                {done
                  ? ", complete"
                  : now
                    ? `, ${progress.done} of ${progress.total} workouts done`
                    : ", later"}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Columns that keep whole words on narrow phones. */
function weekColumns(days: Day[]) {
  const longest = days.map((day) =>
    Math.max(...day.name.split(/\s+/).map((word) => word.length)),
  );
  if (days.length <= 3) return days.length;
  if (days.length > 4 && days.length < 7) return 3;
  return Math.max(...longest) > 10 ? 2 : 4;
}

/** The days left and done this week. A day still to come shows its lineup
 * below, and a finished one opens its log. */
function Week({
  selected,
  onSelect,
}: {
  selected: Day;
  onSelect: (day: Day) => void;
}) {
  const { state } = useApp();
  const progress = passProgress(state);
  const columns = weekColumns(progress.days);
  return (
    <Section
      title={isDeload(state) ? "This deload" : "This week"}
      hint={`${progress.done} of ${progress.total} done`}
    >
      <ul
        className="fl-week"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {progress.days.map((day) => {
          const weekday = weekdayOf(state, day);
          const log = logOf(state, day);
          const done = state.doneDayIds.includes(day.id);
          const next = day.id === state.nextDayId;
          const scheduled = done ? day : scheduledDay(state, day);
          return (
            <li key={day.id}>
              <button
                aria-pressed={log ? undefined : day === selected}
                className={done ? "is-done" : undefined}
                onClick={() => (log ? go("session", log.id) : onSelect(day))}
              >
                <span className="fl-dow">
                  <span aria-hidden>
                    {weekday === undefined
                      ? `Day ${state.plan.days.indexOf(day) + 1}`
                      : weekdayName(weekday).slice(0, 3)}
                  </span>
                  {weekday !== undefined && (
                    <span className="fl-sr">{weekdayName(weekday)}, </span>
                  )}
                  {done ? (
                    <Check size={15} strokeWidth={2.5} aria-hidden />
                  ) : (
                    next && <i aria-hidden />
                  )}
                </span>
                <span className="fl-week-name">{day.name}</span>
                <span className="fl-sr">
                  {" "}
                  {log
                    ? `Done ${dateText(at(log))}, ${sessionStats(log).logged} of ${plural(sessionStats(log).planned, "set")}`
                    : done
                      ? "Done"
                      : `${next ? (state.active ? "In progress, " : "Next, ") : ""}${plural(daySets(scheduled.slots), "set")}, about ${Math.round(dayMinutes(scheduled))} min`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {progress.done > state.doneDayIds.length && (
        <p className="fl-hint">
          Earlier deload workouts still count after your edits.
        </p>
      )}
    </Section>
  );
}

function Lineup({ day }: { day: Day }) {
  const { state } = useApp();
  const next = day.id === state.nextDayId;
  const shown = whenNext(state, day);
  const active = next ? state.active : null;
  const weekday = weekdayOf(state, day);
  const lastOfDay = state.history.findLast(
    (s) => s.blockId === state.blockId && s.dayId === day.id,
  );
  if (!shown) return null;
  const today = weekday === (new Date().getDay() + 6) % 7;
  const when =
    weekday === undefined ? "" : today && next ? "Today" : weekdayName(weekday);
  return (
    <section className="fl-section" aria-label="Targets">
      <div className="fl-section-head" aria-live="polite">
        <h2>{day.name} lineup</h2>
        {!active && (
          <span>
            {when && `${when}, `}
            {minutesOf(shown, day)} min
          </span>
        )}
      </div>
      {!next && (
        <p className="fl-hint fl-preview">
          {passName(shown)}. Targets as they stand today. Workouts you log
          before then can change them.
        </p>
      )}
      <Targets
        key={day.id}
        day={day}
        state={shown}
        entries={active?.entries}
        current={active?.index}
      />
      {lastOfDay && (
        <button
          className="fl-line-link"
          onClick={() => go("session", lastOfDay.id)}
        >
          <span>
            Last {lastOfDay.name}, {dateText(at(lastOfDay))}
          </span>
          <ChevronRight size={17} aria-hidden />
        </button>
      )}
    </section>
  );
}

function DeloadRow() {
  const { state } = useApp();
  const [timing, setTiming] = useState(false);
  return (
    <>
      <button
        className="fl-line-link"
        onClick={(event) => {
          // WebKit does not focus a tapped button, so the sheet could not return focus.
          event.currentTarget.focus({ preventScroll: true });
          setTiming(true);
        }}
      >
        <span>
          <strong>Deload</strong>{" "}
          <span>
            {state.skipDeload
              ? "Skipped for this block"
              : isDeload(state)
                ? "Under way"
                : `After week ${state.buildingPasses}`}
          </span>
        </span>
        <ChevronRight size={17} aria-hidden />
      </button>
      {timing && <DeloadSheet onClose={() => setTiming(false)} />}
    </>
  );
}

export function Today() {
  const { state } = useApp();
  if (state.blockComplete) return <BlockComplete />;
  return <NextWorkout />;
}

function ActiveStatusText() {
  const status = useSaveStatus();
  return (
    <p className={status.kind === "failed" ? "fl-warn" : undefined}>
      {status.kind === "saved"
        ? "Workout saved on this device."
        : status.kind === "saving"
          ? "Saving your workout…"
          : "Keep this window open or export a copy before reloading. Your latest changes haven’t been saved."}
    </p>
  );
}

function NextWorkout() {
  const { state, act, ask, begin } = useApp();
  const [picked, setPicked] = useKept<string | null>("day", null);
  const { active } = state;
  const day = state.plan.days.find((d) => d.id === state.nextDayId);
  if (!day) throw new Error("The next workout is missing from the plan.");

  const last = state.history.at(-1);
  const gap = last ? daysBetween(at(last), Date.now()) : 0;
  const weekday = weekdayOf(state, day);
  const selected = state.plan.days.find((d) => d.id === picked) ?? day;
  const plan = (
    <>
      <Cadence state={state} />
      <Week selected={selected} onSelect={(d) => setPicked(d.id)} />
    </>
  );

  if (active) {
    const stats = sessionStats(active);
    return (
      <Screen
        className="fl-today"
        eyebrow="In progress"
        title={active.name}
        footer={
          <button className="fl-primary" onClick={() => go("workout")}>
            Resume workout
          </button>
        }
      >
        <p className="fl-sr">
          {passName(state)}. Started {dateText(active.startedAt)},{" "}
          {stats.logged} of {plural(stats.planned, "set")} logged.
        </p>
        <p className="fl-facts-line" aria-hidden>
          <Fact value={stats.logged}>
            of <b>{stats.planned}</b> {stats.planned === 1 ? "set" : "sets"}
          </Fact>
          <span>Started {dateText(active.startedAt)}</span>
        </p>
        <SetTicks entries={active.entries} />
        <div className="fl-status">
          <ActiveStatusText />
          <button
            className="fl-link"
            onClick={() =>
              ask({
                title: "Discard this workout?",
                body: active.entries.some((e) => e.sets.some(isLogged))
                  ? `The ${plural(stats.logged, "set")} you logged will be deleted. ${active.name} stays next.`
                  : `Nothing is logged yet. ${active.name} stays next.`,
                action: "Discard workout",
                onConfirm: () =>
                  act("Workout discarded", (s) => ({ ...s, active: null })),
              })
            }
          >
            Discard workout
          </button>
        </div>
        {plan}
        <Lineup day={selected} />
        <DeloadRow />
      </Screen>
    );
  }

  const scheduled = scheduledDay(state, day);
  const minutes = minutesOf(state, day);
  const exercises = day.slots.length;
  const sets = daySets(scheduled.slots);
  return (
    <Screen
      className="fl-today"
      eyebrow={weekday === undefined ? "Next workout" : weekdayName(weekday)}
      title={day.name}
      footer={
        <button className="fl-primary" onClick={begin}>
          Start {day.name}
        </button>
      }
    >
      <p className="fl-sr">
        {passName(state)}.{" "}
        {weekday !== undefined && `Planned for ${weekdayName(weekday)}. `}
        {plural(exercises, "exercise")}, {plural(sets, "set")}, about {minutes}{" "}
        minutes.
      </p>
      <p className="fl-facts-line" aria-hidden>
        <Fact value={minutes}>min</Fact>
        <Fact value={exercises}>
          {exercises === 1 ? "exercise" : "exercises"}
        </Fact>
        <Fact value={sets}>{sets === 1 ? "set" : "sets"}</Fact>
      </p>
      {isDeload(state) && (
        <p className="fl-lead">
          This week is lighter on purpose. Finish feeling fresh, and don’t chase
          records.
        </p>
      )}
      {gap >= 10 && (
        <p className="fl-note">
          It’s been {gap} days since your last workout. Nothing is overdue.
          Check the first set feels right at the suggested weight, and go
          lighter if it doesn’t.
        </p>
      )}
      {plan}
      <Offers />
      <Lineup day={selected} />
      <DeloadRow />
    </Screen>
  );
}

function BlockComplete() {
  const { state, act } = useApp();
  const sessions = state.history.filter((s) => s.blockId === state.blockId);
  const sets = sessions.reduce((sum, s) => sum + sessionStats(s).logged, 0);
  return (
    <Screen
      title="Block complete"
      footer={
        <button
          className="fl-primary"
          onClick={() =>
            act("New block started", (s) => nextBlock(s, Date.now()))
          }
        >
          Start next block
        </button>
      }
    >
      {sessions.length > 0 && (
        <p className="fl-meta">
          {plural(sessions.length, "workout")} and {plural(sets, "set")} logged
          since {dateText(sessions[0].startedAt)}.
        </p>
      )}
      <p className="fl-lead">
        The next block keeps your days and exercises. Set counts return to your
        starting plan, and weights come from your recent normal workouts, not
        the deload.
      </p>
      <Section title="Before you start">
        <div className="fl-card">
          <button className="fl-row" onClick={() => go("edit")}>
            <span className="fl-row-text">
              <strong>Adjust this plan</strong>
              <span>Change goals, days or exercises first</span>
            </span>
            <ChevronRight size={17} aria-hidden />
          </button>
          <button className="fl-row" onClick={() => go("history")}>
            <span className="fl-row-text">
              <strong>Look back</strong>
              <span>See how each exercise moved</span>
            </span>
            <ChevronRight size={17} aria-hidden />
          </button>
        </div>
      </Section>
    </Screen>
  );
}
