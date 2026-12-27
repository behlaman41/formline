import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Repeat2,
  Trash2,
} from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  dayLimit,
  exercise,
  muscles,
  type Day,
  type Muscle,
  type Plan,
  type Slot,
} from "../model";
import {
  currentSchedule,
  dayMinutes,
  eligibleExercises,
  planWarnings,
} from "../planner";
import { More, Notes } from "../notes";
import * as edit from "./edit";
import {
  equipmentNames,
  hiddenBySetup,
  rankSwaps,
  type Swap,
} from "./equipment";
import { numbers, SearchBox } from "./Goals";
import { orderNote, resetOrder, suggestedOrder } from "./order";
import { Segments, Sheet, Stepper } from "./parts";
import {
  moveToWeekday,
  setDayMinutes,
  startSchedule,
  weekdays as week,
  weekOf,
  withoutSchedule,
} from "./schedule";
import { volumeSummary } from "./volume";
import { MinutesSelect } from "./WeekFields";

type View =
  | { kind: "day"; dayId: string }
  | { kind: "pick"; dayId: string; slotId?: string }
  | { kind: "block" }
  | { kind: "why" }
  | { kind: "name" }
  | { kind: "discard" };

const minutesOf = (day: Day) =>
  day.slots.length ? Math.round(dayMinutes(day)) : 0;
/** Fits the limit, but not if every exercise takes a minute longer to set up. */
const isTight = (day: Day, limit: number) =>
  minutesOf(day) <= limit && minutesOf(day) + day.slots.length > limit;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Holds text while it is being typed and only commits a usable name. */
function NameInput({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (name: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <label className="fs-name">
      <span>{label}</span>
      <input
        value={text}
        maxLength={40}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={() => {
          const name = text.trim();
          if (name && name !== value) onCommit(name);
          else setText(value);
        }}
      />
    </label>
  );
}

function StepInput({
  slot,
  onCommit,
}: {
  slot: Slot;
  onCommit: (increment: number | undefined) => void;
}) {
  const standard = exercise(slot.exerciseId).loadIncrement;
  const current = `${slot.increment ?? standard}`;
  const [text, setText] = useState(current);
  const bad = text.trim() !== "" && edit.parseStep(text) === null;
  return (
    <div className="fs-tune-row">
      <label htmlFor={`step-${slot.id}`}>
        Smallest weight increase
        {bad && <small role="alert">Enter 0.1 to 50 kg</small>}
      </label>
      <span className="fs-kg">
        <input
          id={`step-${slot.id}`}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          aria-invalid={bad}
          onChange={(e) => {
            setText(e.target.value);
            const n = edit.parseStep(e.target.value);
            if (n !== null) onCommit(n === standard ? undefined : n);
          }}
          onBlur={() => {
            if (text.trim() === "") {
              onCommit(undefined);
              setText(`${standard}`);
            } else setText(current);
          }}
        />
        kg
      </span>
    </div>
  );
}

function Picker({
  plan,
  day,
  slot,
  onPick,
  onGoals,
}: {
  plan: Plan;
  day: Day;
  slot?: Slot;
  onPick: (exerciseId: string) => void;
  onGoals: () => void;
}) {
  const [query, setQuery] = useState("");
  const [muscle, setMuscle] = useState<Muscle | "all">(
    slot ? exercise(slot.exerciseId).muscleGroup : "all",
  );
  const words = query.trim().toLowerCase();
  const usable = eligibleExercises(plan.profile).filter(
    (x) =>
      (muscle === "all" || x.muscleGroup === muscle) &&
      `${x.name} ${edit.muscleNames[x.muscleGroup]}`
        .toLowerCase()
        .includes(words),
  );
  const shown: Swap[] = slot
    ? rankSwaps(slot.exerciseId, usable)
    : usable.map((x) => ({ exercise: x, close: true }));
  const hidden = hiddenBySetup(plan.profile, muscle);
  const groups = [
    { title: "Same movement", list: shown.filter((x) => x.close) },
    { title: "Different movement", list: shown.filter((x) => !x.close) },
  ].filter((g) => g.list.length);
  return (
    <>
      <SearchBox value={query} onChange={setQuery} />
      <label className="fs-select">
        <span>Muscle</span>
        <select
          value={muscle}
          onChange={(e) => setMuscle(e.target.value as Muscle | "all")}
        >
          <option value="all">All muscles</option>
          {muscles.map((m) => (
            <option key={m} value={m}>
              {edit.muscleNames[m]}
            </option>
          ))}
        </select>
        <ChevronDown size={17} aria-hidden="true" />
      </label>
      {shown.length ? (
        groups.map((g) => (
          <Fragment key={g.title}>
            {slot && <h3 className="fs-label fs-pick-label">{g.title}</h3>}
            <div className="fs-surface">
              {g.list.map(({ exercise: x }) => {
                const used = day.slots.some((s) => s.exerciseId === x.id);
                return (
                  <button
                    type="button"
                    className="fs-pick"
                    key={x.id}
                    disabled={used}
                    onClick={() => onPick(x.id)}
                  >
                    <span>
                      <b>{x.name}</b>
                      <small>
                        {used
                          ? "Already in this workout"
                          : `${edit.muscleNames[x.muscleGroup]} · ${equipmentNames[x.type]} · ${x.repLow}–${x.repHigh} reps`}
                      </small>
                    </span>
                    {!used &&
                      (slot ? (
                        <Repeat2 size={18} aria-hidden="true" />
                      ) : (
                        <Plus size={18} aria-hidden="true" />
                      ))}
                  </button>
                );
              })}
            </div>
          </Fragment>
        ))
      ) : (
        <div className="fs-empty">
          <p>
            No available exercise matches. Clear the filters, or change your
            equipment and exclusions.
          </p>
          <button
            type="button"
            className="fs-secondary"
            onClick={() => {
              setQuery("");
              setMuscle("all");
            }}
          >
            Clear filters
          </button>
          <button type="button" className="fs-quiet" onClick={onGoals}>
            Change equipment
          </button>
        </div>
      )}
      {hidden > 0 && shown.length > 0 && (
        <p className="fs-note fs-pick-note">
          {plural(hidden, "exercise")} hidden because your equipment list leaves
          out something {hidden === 1 ? "it needs" : "they need"}.{" "}
          <button type="button" className="fs-text-btn" onClick={onGoals}>
            Change equipment
          </button>
        </p>
      )}
    </>
  );
}

export default function PlanEditor({
  plan,
  dirty,
  saveLabel,
  onChange,
  onSave,
  onGoals,
  onCancel,
}: {
  plan: Plan;
  dirty: boolean;
  saveLabel: string;
  /** exact restores an earlier plan as it was, without marking a new edit. */
  onChange: (plan: Plan, exact?: boolean) => void;
  onSave: () => void;
  /** Returns to the goal questions, at a given step when one is asked for. */
  onGoals: (step?: number, section?: "volume") => void;
  onCancel?: () => void;
}) {
  const [view, setView] = useState<View | null>(null);
  /** Changing the order is its own mode, so a tap never both opens and moves. */
  const [reordering, setReordering] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [moved, setMoved] = useState("");
  const [openSlot, setOpenSlot] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ plan: Plan; text: string } | null>(null);
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const lifts = useRef<HTMLDivElement>(null);
  const sessions = useRef<HTMLDivElement>(null);

  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    // The control that opened a sheet can be gone, for example after removing its day.
    if (!view && document.activeElement === document.body)
      heading.current?.focus({ preventScroll: true });
  }, [view]);

  const day =
    view?.kind === "day" || view?.kind === "pick"
      ? plan.days.find((d) => d.id === view.dayId)
      : undefined;
  const limits = plan.days.map((d) => dayLimit(plan, d));
  const limit = day ? dayLimit(plan, day) : 0;
  const real = !!plan.profile.schedule;
  const spots = weekOf(plan);
  const times = plan.days.map(minutesOf);
  const low = Math.min(...limits);
  const high = Math.max(...limits);
  const weeks = plan.profile.buildingPasses + 1;
  const tight = plan.days.flatMap((d, i) =>
    d.slots.length && isTight(d, limits[i])
      ? [
          `${d.name} is tight. It uses ${times[i]} of your ${limits[i]} minutes, so slow changeovers could run over.`,
        ]
      : [],
  );
  const notes = [...plan.warnings, ...tight];
  const ownEdits = plan.reasons.includes(edit.EDITED_REASON);

  const change = (next: Plan, undoText?: string) => {
    setMessage("");
    setUndo(undoText ? { plan, text: undoText } : null);
    onChange(next);
  };
  const stopReordering = () => {
    setReordering(false);
    setMoving(null);
    setMoved("");
  };
  const openDay = (dayId: string) => {
    stopReordering();
    setOpenSlot(null);
    setView({ kind: "day", dayId });
  };
  const closeSheet = () => setView(null);
  const save = () => {
    const [empty] = edit.emptyDays(plan);
    if (!empty) return onSave();
    openDay(empty.id);
    setMessage(`Add an exercise to ${empty.name}, or remove the day.`);
  };
  const addDay = () => {
    const added = edit.addDay(plan);
    if (!added) return;
    change(added.plan);
    openDay(added.dayId);
  };
  const placeDay = (d: Day, to: number) => {
    change(edit.moveDay(plan, d.id, to));
    setMoving(null);
    setMoved(`${d.name} moved to ${week[spots[to]][2]}.`);
  };
  /** Keeps focus on the workout that moved, so it can be moved again. */
  const shiftDay = (d: Day, at: number, by: number) => {
    placeDay(d, at + by);
    requestAnimationFrame(() => {
      const row = sessions.current?.querySelectorAll(".fs-session")[at + by];
      const again = row?.querySelector<HTMLButtonElement>(`[data-by="${by}"]`);
      (again?.disabled
        ? row?.querySelector<HTMLButtonElement>("[data-by]:enabled")
        : again
      )?.focus();
    });
  };
  const shiftSlot = (d: Day, i: number, by: number) => {
    change(edit.moveSlot(plan, d.id, d.slots[i].id, by));
    requestAnimationFrame(() => {
      const row = lifts.current?.children[i + by];
      const same = row?.querySelector<HTMLButtonElement>(`[data-by="${by}"]`);
      (same?.disabled
        ? row?.querySelector<HTMLButtonElement>("[data-by]:enabled")
        : same
      )?.focus();
    });
  };

  const undoBar = undo && (
    <div className="fs-undo">
      <span>{undo.text}</span>
      <button
        type="button"
        onClick={() => {
          onChange(undo.plan, true);
          setUndo(null);
        }}
      >
        Undo
      </button>
    </div>
  );
  const doneButton = (
    <>
      {undoBar}
      <button type="button" className="fs-primary" onClick={closeSheet}>
        Done
      </button>
    </>
  );
  const better = day && suggestedOrder(day, plan.profile);
  // Only for an order someone changed. The suggested order can also put a
  // lift before one it tires, on purpose.
  const tiring = day && better && orderNote(day);
  const movingDay = plan.days.find((d) => d.id === moving);
  const volumeLine = volumeSummary(plan);

  return (
    <div className="fs-page is-plan">
      <header className="fs-nav">
        <button type="button" className="fs-back" onClick={() => onGoals()}>
          <ChevronLeft size={22} aria-hidden="true" />
          Goals
        </button>
        <span className="fs-nav-mid">Review</span>
        {onCancel && (
          <button
            type="button"
            className="fs-action"
            onClick={() => (dirty ? setView({ kind: "discard" }) : onCancel())}
          >
            Cancel
          </button>
        )}
      </header>

      <div className="fs-scroll">
        <div className="fs-column">
          <div className="fs-intro">
            <div className="fs-title-row">
              <h1 className="fs-heading" ref={heading} tabIndex={-1}>
                {plan.name}
              </h1>
              <button
                type="button"
                className="fs-icon-btn"
                aria-label="Rename plan"
                onClick={() => setView({ kind: "name" })}
              >
                <Pencil size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="fs-meta">
              <p>
                {plural(plan.days.length, "day")} a week,{" "}
                {low === high
                  ? `${low} min available each`
                  : `${low}–${high} min available`}
              </p>
              <button
                type="button"
                className="fs-text-btn"
                aria-label="Change days and time"
                onClick={() => onGoals(2)}
              >
                Change
              </button>
            </div>
            {volumeLine && (
              <div className="fs-meta fs-meta-volume">
                <p>{volumeLine}</p>
                <button
                  type="button"
                  className="fs-text-btn"
                  aria-label="Change training volume"
                  onClick={() => onGoals(3, "volume")}
                >
                  Change
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="fs-block"
            aria-label={`${weeks}-week block, ${plan.profile.buildingPasses} building, then 1 lighter`}
            onClick={() => setView({ kind: "block" })}
          >
            <span className="fs-block-cap">
              <b>{weeks}-week block</b>
              <span>
                {plan.profile.buildingPasses} building, then 1 lighter
              </span>
            </span>
            <span
              className="fs-block-weeks"
              style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }}
            >
              {Array.from({ length: weeks }, (_, i) => (
                <i key={i} className={i === weeks - 1 ? "is-light" : ""}>
                  {i + 1}
                </i>
              ))}
            </span>
          </button>

          <section className="fs-schedule" aria-labelledby="each-week">
            <div className="fs-schedule-head">
              <h2 id="each-week">Each week</h2>
              {plan.days.length > 1 && (
                <button
                  type="button"
                  className="fs-text-btn"
                  onClick={() =>
                    reordering ? stopReordering() : setReordering(true)
                  }
                >
                  {reordering ? "Done" : "Reorder"}
                </button>
              )}
            </div>
            <p className="fs-reorder-hint" role="status">
              {reordering &&
                (movingDay
                  ? `Choose a new day for ${movingDay.name}.`
                  : moved ||
                    "Use the arrows, or tap a day and then its new place.")}
            </p>
            <div
              className={`fs-cadence ${reordering ? "is-reordering" : ""}`}
              role={reordering ? "group" : "img"}
              aria-label={
                reordering
                  ? real
                    ? "Order of workouts across your week"
                    : "Order of workouts across an example week"
                  : `${real ? "Training" : "Example week, training"} on ${spots.map((i) => week[i][2]).join(", ")}`
              }
            >
              {week.map(([letter, , name], i) => {
                const at = spots.indexOf(i);
                const d = plan.days[at];
                if (!d || !reordering)
                  return (
                    <span
                      key={i}
                      className={`fs-cell ${d ? "is-train" : ""}`}
                      aria-hidden="true"
                    >
                      {letter}
                    </span>
                  );
                return (
                  <button
                    type="button"
                    key={i}
                    className={[
                      "fs-cell is-train",
                      moving === d.id ? "is-selected" : "",
                      moving && moving !== d.id ? "is-target" : "",
                    ].join(" ")}
                    aria-pressed={moving === d.id}
                    aria-label={
                      movingDay && moving !== d.id
                        ? `Move ${movingDay.name} to ${d.name}’s place, ${name}`
                        : `${name}, ${d.name}`
                    }
                    onClick={() => {
                      if (!movingDay) return setMoving(d.id);
                      if (moving === d.id) return setMoving(null);
                      placeDay(movingDay, at);
                    }}
                  >
                    {letter}
                  </button>
                );
              })}
            </div>
            <div className="fs-days" ref={sessions}>
              {plan.days.map((d, i) => {
                const gap = i ? spots[i] - spots[i - 1] - 1 : 0;
                const spare = limits[i] - times[i];
                const info = (
                  <>
                    <span className="fs-session-day">{week[spots[i]][1]}</span>
                    <span className="fs-session-info">
                      <b>{d.name}</b>
                      <small>
                        {d.slots.length ? (
                          plural(d.slots.length, "exercise")
                        ) : (
                          <em>Add an exercise</em>
                        )}
                      </small>
                    </span>
                  </>
                );
                return (
                  <Fragment key={d.id}>
                    {gap > 0 && (
                      <div className="fs-seam">
                        <span>
                          {week[spots[i - 1] + 1][1]}
                          {gap > 1 && `–${week[spots[i] - 1][1]}`}
                        </span>
                        <span>{gap === 1 ? "Rest" : `${gap} rest days`}</span>
                      </div>
                    )}
                    {reordering ? (
                      <div
                        className={`fs-session is-reordering ${moving === d.id ? "is-moving" : ""}`}
                      >
                        {info}
                        <span className="fs-move">
                          <button
                            type="button"
                            data-by="-1"
                            disabled={i === 0}
                            aria-label={`Move ${d.name} earlier`}
                            onClick={() => shiftDay(d, i, -1)}
                          >
                            <ArrowUp size={20} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            data-by="1"
                            disabled={i === plan.days.length - 1}
                            aria-label={`Move ${d.name} later`}
                            onClick={() => shiftDay(d, i, 1)}
                          >
                            <ArrowDown size={20} aria-hidden="true" />
                          </button>
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="fs-session"
                        onClick={() => openDay(d.id)}
                      >
                        {info}
                        {d.slots.length > 0 && (
                          <span className="fs-session-time">
                            <span>
                              <strong>{times[i]}</strong> min
                            </span>
                            <span className="fs-sr"> of {limits[i]} min</span>
                            {spare < 0 ? (
                              <em>{-spare} min over</em>
                            ) : isTight(d, limits[i]) ? (
                              <em>Tight, {spare || "no"} min spare</em>
                            ) : (
                              <small aria-hidden="true">of {limits[i]}</small>
                            )}
                          </span>
                        )}
                        <ChevronRight size={22} aria-hidden="true" />
                      </button>
                    )}
                  </Fragment>
                );
              })}
              {!reordering && plan.days.length < edit.MAX_DAYS && (
                <button type="button" className="fs-add" onClick={addDay}>
                  <Plus size={18} aria-hidden="true" />
                  Add day
                </button>
              )}
              {(plan.reasons.length > 0 || notes.length > 0) && (
                <button
                  type="button"
                  className="fs-notes"
                  aria-label="Plan notes"
                  aria-describedby={notes.length ? "plan-notes" : undefined}
                  onClick={(event) => {
                    // WebKit does not focus the tapped button before showModal.
                    event.currentTarget.focus({ preventScroll: true });
                    setView({ kind: "why" });
                  }}
                >
                  Plan notes
                  {notes.length > 0 && (
                    <span className="fs-badge">
                      {notes.length}
                      <span id="plan-notes" className="fs-sr">
                        {plural(notes.length, "thing")} worth checking
                      </span>
                    </span>
                  )}
                  <ChevronRight size={22} aria-hidden="true" />
                </button>
              )}
            </div>
            <p className="fs-note">
              {real
                ? "Miss a day? Your next workout waits."
                : "Example week · Start any day. Missed workouts wait."}
            </p>
            {(real || plan.days.length > 1) && (
              <button
                type="button"
                className="fs-text-btn"
                onClick={() => {
                  stopReordering();
                  if (real)
                    change(
                      { ...plan, profile: withoutSchedule(plan.profile) },
                      "Weekdays removed",
                    );
                  else change(startSchedule(plan));
                }}
              >
                {real ? "Remove weekdays" : "Set my weekdays"}
              </button>
            )}
          </section>
        </div>
      </div>

      <footer className="fs-foot">
        <div className="fs-column">
          {!view && undoBar}
          <button type="button" className="fs-primary" onClick={save}>
            {saveLabel}
          </button>
        </div>
      </footer>

      {view && (view.kind === "day" || view.kind === "pick") && day && (
        <Sheet
          title={
            view.kind === "day"
              ? day.name
              : view.slotId
                ? "Swap exercise"
                : "Add exercise"
          }
          view={`${view.kind}-${day.id}`}
          onClose={closeSheet}
          onBack={
            view.kind === "pick"
              ? () => setView({ kind: "day", dayId: day.id })
              : undefined
          }
          footer={view.kind === "day" ? doneButton : undefined}
        >
          {view.kind === "pick" ? (
            <Picker
              plan={plan}
              day={day}
              slot={day.slots.find((s) => s.id === view.slotId)}
              onGoals={() => {
                closeSheet();
                onGoals(3);
              }}
              onPick={(id) => {
                change(
                  view.slotId
                    ? edit.swapSlot(plan, day.id, view.slotId, id)
                    : edit.addSlot(plan, day.id, id),
                );
                setView({ kind: "day", dayId: day.id });
              }}
            />
          ) : (
            <>
              {message && (
                <p className="fs-problem" role="alert">
                  {message}
                </p>
              )}
              {day.slots.length > 0 && (
                <p
                  className={`fs-time ${minutesOf(day) > limit ? "is-over" : ""}`}
                  role="status"
                >
                  <b>{minutesOf(day)} min</b>
                  {minutesOf(day) > limit
                    ? ` is ${minutesOf(day) - limit} over your ${limit}. Remove a set or move an exercise if you need it to fit.`
                    : ` of your ${limit}, with warm-ups and rest${isTight(day, limit) ? ". Tight if setup runs long" : ""}`}
                </p>
              )}
              {day.slots.length > 0 && (
                <div className="fs-surface fs-lifts" ref={lifts}>
                  {day.slots.map((s, i) => {
                    const x = exercise(s.exerciseId);
                    const open = openSlot === s.id;
                    return (
                      <div
                        className={`fs-lift ${open ? "is-open" : ""}`}
                        key={s.id}
                      >
                        <div className="fs-lift-main">
                          <button
                            type="button"
                            className="fs-lift-name"
                            aria-expanded={open}
                            onClick={() => setOpenSlot(open ? null : s.id)}
                          >
                            <b>{x.name}</b>
                            <small>
                              {plural(s.sets, "set")} · {x.repLow}–{x.repHigh}{" "}
                              reps{x.isUnilateral ? " a side" : ""} ·{" "}
                              {edit.muscleNames[x.muscleGroup]}
                            </small>
                          </button>
                          <button
                            type="button"
                            className="fs-icon-btn"
                            data-by="-1"
                            disabled={i === 0}
                            aria-label={`Move ${x.name} up`}
                            onClick={() => shiftSlot(day, i, -1)}
                          >
                            <ArrowUp size={17} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="fs-icon-btn"
                            data-by="1"
                            disabled={i === day.slots.length - 1}
                            aria-label={`Move ${x.name} down`}
                            onClick={() => shiftSlot(day, i, 1)}
                          >
                            <ArrowDown size={17} aria-hidden="true" />
                          </button>
                        </div>
                        {open && (
                          <div className="fs-tune">
                            <div className="fs-tune-row">
                              <span>Sets</span>
                              <Stepper
                                label="Sets"
                                value={s.sets}
                                min={1}
                                max={edit.MAX_SETS}
                                onChange={(sets) =>
                                  change(
                                    edit.patchSlot(plan, day.id, s.id, {
                                      sets,
                                    }),
                                  )
                                }
                              />
                            </div>
                            <StepInput
                              key={s.exerciseId}
                              slot={s}
                              onCommit={(increment) => {
                                if (increment !== s.increment)
                                  change(
                                    edit.patchSlot(plan, day.id, s.id, {
                                      increment,
                                    }),
                                  );
                              }}
                            />
                            <div className="fs-tune-actions">
                              <button
                                type="button"
                                onClick={() =>
                                  setView({
                                    kind: "pick",
                                    dayId: day.id,
                                    slotId: s.id,
                                  })
                                }
                              >
                                <Repeat2 size={17} aria-hidden="true" />
                                Swap
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenSlot(null);
                                  change(
                                    edit.removeSlot(plan, day.id, s.id),
                                    `${x.name} removed`,
                                  );
                                }}
                              >
                                <Trash2 size={16} aria-hidden="true" />
                                Remove
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {tiring && <p className="fs-note fs-order-note">{tiring}</p>}
              {better && (
                <div className="fs-order">
                  <span>
                    Your order stays until you change it. The suggested order
                    starts with {exercise(better.slots[0].exerciseId).name}.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      change(
                        resetOrder(plan, day.id),
                        `${day.name} uses the suggested order`,
                      )
                    }
                  >
                    Use suggested order
                  </button>
                </div>
              )}
              {!day.slots.length && !message && (
                <p className="fs-note">Pick the first exercise for this day.</p>
              )}
              <button
                type="button"
                className="fs-secondary"
                onClick={() => {
                  setMessage("");
                  setView({ kind: "pick", dayId: day.id });
                }}
              >
                <Plus size={18} aria-hidden="true" />
                Add exercise
              </button>
              <div className="fs-day-settings">
                <NameInput
                  key={day.id}
                  label="Day name"
                  value={day.name}
                  onCommit={(name) =>
                    change(edit.renameDay(plan, day.id, name))
                  }
                />
                {plan.days.length > 1 && (
                  <>
                    {real ? (
                      <>
                        <div className="fs-position">
                          <span>Weekday</span>
                          <Segments
                            label="Weekday"
                            value={spots[plan.days.indexOf(day)]}
                            options={week.map(([letter, , name], i) => {
                              const other = plan.days[spots.indexOf(i)];
                              return {
                                value: i,
                                label: letter,
                                long:
                                  other && other.id !== day.id
                                    ? `${name}, swap with ${other.name}`
                                    : name,
                              };
                            })}
                            onChange={(to) =>
                              change(moveToWeekday(plan, day.id, to))
                            }
                          />
                        </div>
                        <div className="fs-tune-row">
                          <span>Time limit</span>
                          <MinutesSelect
                            label="Time limit"
                            value={limit}
                            onChange={(minutes) =>
                              change(setDayMinutes(plan, day.id, minutes))
                            }
                          />
                        </div>
                      </>
                    ) : (
                      <div className="fs-position">
                        <span>Place in the week</span>
                        <Segments
                          label="Place in the week"
                          value={plan.days.indexOf(day)}
                          options={plan.days.map((_, i) => ({
                            value: i,
                            label: `${i + 1}`,
                            long: `Workout ${i + 1} of ${plan.days.length}`,
                          }))}
                          onChange={(to) =>
                            change(edit.moveDay(plan, day.id, to))
                          }
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      className="fs-remove-day"
                      onClick={() => {
                        change(
                          edit.removeDay(plan, day.id),
                          real && plan.days.length === 2
                            ? `${day.name} and your weekdays removed`
                            : `${day.name} removed`,
                        );
                        closeSheet();
                      }}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      Remove day
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </Sheet>
      )}

      {view?.kind === "block" && (
        <Sheet
          title="Training block"
          view="block"
          onClose={closeSheet}
          footer={doneButton}
        >
          <p className="fs-note">
            A week here means one full trip through your plan, however many
            calendar days it takes.
          </p>
          <h3 className="fs-label">Building weeks</h3>
          <Segments
            label="Building weeks"
            value={plan.profile.buildingPasses}
            options={numbers(
              [3, 4, 5, 6],
              plan.profile.buildingPasses,
              "weeks",
            )}
            onChange={(buildingPasses) =>
              change({ ...plan, profile: { ...plan.profile, buildingPasses } })
            }
          />
          <h3 className="fs-label">Reps left in reserve</h3>
          <Segments
            label="Reps left in reserve"
            value={plan.profile.rir}
            options={numbers([1, 2, 3], plan.profile.rir, "in reserve")}
            onChange={(rir) =>
              change({ ...plan, profile: { ...plan.profile, rir } })
            }
          />
          <dl className="fs-surface fs-facts">
            <div>
              <dt>Weeks 1–{plan.profile.buildingPasses}</dt>
              <dd>Build with {plan.profile.rir} in reserve</dd>
            </div>
            <div>
              <dt>Week {plan.profile.buildingPasses + 1}</dt>
              <dd>Lighter, so you can recover</dd>
            </div>
          </dl>
        </Sheet>
      )}

      {view?.kind === "why" && (
        <Sheet
          title="Plan notes"
          view="why"
          onClose={closeSheet}
          footer={doneButton}
        >
          {notes.length > 0 && (
            <>
              <h3 className="fs-label">Worth checking</h3>
              <Notes items={notes} caution />
            </>
          )}
          <h3 className="fs-label">
            {ownEdits ? "Current schedule" : "How it was built"}
          </h3>
          <Notes items={ownEdits ? currentSchedule(plan) : plan.reasons} />
          {ownEdits && plan.reasons.length > 1 && (
            <More title="Original suggestion before your edits">
              <Notes
                items={plan.reasons.filter((r) => r !== edit.EDITED_REASON)}
              />
            </More>
          )}
        </Sheet>
      )}

      {view?.kind === "name" && (
        <Sheet
          title="Rename plan"
          view="name"
          onClose={closeSheet}
          footer={doneButton}
        >
          <NameInput
            label="Plan name"
            value={plan.name}
            onCommit={(name) => change({ ...plan, name })}
          />
        </Sheet>
      )}

      {view?.kind === "discard" && (
        <Sheet
          title="Discard your changes?"
          view="discard"
          onClose={closeSheet}
          footer={
            <>
              <button type="button" className="fs-primary" onClick={closeSheet}>
                Keep editing
              </button>
              <button type="button" className="fs-quiet" onClick={onCancel}>
                Discard changes
              </button>
            </>
          }
        >
          <p className="fs-note">
            Your edits to this plan have not been saved.
          </p>
        </Sheet>
      )}
    </div>
  );
}

/** Keeps the saved warnings and reasons in step with an edited plan. */
export function refresh(before: Plan, next: Plan): Plan {
  const reworked =
    !edit.same(before.days, next.days) ||
    !edit.same(before.profile.schedule, next.profile.schedule) ||
    before.profile.minutes !== next.profile.minutes;
  return {
    ...next,
    warnings: planWarnings(next),
    reasons:
      reworked && !next.reasons.includes(edit.EDITED_REASON)
        ? [...next.reasons, edit.EDITED_REASON]
        : next.reasons,
  };
}
