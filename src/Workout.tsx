import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Info,
  Plus,
  Undo2,
  X,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import type { Entry, LoggedSet, Muscle, Session, WorkoutProps } from "./model";
import {
  answerFeedback,
  answerRecovery,
  asksFeedback,
  bestSet,
  closeSession,
  countSets,
  draftFor,
  draftReps,
  exerciseOf,
  fellShort,
  formatLoad,
  formatNumber,
  formatRir,
  formatSet,
  formatSides,
  incrementOf,
  isBodyweight,
  usesPair,
  isDone,
  isLogged,
  loggedSets,
  MAX_KG,
  MAX_REPS,
  muscleName,
  replaceAt,
  muscleOf,
  nextOpenEntry,
  parseKg,
  parseReps,
  previousWork,
  recoverySource,
  replaceEntry,
  REST_MS,
  step,
  STOP_REASONS,
  STOP_SHORT,
  toLogged,
  unaskedMuscles,
  type Draft,
  type SetValue,
} from "./workout/logic";
import { More, Notes, Reason, Rows } from "./notes";
import { Mark } from "./ui/marks";
import { useFit } from "./ui/pane";
import { Choice } from "./ui/Segmented";
import { clearDrafts, loadDrafts, saveDrafts } from "./workout/drafts";
import {
  ExerciseList,
  FeedbackCard,
  RestBar,
  Sheet,
  Stepper,
} from "./workout/parts";
import SetLog from "./workout/SetLog";
import { plannedSlot } from "./workout/swap";
import "./workout.css";

type Field = "kg" | "reps" | "left" | "right";

/** A second tap this soon and this close to a Log tap is a double tap. */
const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_PX = 24;

type Open =
  | { kind: "exercises" | "options" | "finish" | "target" }
  | { kind: "stop"; entry: number; set: number }
  | null;

interface Undo {
  label: string;
  entry: number;
  sets: SetValue[];
  restUntil: number | null;
  draft?: { key: string; value: Draft };
}

const RIR_OPTIONS = [
  [0, "0"],
  [1, "1"],
  [2, "2"],
  [3, "3"],
  [4, "4+"],
  [null, "Not sure"],
] as const;

/** Swapping is wired by the app. Without it, nothing about it is shown. */
type Props = WorkoutProps & {
  /** `back` returns to the sheet that the swap was chosen in. */
  onSwap?: (index: number, back: () => void) => void;
};

export default function Workout(props: Props) {
  const session = props.state.active;
  return session ? (
    <LiveWorkout key={session.id} {...props} session={session} />
  ) : null;
}

function LiveWorkout({
  state,
  session,
  onChange,
  onExit,
  onFinish,
  onSwap,
}: Props & { session: Session }) {
  const [picked, setPicked] = useState<{ slot: string; set: number } | null>(
    null,
  );
  const [drafts, setDrafts] = useState(() => loadDrafts(session));
  // Home and reload unmount this screen, so typed entries wait in this tab.
  useEffect(() => saveDrafts(session, drafts), [session, drafts]);
  const [open, setOpen] = useState<Open>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [error, setError] = useState<Field | null>(null);
  const [dismissed, setDismissed] = useState<Muscle[]>([]);
  // Keeps a card in place after its first answer when work was done out of order.
  const [askedAt, setAskedAt] = useState<Partial<Record<Muscle, string>>>({});
  const [announcement, setAnnouncement] = useState("");

  const kgRef = useRef<HTMLInputElement>(null);
  const repsRef = useRef<HTMLInputElement>(null);
  const leftRef = useRef<HTMLInputElement>(null);
  const rightRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useFit(scrollRef);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const rowRef = useRef<HTMLButtonElement>(null);

  // Two quick taps can land before the parent re-renders, so build each change
  // on the newest session rather than the one captured by the last render.
  const latest = useRef(session);
  useLayoutEffect(() => {
    latest.current = session;
  }, [session]);
  const update = (change: (current: Session) => Session) => {
    const next = change(latest.current);
    if (next === latest.current) return;
    latest.current = next;
    onChange(next);
  };

  const { entries } = session;
  const at = Math.min(session.index, entries.length - 1);
  const entry = entries[at];
  const previous = useMemo(
    () => (entry ? previousWork(state, entry) : null),
    [state.history, entry?.slot.id, entry?.slot.exerciseId],
  );
  const slotId = entry?.slot.id ?? "";
  const pick = picked?.slot === slotId ? picked.set : null;
  const firstOpen = entry ? entry.sets.indexOf(null) : -1;
  const editing = !!entry && (pick !== null || firstOpen >= 0);
  const mode = editing ? "edit" : "done";

  // Moving between exercises, or finishing one, starts at its heading.
  const view = `${slotId}:${mode}`;
  const lastView = useRef(view);
  useLayoutEffect(() => {
    if (lastView.current === view) return;
    lastView.current = view;
    scrollRef.current?.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [view]);

  const selected = pick ?? firstOpen;
  const lastRow = useRef(`${view}:${selected}`);
  useLayoutEffect(() => {
    const row = `${view}:${selected}`;
    const sameView = lastRow.current.startsWith(`${view}:`);
    if (lastRow.current !== row && sameView)
      rowRef.current?.scrollIntoView({ block: "nearest" });
    lastRow.current = row;
  }, [view, selected]);

  // The rest timer, unequal sides and errors make the editor taller, and a
  // stop reason makes a row taller. Neither may cover the set being logged.
  const ledgerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!scrollRef.current || !ledgerRef.current) return;
    let first = true;
    const observer = new ResizeObserver(() => {
      // Observing reports once straight away. Opening stays at the heading.
      if (!first) rowRef.current?.scrollIntoView({ block: "nearest" });
      first = false;
    });
    observer.observe(scrollRef.current);
    observer.observe(ledgerRef.current);
    return () => observer.disconnect();
  }, [view]);

  // Logging puts the next set, the next exercise or a question under the same
  // thumb. A double tap must not log, leave or answer it.
  const lastTap = useRef({ x: 0, y: 0 });
  const lastLog = useRef<{ at: number; x: number; y: number } | null>(null);
  const ignoreDoubleTap = (event: MouseEvent) => {
    const { clientX: x, clientY: y, detail } = event;
    const log = lastLog.current;
    if (
      log &&
      detail > 0 && // Zero means a keyboard or screen reader pressed it.
      performance.now() - log.at < DOUBLE_TAP_MS &&
      Math.hypot(x - log.x, y - log.y) < DOUBLE_TAP_PX
    ) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    lastLog.current = null;
    lastTap.current = { x, y };
  };

  const finish = () => {
    setOpen(null);
    clearDrafts();
    onFinish(closeSession(latest.current));
  };
  const setFeedback = (muscle: Muscle, patch: object) =>
    update((s) => answerFeedback(s, muscle, patch));
  const goTo = (index: number) => {
    if (editingLogged) dropDraft(key);
    setOpen(null);
    setPicked(null);
    setError(null);
    update((s) => (s.index === index ? s : { ...s, index }));
  };

  const finishSheet = open?.kind === "finish" && (
    <FinishSheet
      session={session}
      onClose={() => setOpen(null)}
      onFinish={finish}
      onExit={onExit}
      onFeedback={setFeedback}
    />
  );
  const title = `${session.name}, ${session.deload ? "lighter week" : `week ${session.pass}`}`;

  if (!entry)
    return (
      <main className="workout" aria-label="Active workout">
        <header className="wk-nav">
          <button type="button" className="wk-back" onClick={onExit}>
            <ChevronLeft size={20} aria-hidden /> Home
          </button>
        </header>
        <div className="wk-empty">
          <h1>No exercises today</h1>
          <p>Go home to add some, or finish to move on.</p>
          <button type="button" className="wk-primary" onClick={finish}>
            Finish workout
          </button>
        </div>
      </main>
    );

  const item = exerciseOf(entry);
  const muscle = muscleOf(entry);
  const original = plannedSlot(state, at);
  const swapped = original && original.exerciseId !== item.id;
  const swapButton = onSwap && original && !loggedSets(entry).length && (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => {
        setOpen(null);
        onSwap(at, () => setOpen(open));
      }}
    >
      Swap exercise<small>Just today or from now on</small>
    </button>
  );
  const current = entry.sets[selected];
  const key = `${slotId}:${selected}`;
  const base = editing ? draftFor(entry, selected) : null;
  const draft = drafts[key] ?? base;
  const editingLogged = isLogged(current);
  const dirty =
    editingLogged &&
    !!draft &&
    !!base &&
    (draft.kg !== base.kg ||
      draft.reps !== base.reps ||
      (draft.rir ?? null) !== base.rir ||
      draft.side !== base.side ||
      (draft.side === "unequal" &&
        (draft.left !== base.left || draft.right !== base.right)));

  const previousSet = previous?.entry.sets[selected];
  const kg = draft ? parseKg(draft.kg) : null;
  const reps = draft ? parseReps(draft.reps) : null;
  const increment = incrementOf(entry);
  const bodyweight = isBodyweight(entry);
  const extraReps = entry.target.reps + 1;
  const offersExtra =
    entry.target.tryExtra === true && selected === 0 && !editingLogged;

  const setDraft = (patch: Partial<Draft>) => {
    if (!base) return;
    lastLog.current = null;
    setError(null);
    setDrafts((all) => ({
      ...all,
      [key]: { ...(all[key] ?? base), ...patch },
    }));
  };
  const dropDraft = (target: string) =>
    setDrafts(({ [target]: _, ...rest }) => rest);

  const select = (index: number) => {
    // Unsaved edits to a logged set are dropped, so the log never misleads.
    if (editingLogged) dropDraft(key);
    setError(null);
    setPicked({ slot: slotId, set: index });
  };

  /** Every change to sets goes through here, so each one can be undone. */
  const commit = (
    sets: SetValue[],
    label: string,
    restUntil = latest.current.restUntil,
  ) => {
    setUndo({
      label,
      entry: at,
      sets: latest.current.entries[at].sets,
      restUntil: latest.current.restUntil,
      draft: draft && !editingLogged ? { key, value: draft } : undefined,
    });
    setError(null);
    setOpen(null);
    setPicked(null);
    // Adding or ending other sets keeps what is typed for an open one.
    if (editingLogged || sets[selected] !== entry.sets[selected])
      dropDraft(key);
    setAnnouncement(label);
    update((s) => {
      const changed = replaceEntry(s, at, sets);
      // No rest is needed once nothing is left to do.
      return {
        ...changed,
        restUntil: countSets(changed).open ? restUntil : null,
      };
    });
  };

  const applyUndo = () => {
    if (!undo) return;
    const { draft: saved } = undo;
    if (editingLogged) dropDraft(key);
    if (saved) setDrafts((all) => ({ ...all, [saved.key]: saved.value }));
    setAnnouncement(`Undone: ${undo.label}`);
    setPicked(null);
    setOpen(null);
    setUndo(null);
    update((s) => ({
      ...replaceEntry(s, undo.entry, undo.sets),
      index: undo.entry,
      restUntil: undo.restUntil,
    }));
  };

  const log = (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const set = toLogged(entry, draft, current);
    if (!set) {
      const field: Field =
        kg === null
          ? "kg"
          : draft.side !== "unequal"
            ? "reps"
            : parseReps(draft.left) === null
              ? "left"
              : "right";
      setError(field);
      ({ kg: kgRef, reps: repsRef, left: leftRef, right: rightRef })[
        field
      ].current?.focus();
      return;
    }
    lastLog.current = { at: performance.now(), ...lastTap.current };
    const sets = replaceAt(entry.sets, selected, set);
    if (document.activeElement instanceof HTMLInputElement)
      document.activeElement.blur();
    commit(
      sets,
      `Set ${selected + 1} ${editingLogged ? "saved" : "logged"}`,
      editingLogged ? undefined : Date.now() + REST_MS,
    );
    // The set is already safe. The reason is a follow-up, never a gate.
    if (fellShort(entry, set) && !set.stop)
      setOpen({ kind: "stop", entry: at, set: selected });
  };

  const setStop = (stop: LoggedSet["stop"]) => {
    if (open?.kind !== "stop") return;
    const { entry: entryAt, set: setAt } = open;
    update((s) => {
      const sets = s.entries[entryAt].sets;
      const value = sets[setAt];
      return isLogged(value)
        ? replaceEntry(s, entryAt, replaceAt(sets, setAt, { ...value, stop }))
        : s;
    });
    if (stop !== "discomfort") setOpen(null);
  };

  const skipRest = () =>
    commit(
      entry.sets.map((set) => set ?? "skip"),
      `${item.name} ended`,
    );
  const addSet = () => {
    commit([...entry.sets, null], "Set added");
    setPicked({ slot: slotId, set: entry.sets.length });
  };

  const next = nextOpenEntry(session, at);
  const following = entries[at + 1];
  const source = recoverySource(state, muscle);
  const recovery = session.recovery[muscle];
  const showRecovery =
    !!source &&
    !dismissed.includes(muscle) &&
    (!recovery || !loggedSets(entry).length);
  const stopSet =
    open?.kind === "stop" ? entries[open.entry]?.sets[open.set] : null;

  const target =
    `${entry.target.kg === null ? "" : `${formatLoad(entry, entry.target.kg)} × `}${entry.target.reps} ${entry.target.kg === null ? "reps" : ""}`.trim();

  // "Set 1 logged" reads as "Undo set 1", with the rest left to screen readers.
  const undoSet = undo && /^Set (\d+) (.+)$/.exec(undo.label);
  const undoButton = undo && (
    <button type="button" className="wk-quiet wk-undo" onClick={applyUndo}>
      <Undo2 size={18} aria-hidden />
      <span>
        Undo{undoSet && ` set ${undoSet[1]}`}
        <span className="wk-sr">
          {undoSet ? ` ${undoSet[2]}` : `: ${undo.label}`}
        </span>
      </span>
    </button>
  );
  const rest = (
    <RestBar
      until={session.restUntil}
      onChange={(restUntil) => update((s) => ({ ...s, restUntil }))}
    />
  );

  const progress = countSets(session);
  // A comfort limit changes what is safe to lift, so it is never tucked away.
  // Every target shaped by a discomfort report says so in its reason.
  const caution = /discomfort/i.test(entry.target.reason);
  const targetLine = `${target}, ${formatRir(entry.target.rir)} in reserve${item.isUnilateral ? ", each side" : ""}`;

  /** Only what needs attention. An unchanged load says nothing. */
  const note = () => {
    if (dirty) return "Unsaved edit";
    if (offersExtra) return `Rep ${extraReps} is optional`;
    if (!isLogged(previousSet) || kg === null)
      return usesPair(item) ? "kg per hand" : "";
    const diff = kg - previousSet.kg;
    if (Math.abs(diff) < 0.005) return "";
    return `${diff > 0 ? "+" : "−"}${formatNumber(Math.abs(diff))} kg vs last`;
  };

  return (
    <main
      className="workout"
      aria-label="Active workout"
      onClickCapture={ignoreDoubleTap}
    >
      <header className="wk-nav">
        <button
          type="button"
          className="wk-back"
          aria-label={`Home. ${session.name} stays open`}
          onClick={onExit}
        >
          <ChevronLeft size={22} aria-hidden />{" "}
          <span>{session.name.length > 6 ? "Today" : session.name}</span>
        </button>
        <button
          type="button"
          className="wk-title"
          aria-haspopup="dialog"
          aria-label={`${title}. Exercise ${at + 1} of ${entries.length}, ${progress.logged} of ${progress.total} sets logged. Show all exercises`}
          onClick={(event) => {
            // WebKit does not focus a tapped button, so sheets could not return focus.
            event.currentTarget.focus({ preventScroll: true });
            setOpen({ kind: "exercises" });
          }}
        >
          <span className="wk-num">
            Exercise {at + 1} of {entries.length}
          </span>
          <ChevronDown size={18} aria-hidden />
        </button>
        <button
          type="button"
          className="wk-finish"
          aria-haspopup="dialog"
          onClick={() => setOpen({ kind: "finish" })}
        >
          Finish
        </button>
        <span className="wk-progress" aria-hidden>
          {entries.map((item, i) => (
            <i
              key={item.slot.id}
              data-current={i === at || undefined}
              data-state={
                isDone(item)
                  ? "done"
                  : i === at || item.sets.some((set) => set !== null)
                    ? "started"
                    : undefined
              }
            />
          ))}
        </span>
      </header>

      {/* Every other place on this screen is a control. */}
      <div data-toast-slot />

      <div className="wk-layout" data-mode={mode}>
        <nav className="wk-rail" aria-label="Exercises">
          <ExerciseList session={session} onPick={goTo} />
        </nav>

        <div className="wk-top" ref={scrollRef}>
          <div className="wk-heading">
            {!editing && (
              <div className="wk-complete-mark">
                <Check size={18} strokeWidth={2.4} aria-hidden />
              </div>
            )}
            <h1 ref={headingRef} tabIndex={-1} data-heading>
              {item.name}
              {!editing &&
                (loggedSets(entry).length === entry.sets.length
                  ? " complete"
                  : loggedSets(entry).length
                    ? " ended early"
                    : " skipped")}
            </h1>
          </div>

          {editing ? (
            <>
              <button
                type="button"
                className="wk-target wk-num"
                aria-haspopup="dialog"
                aria-label={`Target ${targetLine}. Show details`}
                onClick={(event) => {
                  // WebKit does not focus the tapped button before showModal.
                  event.currentTarget.focus({ preventScroll: true });
                  setOpen({ kind: "target" });
                }}
              >
                Target {targetLine}
                <Info size={16} aria-hidden />
              </button>
              {swapped && <p className="wk-note">Swapped for today</p>}
              {!swapped && !previous && !session.deload && !caution && (
                <p className="wk-first">
                  First session. Today sets your baseline.
                </p>
              )}
              {caution && (
                <p className="wk-caution" role="note">
                  {entry.target.reason}
                </p>
              )}

              {showRecovery && (
                <section
                  className="wk-card wk-recovery"
                  aria-label={`${muscleName(muscle)} recovery`}
                >
                  <div className="wk-recovery-head">
                    <p>
                      How did your {muscleName(muscle)} recover?
                      <span className="wk-sr">
                        {" "}
                        Last trained in {source.name}
                      </span>
                    </p>
                    <button
                      type="button"
                      className="wk-icon-btn"
                      aria-label={
                        recovery ? "Hide recovery question" : "Not now"
                      }
                      onClick={() => setDismissed([...dismissed, muscle])}
                    >
                      <X size={17} aria-hidden />
                    </button>
                  </div>
                  <Choice
                    label={`${muscleName(muscle)} recovery`}
                    options={[
                      ["sore", "Still sore"],
                      ["ready", "Ready"],
                      ["early", "Ready early"],
                    ]}
                    value={recovery}
                    onChange={(answer) =>
                      update((s) => answerRecovery(s, muscle, answer))
                    }
                  />
                </section>
              )}

              <div ref={ledgerRef} className="wk-log">
                <SetLog
                  entry={entry}
                  previousEntry={previous?.entry}
                  selected={selected}
                  draft={draft}
                  select={select}
                  rowRef={rowRef}
                />
              </div>
              <div className="wk-row-actions">
                <button type="button" className="wk-quiet" onClick={addSet}>
                  <Plus size={18} aria-hidden /> Add set
                </button>
                {firstOpen < 0 && (
                  <button
                    type="button"
                    className="wk-quiet"
                    onClick={() => {
                      if (editingLogged) dropDraft(key);
                      setError(null);
                      setPicked(null);
                    }}
                  >
                    Done editing
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <Summary
                entry={entry}
                previous={previous ? bestSet(previous.entry) : null}
              />
              <div className="wk-row-actions">
                <button
                  type="button"
                  className="wk-quiet"
                  onClick={() => select(0)}
                >
                  Edit sets
                </button>
                {undoButton}
              </div>
              {(asksFeedback(session, at) || askedAt[muscle] === slotId) && (
                <FeedbackCard
                  muscle={muscle}
                  value={session.feedback[muscle]}
                  onChange={(patch) => {
                    setAskedAt({ ...askedAt, [muscle]: slotId });
                    setFeedback(muscle, patch);
                  }}
                />
              )}
            </>
          )}

          <div className="wk-lifts">
            <button
              type="button"
              className="wk-lift-prev"
              aria-label="Previous exercise"
              disabled={at === 0}
              onClick={() => goTo(at - 1)}
            >
              <ChevronLeft size={22} aria-hidden />
            </button>
            <button
              type="button"
              className="wk-lift-next"
              aria-label="Next exercise"
              aria-describedby={following ? "wk-following" : undefined}
              disabled={!following}
              onClick={() => goTo(at + 1)}
            >
              {following ? (
                <>
                  <span className="wk-lift-key">Next</span>
                  <strong>{exerciseOf(following).name}</strong>
                  <span className="wk-figure">
                    {following.sets.length}
                    <i>×</i>
                    {following.target.reps}
                  </span>
                  <ChevronRight size={22} aria-hidden />
                </>
              ) : (
                <span className="wk-lift-key">Last exercise</span>
              )}
            </button>
            {following && (
              <span id="wk-following" hidden>
                {exerciseOf(following).name}, {following.sets.length} sets of{" "}
                {following.target.reps}
              </span>
            )}
          </div>
        </div>

        {editing && draft ? (
          <form className="wk-editor" aria-label="Set editor" onSubmit={log}>
            {rest}
            <div className="wk-editor-head">
              <div className="wk-editor-title">
                <h2>
                  {editingLogged ? "Edit set" : "Set"} {selected + 1} of{" "}
                  {entry.sets.length}
                </h2>
                <span className="wk-delta wk-num">{note()}</span>
              </div>
              {undoButton}
            </div>
            <div className="wk-fields" data-sides={draft.side}>
              <Stepper
                name="kg"
                label={bodyweight ? "Added weight" : "Weight"}
                unit="kg"
                caption={bodyweight ? "added kg" : "kg"}
                value={draft.kg}
                placeholder="–"
                delta={increment}
                canLower={kg !== null && kg > 0}
                invalid={error === "kg"}
                describedBy={error === "kg" ? "wk-error" : undefined}
                inputRef={kgRef}
                onChange={(value) => setDraft({ kg: value })}
                onStep={(by) => setDraft({ kg: step(kg, by, 0, MAX_KG) })}
              />
              {draft.side === "unequal" ? (
                <div className="wk-sides" role="group" aria-label="Reps">
                  {(["left", "right"] as const).map((side) => {
                    const count = parseReps(draft[side]);
                    return (
                      <Stepper
                        key={side}
                        name="reps"
                        label={side === "left" ? "Left reps" : "Right reps"}
                        unit="reps"
                        caption={side === "left" ? "left" : "right"}
                        value={draft[side]}
                        placeholder="–"
                        delta={1}
                        canLower={count !== null && count > 1}
                        invalid={error === side}
                        describedBy={error === side ? "wk-error" : undefined}
                        inputRef={side === "left" ? leftRef : rightRef}
                        onChange={(value) => setDraft({ [side]: value })}
                        onStep={(by) =>
                          setDraft({ [side]: step(count, by, 1, MAX_REPS) })
                        }
                      />
                    );
                  })}
                </div>
              ) : (
                <Stepper
                  name="reps"
                  label={
                    !item.isUnilateral
                      ? "Reps"
                      : draft.side === "one"
                        ? "Reps, one side"
                        : "Reps per side"
                  }
                  unit="reps"
                  caption="reps"
                  value={draft.reps}
                  placeholder="–"
                  delta={1}
                  canLower={reps !== null && reps > 1}
                  invalid={error === "reps"}
                  describedBy={error === "reps" ? "wk-error" : undefined}
                  inputRef={repsRef}
                  onChange={(value) => setDraft({ reps: value })}
                  onStep={(by) =>
                    setDraft({ reps: step(reps, by, 1, MAX_REPS) })
                  }
                />
              )}
              {item.isUnilateral && (
                <Choice
                  label="Sides completed"
                  options={[
                    ["both", "Both sides"],
                    ["unequal", "Unequal"],
                    ["one", "One side only"],
                  ]}
                  value={draft.side}
                  onChange={(side) => {
                    // The counts typed so far are the starting point.
                    if (side === "unequal")
                      setDraft({ side, left: draft.reps, right: draft.reps });
                    // Pressing the chosen option again leaves it chosen.
                    else if (side) setDraft({ side });
                  }}
                />
              )}
            </div>
            <div className="wk-rir">
              <p className="wk-field-label" aria-hidden>
                <span>Reps left in reserve</span>
                <span>Optional</span>
              </p>
              <Choice
                label="Reps in reserve"
                apart
                options={RIR_OPTIONS}
                value={draft.rir}
                onChange={(rir) => setDraft({ rir })}
              />
            </div>
            {error && (
              <p className="wk-error" id="wk-error" role="alert">
                {error === "kg"
                  ? Number(draft.kg.replace(",", ".")) > MAX_KG
                    ? `Enter ${MAX_KG} kg or less.`
                    : "Enter the weight you used."
                  : Number(draft[error]) > MAX_REPS
                    ? `Enter ${MAX_REPS} reps or fewer.`
                    : "Enter at least 1 rep, or skip the set."}
              </p>
            )}
            <div className="wk-cta">
              <button type="submit" className="wk-primary wk-log-btn">
                <span>
                  {editingLogged ? "Save" : "Log"} set {selected + 1}
                </span>
                <Echo draft={draft} bodyweight={bodyweight} />
              </button>
              <button
                type="button"
                className="wk-more"
                aria-label="Set options"
                aria-haspopup="dialog"
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  setOpen({ kind: "options" });
                }}
              >
                <Ellipsis size={22} aria-hidden />
              </button>
            </div>
          </form>
        ) : (
          <div className="wk-editor wk-next">
            {rest}
            <p>
              {next === null
                ? "All sets done"
                : `Next: ${exerciseOf(entries[next]).name}`}
            </p>
            <button
              type="button"
              className="wk-primary"
              onClick={() =>
                next === null ? setOpen({ kind: "finish" }) : goTo(next)
              }
            >
              {next === null ? "Finish workout" : "Next exercise"}
            </button>
          </div>
        )}
      </div>

      <p className="wk-sr" role="status">
        {announcement}
      </p>

      {open?.kind === "exercises" && (
        <Sheet title="Today’s exercises" onClose={() => setOpen(null)}>
          <p className="wk-note">{title}</p>
          <ExerciseList session={session} onPick={goTo} />
          {editing && swapButton && (
            <div className="wk-actions">{swapButton}</div>
          )}
        </Sheet>
      )}

      {open?.kind === "target" && (
        <TargetSheet
          entry={entry}
          target={targetLine}
          previous={previous?.entry ?? null}
          extraReps={entry.target.tryExtra ? extraReps : null}
          onClose={() => setOpen(null)}
        />
      )}

      {open?.kind === "options" && editing && (
        <Sheet
          title={`Set ${selected + 1} options`}
          onClose={() => setOpen(null)}
        >
          <div className="wk-actions">
            {undo && (
              <button type="button" onClick={applyUndo}>
                Undo<small>{undo.label}</small>
              </button>
            )}
            {current === null && (
              <button
                type="button"
                onClick={() =>
                  commit(
                    replaceAt(entry.sets, selected, "skip"),
                    `Set ${selected + 1} skipped`,
                  )
                }
              >
                Skip this set
              </button>
            )}
            {swapButton}
            {editingLogged && fellShort(entry, current) && (
              <button
                type="button"
                onClick={() =>
                  setOpen({ kind: "stop", entry: at, set: selected })
                }
              >
                Why it ended early
                <small>
                  {current.stop ? STOP_SHORT[current.stop] : "Not answered"}
                </small>
              </button>
            )}
            {current !== null && (
              <button
                type="button"
                onClick={() =>
                  commit(
                    replaceAt(entry.sets, selected, null),
                    `Set ${selected + 1} reopened`,
                  )
                }
              >
                {editingLogged ? "Clear this set" : "Bring this set back"}
              </button>
            )}
            {!editingLogged &&
              selected === entry.sets.length - 1 &&
              selected >= entry.target.sets && (
                <button
                  type="button"
                  onClick={() =>
                    commit(entry.sets.slice(0, -1), "Added set removed")
                  }
                >
                  Remove added set
                </button>
              )}
            {firstOpen >= 0 && (
              <button type="button" onClick={skipRest}>
                {loggedSets(entry).length
                  ? "End this exercise here"
                  : "Skip this exercise"}
                <small>Open sets are marked skipped</small>
              </button>
            )}
          </div>
        </Sheet>
      )}

      {open?.kind === "stop" && isLogged(stopSet) && (
        <Sheet
          title={`What ended set ${open.set + 1}?`}
          onClose={() => setOpen(null)}
          footer={
            stopSet.stop === "discomfort" ? (
              <>
                <p className="wk-note" role="status">
                  Stop if it’s new or getting worse. You can end this exercise
                  and keep the rest of your workout.
                </p>
                {entries[open.entry].sets.includes(null) && (
                  <button
                    type="button"
                    className="wk-primary"
                    onClick={skipRest}
                  >
                    End this exercise
                  </button>
                )}
                <button
                  type="button"
                  className="wk-secondary"
                  onClick={() => setOpen(null)}
                >
                  Continue
                </button>
              </>
            ) : undefined
          }
        >
          {stopSet.stop !== "discomfort" && (
            <p className="wk-note">
              Your set is saved. This helps set the next target.
            </p>
          )}
          <div className="wk-actions">
            {STOP_REASONS.map(([reason, label]) => (
              <button
                key={reason}
                type="button"
                aria-pressed={stopSet.stop === reason}
                onClick={() => setStop(reason)}
              >
                {label}
                <Mark shape="circle" />
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {finishSheet}
    </main>
  );
}

/**
 * Exactly what the button would record, live. Sighted users see it beside the
 * action. The current row already announces the same values.
 */
function Echo({ draft, bodyweight }: { draft: Draft; bodyweight: boolean }) {
  const kg = parseKg(draft.kg);
  const reps =
    draft.side === "unequal"
      ? `L ${parseReps(draft.left) ?? "–"} R ${parseReps(draft.right) ?? "–"}`
      : (draftReps(draft) ?? "–");
  const effort = [
    draft.side === "one" && "One side",
    draft.rir === null
      ? "Not sure"
      : draft.rir !== undefined && `${formatRir(draft.rir)} RIR`,
  ].filter(Boolean);
  return (
    <span className="wk-echo" aria-hidden>
      <span className="wk-figure">
        {bodyweight && kg !== null && (kg === 0 ? "BW" : "BW+")}
        {(kg === null || !bodyweight || kg > 0) && (
          <>
            {kg === null ? "–" : formatNumber(kg)}
            <small>kg</small>
          </>
        )}
        <i>×</i>
        {reps}
      </span>
      {effort.length > 0 && <small>{effort.join(", ")}</small>}
    </span>
  );
}

function Summary({
  entry,
  previous,
}: {
  entry: Entry;
  previous: LoggedSet | null;
}) {
  const best = bestSet(entry);
  return (
    <dl className="wk-card wk-summary wk-num">
      <div>
        <dt>Sets logged</dt>
        <dd>
          {loggedSets(entry).length} of {entry.sets.length}
        </dd>
      </div>
      {best && (
        <div>
          <dt>{isBodyweight(entry) ? "Best set" : "Heaviest set"}</dt>
          <dd>
            {formatSet(entry, best)}
            {best.sides && ` (${formatSides(best)})`}
            {best.rir !== null && `, ${formatRir(best.rir)} RIR`}
          </dd>
        </div>
      )}
      {best && previous && (
        <div>
          <dt>Last time</dt>
          <dd>
            {formatSet(entry, previous)}
            {previous.sides && ` (${formatSides(previous)})`}
          </dd>
        </div>
      )}
    </dl>
  );
}

/** Everything worth knowing about the target, away from the logging controls. */
function TargetSheet({
  entry,
  target,
  previous,
  extraReps,
  onClose,
}: {
  entry: Entry;
  target: string;
  previous: Entry | null;
  extraReps: number | null;
  onClose: () => void;
}) {
  return (
    <Sheet title="Target details" onClose={onClose}>
      <div className="nt-body wk-details">
        <p className="nt-lead">{target}</p>
        <Reason text={entry.target.reason} />
        {extraReps !== null && (
          <Notes items={[`On set 1, rep ${extraReps} is an optional extra.`]} />
        )}
        <h3>Last time</h3>
        {previous ? (
          <Rows
            label="Last time"
            rows={previous.sets.map((set, i) => ({
              key: i,
              name: `Set ${i + 1}`,
              value: isLogged(set)
                ? [
                    formatSet(entry, set),
                    formatSides(set),
                    set.partial && "One side",
                    set.rir !== null && `${formatRir(set.rir)} RIR`,
                    set.stop && STOP_SHORT[set.stop],
                  ]
                    .filter(Boolean)
                    .join(", ")
                : "Skipped",
            }))}
          />
        ) : (
          <Notes items={["You haven’t logged this exercise before."]} />
        )}
        <h3>Reps in reserve (RIR)</h3>
        <Notes
          items={[
            "How many more reps you could have done.",
            "Logging it is optional, and “Not sure” is fine.",
          ]}
        />
      </div>
    </Sheet>
  );
}

function FinishSheet({
  session,
  onClose,
  onFinish,
  onExit,
  onFeedback,
}: {
  session: Session;
  onClose: () => void;
  onFinish: () => void;
  onExit: () => void;
  onFeedback: (muscle: Muscle, patch: object) => void;
}) {
  const { logged, open, total } = countSets(session);
  const unfinished = session.entries.filter((entry) => !isDone(entry));
  // Keep a muscle on screen after its first answer.
  const [muscles] = useState(() => unaskedMuscles(session));
  return (
    <Sheet
      title={open ? "Finish early?" : "Finish workout?"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="wk-primary" onClick={onFinish}>
            {open ? "Finish and skip the rest" : "Finish workout"}
          </button>
          <button type="button" className="wk-secondary" onClick={onClose}>
            Keep training
          </button>
        </>
      }
    >
      <p className="wk-note wk-num">
        {logged} of {total} sets logged.
        {open > 0 &&
          ` ${open} open ${open === 1 ? "set" : "sets"} will be marked skipped. They won’t carry over as extra work.`}
      </p>
      {unfinished.length > 0 && (
        <ul className="wk-unfinished wk-num">
          {unfinished.map((entry) => (
            <li key={entry.slot.id}>
              <span>{exerciseOf(entry).name}</span>
              <span>
                {entry.sets.filter((set) => set === null).length} open
              </span>
            </li>
          ))}
        </ul>
      )}
      {open > 0 && (
        <button type="button" className="wk-quiet" onClick={onExit}>
          Save it for later instead
        </button>
      )}
      {muscles.length > 0 && (
        <More title={`Add feedback for ${muscles.map(muscleName).join(", ")}`}>
          {muscles.map((muscle) => (
            <FeedbackCard
              key={muscle}
              muscle={muscle}
              value={session.feedback[muscle]}
              onChange={(patch) => onFeedback(muscle, patch)}
            />
          ))}
        </More>
      )}
    </Sheet>
  );
}
