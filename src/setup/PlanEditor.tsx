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
  X,
} from "lucide-react";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  dayLimit,
  exercise,
  muscles,
  type Day,
  type Muscle,
  type Plan,
  type Slot,
} from "../model";
import { eligibleExercises } from "../planning/dose";
import { planWarnings } from "../planning/explain";
import { gymName } from "../builder/lifts";
import { play } from "../ui/motion";
import { fit } from "../ui/pane";
import { Whole } from "../ui/Whole";
import { Notes } from "../notes";
import * as edit from "./edit";
import { refresh } from "./refresh";
import {
  equipmentNames,
  hiddenBySetup,
  rankSwaps,
  type Swap,
} from "./equipment";
import { numbers, SearchBox, type NavAction } from "./Goals";
import { orderNote, resetOrder, suggestedOrder } from "./order";
import { InlineStatus, type Message } from "../ui/InlineStatus";
import { Segments } from "../ui/Segmented";
import { coverTap } from "../ui/tap";
import { Sheet, Stepper } from "./parts";
import {
  DayTime,
  minutesOf,
  placeOf,
  Reasons,
  spareText,
  timeFacts,
  usePlanWarnings,
  whenIdle,
} from "./plan-facts";
import { focusMover, useReorder } from "./reorder";
import {
  moveToWeekday,
  setDayMinutes,
  startSchedule,
  weekdays as week,
  weekOf,
  withoutSchedule,
} from "./schedule";
import { volumeSummary } from "./volume-meta";
import { MinutesSelect } from "./WeekFields";
import "./editor.css";

type View =
  | { kind: "day"; dayId: string }
  | { kind: "pick"; dayId: string; slotId?: string }
  | { kind: "block" }
  | { kind: "why" }
  | { kind: "name" };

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
  // The standard for bodyweight is 0, which is only wrong once someone types it.
  const bad =
    text !== current && text.trim() !== "" && edit.parseStep(text) === null;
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
  // From Plan a swap changes every workout with the lift. Here it does not.
  const elsewhere =
    slot &&
    plan.days.some(
      (d) =>
        d.id !== day.id &&
        d.slots.some((s) => s.exerciseId === slot.exerciseId),
    );
  return (
    <>
      {elsewhere && (
        <p className="fs-note">
          Changes only {day.name}. Your other workouts keep{" "}
          {exercise(slot.exerciseId).name}.
        </p>
      )}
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

/** A change with a way back. */
interface Done {
  text: string;
  /** The row or control it was made at. */
  at: string;
  /** The workout it is in, when that is a sheet of its own. */
  day?: string;
  /** For a row that is gone: where it was. */
  index?: number;
}
type Said = Done & Message;
interface Gone {
  id: string;
  index: number;
  /** The workout it was in. Without one it was a workout itself. */
  day?: string;
}

/** The rows, and the id of one that was just removed in its old place. */
function withGone<T extends { id: string }>(
  rows: T[],
  gone: Gone | null,
): (T | string)[] {
  if (!gone || rows.some(({ id }) => id === gone.id)) return rows;
  return [...rows.slice(0, gone.index), gone.id, ...rows.slice(gone.index)];
}

export default function PlanEditor({
  plan,
  title,
  back,
  saveLabel,
  pending = false,
  busy = false,
  entrance = "none",
  footerNotice,
  splitChoices,
  onChange,
  onSave,
  onGoals,
  onCancel,
}: {
  plan: Plan;
  /** Whether this is the plan in use or a new one. */
  title: "Edit plan" | "Review";
  /** To whatever came before, by its name. */
  back?: NavAction;
  saveLabel: string;
  /** Saving waits for goals that this plan does not follow yet. */
  pending?: boolean;
  busy?: boolean;
  /** How Review came up: with a new plan, as the next step, or at once. */
  entrance?: "built" | "forward" | "none";
  /** What Setup has to say about this plan before it is saved. */
  footerNotice?: ReactNode;
  /** Other splits for the same answers. Shown on Review only. */
  splitChoices?: ReactNode;
  /** exact restores an earlier plan as it was, without marking a new edit. */
  onChange: (plan: Plan, exact?: boolean) => void;
  onSave: () => void;
  /** Returns to the goal questions, at a given step when one is asked for. */
  onGoals: (step?: number, section?: "volume") => void;
  /** Left out where Back is already the way out. */
  onCancel?: () => void;
}) {
  const [view, setView] = useState<View | null>(null);
  /** Changing the order is its own mode, so a tap never both opens and moves. */
  const [reordering, setReordering] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [moved, setMoved] = useState("");
  /** The same for the lifts of the workout that is open. */
  const [sorting, setSorting] = useState(false);
  /** Several can be open, so opening one never moves the row that was tapped. */
  const [openSlots, setOpenSlots] = useState<ReadonlySet<string>>(new Set());
  /** The last change with a way back, and where it was made. */
  const [said, setSaid] = useState<Said | null>(null);
  /** What was removed keeps its place, for the message that it is gone. */
  const [gone, setGone] = useState<Gone | null>(null);
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const { list: lifts, mark: markLifts } = useReorder<HTMLDivElement>();
  const { list: sessions, mark: markDays } = useReorder<HTMLElement>();

  useLayoutEffect(coverTap, []);
  useLayoutEffect(() => {
    const body = bodyRef.current!;
    const ahead = getComputedStyle(body).direction === "rtl" ? -1 : 1;
    const anim =
      entrance === "built"
        ? // The whole week at once and in its place, so a tap always lands on
          // what is under the finger.
          play(body, [{ opacity: 0 }, { opacity: 1 }], 240, "--e-out")
        : entrance === "forward"
          ? play(
              body,
              [
                {
                  transform: `translate3d(${16 * ahead}px, 0, 0)`,
                  opacity: 0.2,
                },
                { transform: "translate3d(0, 0, 0)", opacity: 1 },
              ],
              "--t-move",
              "--e-move",
            )
          : undefined;
    return () => anim?.cancel();
    // Only as it comes up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    // The control that opened a sheet can be gone, for example after removing its day.
    if (!view && document.activeElement === document.body)
      heading.current?.focus({ preventScroll: true });
  }, [view]);

  // The first change needs a look at the whole week, so that is done before it.
  const opened = useRef(plan);
  useEffect(() => whenIdle(() => void planWarnings(opened.current)), []);

  const day =
    view?.kind === "day" || view?.kind === "pick"
      ? plan.days.find((d) => d.id === view.dayId)
      : undefined;
  const limit = day ? dayLimit(plan, day) : 0;
  const minutes = day ? minutesOf(day) : 0;
  const real = !!plan.profile.schedule;
  const weeks = plan.profile.buildingPasses + 1;
  const notes = usePlanWarnings(plan);
  const ownEdits = plan.reasons.includes(edit.EDITED_REASON);

  const change = (next: Plan, done?: Done) => {
    setMessage("");
    if (done) {
      setSaid({
        ...done,
        undo: () => {
          markLifts();
          markDays();
          onChange(plan, true);
          setSaid(null);
        },
      });
      const { at: id, day, index } = done;
      setGone(index === undefined ? null : { id, day, index });
    }
    // Its undo goes with the next change. The line itself stays a little, so
    // a second tap on a stepper below it finds the stepper where it was.
    else setSaid((was) => was && { ...was, undo: undefined });
    onChange(refresh(plan, next), true);
  };
  const stopReordering = () => {
    setReordering(false);
    setMoving(null);
    setMoved("");
  };
  const openDay = (dayId: string) => {
    stopReordering();
    setSorting(false);
    setOpenSlots(new Set());
    setView({ kind: "day", dayId });
  };
  const closeSheet = () => setView(null);
  const save = () => {
    const [empty] = edit.emptyDays(plan);
    if (!empty || pending) return onSave();
    openDay(empty.id);
    setMessage(`Add an exercise to ${empty.name}, or remove the day.`);
  };
  const addDay = () => {
    const added = edit.addDay(plan);
    if (!added) return;
    change(added.plan);
    openDay(added.dayId);
  };
  /** Focus stays with the workout that moved, so it can be moved again. */
  const placeDay = (d: Day, to: number, by = 0) => {
    const next = edit.moveDay(plan, d.id, to);
    markDays(() => {
      const row = sessions.current?.querySelector(`[data-item="${d.id}"]`);
      if (by) focusMover(row, by);
      else
        row
          ?.querySelector<HTMLElement>(".fs-session-pick")
          ?.focus({ preventScroll: true });
    }, d.id);
    change(next);
    setMoving(null);
    setMoved(`${d.name} moved to ${placeOf(next, to, true)}.`);
  };
  const pickDay = (d: Day, i: number) => {
    if (movingDay && movingDay.id !== d.id) return placeDay(movingDay, i);
    setMoved("");
    setMoving(movingDay ? null : d.id);
  };
  const shiftSlot = (d: Day, { id }: Slot, by: number) => {
    markLifts(
      () => focusMover(lifts.current?.querySelector(`[data-item="${id}"]`), by),
      id,
    );
    change(edit.moveSlot(plan, d.id, id, by));
    const at = d.slots.findIndex((s) => s.id === id);
    setMoved(
      `${exercise(d.slots[at].exerciseId).name} moved to place ${at + by + 1} of ${d.slots.length}.`,
    );
  };
  const toggleSlot = (id: string) => {
    const next = new Set(openSlots);
    if (!next.delete(id)) next.add(id);
    setOpenSlots(next);
  };

  /** The pair that moves a row, the same for workouts and for their lifts. */
  const movers = (
    name: string,
    [before, after]: [string, string],
    [first, last]: [boolean, boolean],
    move: (by: number) => void,
  ) => (
    <span className="fs-move">
      <button
        type="button"
        data-by="-1"
        disabled={first}
        aria-label={`Move ${name} ${before}`}
        onClick={() => move(-1)}
      >
        <ArrowUp size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>
      <button
        type="button"
        data-by="1"
        disabled={last}
        aria-label={`Move ${name} ${after}`}
        onClick={() => move(1)}
      >
        <ArrowDown size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </span>
  );
  /** Says what changed right where it changed, with the way back beside it. */
  const statusAt = (at: string, returnTo?: string, day?: string) => (
    <InlineStatus
      key="status"
      // Back on the plan, a change inside a workout is told at that workout.
      message={
        said && (said.at === at || (day && day === said.day && !inDay))
          ? said
          : null
      }
      onDone={() => setSaid(null)}
      vacated={gone?.id === at}
      returnTo={returnTo}
      className="fs-status"
    />
  );
  const doneButton = (
    <button type="button" className="fs-primary" onClick={closeSheet}>
      Done
    </button>
  );
  /** Where a row was. Its key stays, so what is said there is said once. */
  const vacancy = (id: string, className: string) => (
    <div className={`${className} is-gone`} key={id}>
      {statusAt(
        id,
        `[data-item="${id}"]:is(button), [data-item="${id}"] button`,
      )}
    </div>
  );
  const lineup = day
    ? withGone(day.slots, gone?.day === day.id ? gone : null)
    : [];
  const better = day && suggestedOrder(day, plan.profile);
  // Only for an order someone changed. The suggested order can also put a
  // lift before one it tires, on purpose.
  const tiring = day && better && orderNote(day);
  const inDay = view?.kind === "day" || view?.kind === "pick";
  const movingDay = plan.days.find((d) => d.id === moving);
  const volumeLine = volumeSummary(plan);
  const goal = edit.goalNames[plan.profile.goal];
  const gym = gymName(plan.profile);

  return (
    <div className="fs-page is-plan">
      <header className="fs-nav">
        {back ? (
          <button type="button" className="fs-back" onClick={back.onClick}>
            <ChevronLeft size={22} aria-hidden="true" />
            {back.label}
          </button>
        ) : (
          <span className="fs-brand">Formline</span>
        )}
        <span className="fs-nav-mid">{title}</span>
        {onCancel && (
          <button
            type="button"
            className="fs-action"
            aria-description="Leaves without saving"
            onClick={onCancel}
          >
            <X size={18} strokeWidth={1.8} aria-hidden="true" />
            Cancel
          </button>
        )}
      </header>

      <div className="fs-scroll" ref={fit}>
        <div className="fs-column" ref={bodyRef}>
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
            {/* A fact leads to where it is changed, like the block below. */}
            <button
              type="button"
              className="fs-meta"
              aria-label={`Edit goal: ${goal}`}
              onClick={() => onGoals()}
            >
              <span>
                Goal: <Whole>{goal}</Whole>
              </span>
              <ChevronRight size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fs-meta"
              aria-label={`Edit time: ${timeFacts(plan)}`}
              onClick={() => onGoals(2)}
            >
              <span>
                <Whole>{timeFacts(plan)}</Whole>
              </span>
              <ChevronRight size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
            {volumeLine && (
              <button
                type="button"
                className="fs-meta"
                aria-label={`Edit volume: ${volumeLine}`}
                onClick={() => onGoals(3, "volume")}
              >
                <span>
                  <Whole>{volumeLine}</Whole>
                </span>
                <ChevronRight size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="fs-meta"
              aria-label={`Edit equipment: ${gym}`}
              onClick={() => onGoals(3)}
            >
              <span>
                Equipment: <Whole>{gym}</Whole>
              </span>
              <ChevronRight size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

          {title === "Review" && splitChoices}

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
                <ChevronRight size={16} strokeWidth={1.8} aria-hidden="true" />
              </span>
            </span>
            <span
              className="pf-weeks"
              style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }}
            >
              {Array.from({ length: weeks }, (_, i) => (
                <i key={i} className={i === weeks - 1 ? "is-light" : ""}>
                  {i + 1}
                </i>
              ))}
            </span>
          </button>

          <section
            className="fs-schedule"
            aria-labelledby="workouts"
            ref={sessions}
          >
            <div className="fs-schedule-head">
              <h2 id="workouts">Workouts</h2>
              <span aria-live="polite">{movingDay && "Tap its new place"}</span>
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
            <p className="fs-sr" role="status">
              {moved}
            </p>
            <div className="fs-days">
              {withGone(plan.days, gone?.day ? null : gone).map((d) => {
                if (typeof d === "string") return vacancy(d, "fs-session-row");
                const i = plan.days.indexOf(d);
                const info = (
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
                );
                const place = (
                  <span className="fs-session-day pf-place">
                    {placeOf(plan, i)}
                  </span>
                );
                if (!reordering)
                  return (
                    <div
                      className="fs-session-row"
                      key={d.id}
                      data-moves={d.id}
                    >
                      <button
                        type="button"
                        className="fs-session"
                        data-item={d.id}
                        onClick={() => openDay(d.id)}
                      >
                        {place}
                        {info}
                        {d.slots.length > 0 && <DayTime plan={plan} day={d} />}
                        <ChevronRight
                          size={18}
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                      </button>
                      {statusAt(d.id, `[data-item="${d.id}"]`, d.id)}
                    </div>
                  );
                const spot = placeOf(plan, i, true);
                return (
                  <div
                    className={`fs-session is-reordering ${moving === d.id ? "is-moving" : ""}`}
                    key={d.id}
                    data-item={d.id}
                  >
                    {place}
                    <div className="fs-session-part" data-moves={d.id}>
                      <button
                        type="button"
                        className="fs-session-pick"
                        aria-pressed={moving === d.id}
                        aria-label={
                          movingDay && moving !== d.id
                            ? `Move ${movingDay.name} to ${spot}`
                            : `${spot}, ${d.name}`
                        }
                        onClick={() => pickDay(d, i)}
                      >
                        {info}
                      </button>
                      {movers(
                        d.name,
                        ["earlier", "later"],
                        [i === 0, i === plan.days.length - 1],
                        (by) => placeDay(d, i + by, by),
                      )}
                    </div>
                  </div>
                );
              })}
              {reordering ? (
                <p className="fs-add fs-reorder-hint">
                  Use the arrows, or tap a workout and then its new place.
                </p>
              ) : (
                plan.days.length < edit.MAX_DAYS && (
                  <button
                    type="button"
                    className="fs-add"
                    data-moves="add"
                    onClick={addDay}
                  >
                    <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
                    Add day
                  </button>
                )
              )}
              {(plan.reasons.length > 0 || notes.length > 0) && (
                <button
                  type="button"
                  className="fs-notes"
                  data-moves="notes"
                  aria-label="Plan notes"
                  aria-describedby={notes.length ? "plan-notes" : undefined}
                  onClick={(event) => {
                    // WebKit does not focus the tapped button before showModal.
                    event.currentTarget.focus({ preventScroll: true });
                    setView({ kind: "why" });
                  }}
                >
                  Plan notes{notes.length > 0 && ` · ${notes.length}`}
                  {notes.length > 0 && (
                    <span id="plan-notes" className="fs-sr">
                      {plural(notes.length, "thing")} worth checking
                    </span>
                  )}
                  <ChevronRight
                    size={18}
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>
            <p className="fs-note" data-moves="hint">
              {real
                ? "Miss a day? Your next workout waits."
                : "Train on any days, in this order."}
            </p>
            {(real || plan.days.length > 1) && (
              <button
                type="button"
                className="fs-text-btn"
                data-moves="weekdays"
                onClick={() => {
                  stopReordering();
                  if (real)
                    change(
                      { ...plan, profile: withoutSchedule(plan.profile) },
                      { text: "Weekdays removed", at: "weekdays" },
                    );
                  else
                    change(startSchedule(plan), {
                      text: "Weekdays set. Tap a workout to change its day.",
                      at: "weekdays",
                    });
                }}
              >
                {real ? "Remove weekdays" : "Choose weekdays"}
              </button>
            )}
            {statusAt("weekdays")}
          </section>
        </div>
      </div>

      <footer className="fs-foot">
        <div className="fs-column">
          {footerNotice}
          <button
            type="button"
            className="fs-primary"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={save}
          >
            {busy && <i className="ui-spinner" aria-hidden="true" />}
            {busy ? "Updating plan…" : saveLabel}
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
          footer={view.kind === "day" ? <>{doneButton}</> : undefined}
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
                const old = day.slots.find((s) => s.id === view.slotId);
                if (old)
                  change(edit.swapSlot(plan, day.id, old.id, id), {
                    text: `Replaced ${exercise(old.exerciseId).name}`,
                    at: old.id,
                    day: day.id,
                  });
                else change(edit.addSlot(plan, day.id, id));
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
                  className={`fs-time ${minutes > limit ? "is-over" : ""}`}
                  role="status"
                  data-cover
                >
                  <span>
                    <b>{minutes} min</b> <span>{limit} min limit</span>
                  </span>{" "}
                  <span>
                    {spareText(minutes, limit)}
                    {minutes > limit
                      ? ". Trim a set or move a lift."
                      : ", with warm-ups and rest"}
                  </span>
                </p>
              )}
              {day.slots.length > 1 && (
                <div className="fs-lifts-head">
                  <h3>{plural(day.slots.length, "exercise")}</h3>
                  <button
                    type="button"
                    className="fs-text-btn"
                    onClick={() => {
                      setMoved("");
                      setSorting(!sorting);
                    }}
                  >
                    {sorting ? "Done reordering" : "Reorder"}
                  </button>
                  <p className="fs-sr" role="status">
                    {sorting && moved}
                  </p>
                </div>
              )}
              {/* What is below the lifts travels with them. */}
              <div className="fs-day-parts" ref={lifts}>
                {lineup.length > 0 && (
                  <div className="fs-surface fs-lifts">
                    {lineup.map((s, i) => {
                      if (typeof s === "string") return vacancy(s, "fs-lift");
                      const x = exercise(s.exerciseId);
                      const order = sorting && day.slots.length > 1;
                      const open = openSlots.has(s.id) && !order;
                      const facts = (
                        <span>
                          <b>{x.name}</b>
                          <small>
                            {/* Open, the stepper below shows it. */}
                            <span className={open ? "fs-sr" : undefined}>
                              {plural(s.sets, "set")} ·{" "}
                            </span>
                            {x.repLow}–{x.repHigh} reps
                            {x.isUnilateral ? " a side" : ""} ·{" "}
                            <span>{edit.muscleNames[x.muscleGroup]}</span>
                          </small>
                        </span>
                      );
                      return (
                        <div
                          className={`fs-lift ${open ? "is-open" : ""}`}
                          key={s.id}
                          data-item={s.id}
                          data-moves={s.id}
                        >
                          {order ? (
                            <div className="fs-lift-main">
                              <div className="fs-lift-name">{facts}</div>
                              {movers(
                                x.name,
                                ["up", "down"],
                                [s === day.slots[0], s === day.slots.at(-1)],
                                (by) => shiftSlot(day, s, by),
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="fs-lift-name"
                              aria-expanded={open}
                              onClick={() => toggleSlot(s.id)}
                            >
                              {facts}
                              <ChevronRight
                                className="fs-turn"
                                size={18}
                                strokeWidth={1.8}
                                aria-hidden="true"
                              />
                            </button>
                          )}
                          {open && (
                            <div
                              className="fs-tune"
                              role="group"
                              aria-label={x.name}
                            >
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
                                    toggleSlot(s.id);
                                    markLifts();
                                    change(
                                      edit.removeSlot(plan, day.id, s.id),
                                      {
                                        text: `${x.name} removed`,
                                        at: s.id,
                                        day: day.id,
                                        index: i,
                                      },
                                    );
                                  }}
                                >
                                  <Trash2 size={16} aria-hidden="true" />
                                  Remove
                                </button>
                              </div>
                            </div>
                          )}
                          {statusAt(
                            s.id,
                            `[data-item="${s.id}"] .fs-lift-name`,
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {statusAt("order", ".fs-order button")}
                {tiring && <p className="fs-note fs-order-note">{tiring}</p>}
                {better && (
                  <div className="fs-order" data-moves="order">
                    <span>
                      Your order stays until you change it. The suggested order
                      starts with {exercise(better.slots[0].exerciseId).name}.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        change(resetOrder(plan, day.id), {
                          text: "Uses the suggested order",
                          at: "order",
                          day: day.id,
                        })
                      }
                    >
                      Use suggested order
                    </button>
                  </div>
                )}
                {!day.slots.length && !message && (
                  <p className="fs-note">
                    Pick the first exercise for this day.
                  </p>
                )}
                <button
                  type="button"
                  className="fs-secondary"
                  data-moves="add"
                  onClick={() => {
                    setMessage("");
                    setView({ kind: "pick", dayId: day.id });
                  }}
                >
                  <Plus size={18} aria-hidden="true" />
                  Add exercise
                </button>
                <div className="fs-day-settings" data-moves="settings">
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
                              className="fs-week-rail"
                              label="Weekday"
                              value={weekOf(plan)[plan.days.indexOf(day)]}
                              options={week.map(([letter, , name], i) => {
                                const other =
                                  plan.days[weekOf(plan).indexOf(i)];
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
                          <span>Place in the plan</span>
                          <Segments
                            label="Place in the plan"
                            value={plan.days.indexOf(day)}
                            options={plan.days.map((_, i) => ({
                              value: i,
                              label: `${i + 1}`,
                              long: `Day ${i + 1}`,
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
                          markDays();
                          change(edit.removeDay(plan, day.id), {
                            text:
                              real && plan.days.length === 2
                                ? `${day.name} and your weekdays removed`
                                : `${day.name} removed`,
                            at: day.id,
                            index: plan.days.indexOf(day),
                          });
                          closeSheet();
                        }}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                        Remove day
                      </button>
                    </>
                  )}
                </div>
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
              <Notes items={notes} />
            </>
          )}
          <h3 className="fs-label">
            {ownEdits ? "Current schedule" : "Why this plan?"}
          </h3>
          <Reasons plan={plan} edited={ownEdits} />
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
    </div>
  );
}
