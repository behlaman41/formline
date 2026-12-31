import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Info,
  Plus,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import type {
  Entry,
  LoggedSet,
  Muscle,
  Session,
  State,
  WorkoutProps,
} from "./model";
import {
  answerFeedback,
  answerRecovery,
  asksFeedback,
  closeSession,
  countSets,
  draftFor,
  draftReps,
  exerciseOf,
  extraRep,
  fellShort,
  formatGoal,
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
  isOver,
  limitOf,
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
  RIR_OPTIONS,
  step,
  STOP_REASONS,
  STOP_SHORT,
  toLogged,
  unaskedMuscles,
  type Draft,
  type SetValue,
} from "./workout/logic";
import {
  inWords,
  isCaution,
  More,
  Notes,
  Reason,
  Rows,
  sentences,
} from "./notes";
import { Mark } from "./ui/marks";
import { play } from "./ui/motion";
import { dayText, wasLeftOpen } from "./app/data";
import { answerOverlay, backName, leave } from "./app/route";
import { warmSummary } from "./app/warm";
import { StatusAt, useStatusPlace } from "./ui/InlineStatus";
import { useFit } from "./ui/pane";
import { Choice } from "./ui/Segmented";
import {
  clearDrafts,
  filledFor,
  keepUndo,
  keptUndo,
  loadDrafts,
  loadQuestion,
  saveDrafts,
  saveQuestion,
  withinLimit,
  type Drafts,
} from "./workout/drafts";
import {
  ExerciseList,
  FeedbackCard,
  RestBar,
  Sheet,
  Stepper,
} from "./workout/parts";
import SetLog from "./workout/SetLog";
import StartingWeight from "./workout/StartingWeight";
import { offersStartingWeight } from "./workout/starting-weight";
import { plannedSlot } from "./workout/swap";
import "./workout.css";

type Field = "kg" | "reps" | "left" | "right";

/** A second tap this soon and this close to a Log tap is a double tap. */
const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_PX = 24;

type Open =
  | { kind: "exercises" | "finish" | "target" }
  /** Its title repeats the words that led here. */
  | { kind: "options"; title?: string }
  | { kind: "stop"; entry: number; set: number }
  | null;

interface Undo {
  label: string;
  entry: number;
  sets: SetValue[];
  restUntil: number | null;
  /** What was typed for the sets that changed. */
  drafts: Drafts;
}

const RECOVERY = [
  ["sore", "Still sore"],
  ["ready", "Ready"],
  ["early", "Ready early"],
] as const;

/** Swapping is wired by the app. Without it, nothing about it is shown. */
type Props = WorkoutProps & {
  /** Ends it without a trace. Its day stays next. */
  onDiscard: () => void;
  /** `back` returns to the sheet that the swap was chosen in. */
  onSwap?: (index: number, back: () => void) => void;
};

export default function Workout(props: Props) {
  const session = props.state.active;
  return session ? (
    <LiveWorkout key={session.id} {...props} session={session} />
  ) : null;
}

/** While a number is typed Log stays in view under it, above the keyboard.
 * With the largest text there can be room for only one, and that is the number. */
function keepLog(main: HTMLElement | null, field: Element) {
  const editor = field.closest(".wk-editor");
  const number = field.closest(".wk-step-value");
  const log = editor?.querySelector(".wk-cta");
  if (!main || !editor || !number || !log) return;
  const { height } = log.getBoundingClientRect();
  const room = editor.clientHeight - height;
  main.style.setProperty("--log", `${Math.ceil(height)}px`);
  main.toggleAttribute(
    "data-log",
    number.getBoundingClientRect().height <= room,
  );
  main.toggleAttribute("data-over", editor.scrollHeight > editor.clientHeight);
  // Rows leave from the top, whole, until Log no longer cuts the number's keys.
  const { top, bottom } = number.parentElement!.getBoundingClientRect();
  const first = [...editor.querySelectorAll(":scope > *")]
    .map((row) => row.getBoundingClientRect().top)
    .find((row) => row <= top && bottom - row <= room);
  if (first !== undefined)
    editor.scrollTop += first - editor.getBoundingClientRect().top;
  field.scrollIntoView({ block: "nearest" });
}

function LiveWorkout({
  state,
  session,
  onChange,
  onExit,
  onFinish,
  onDiscard,
  onSwap,
}: Props & { session: Session }) {
  const [picked, setPicked] = useState<{ slot: string; set: number } | null>(
    null,
  );
  const [drafts, setDrafts] = useState(() => loadDrafts(session));
  // Leaving, a reload or the phone closing the app must not lose what was typed.
  const savedDrafts = useRef(drafts);
  useEffect(() => {
    saveDrafts(session, drafts, savedDrafts.current);
    savedDrafts.current = drafts;
  }, [session, drafts]);
  const [open, setOpen] = useState<Open>(() => {
    const asked = loadQuestion(session);
    return asked && { kind: "stop", ...asked };
  });
  useEffect(
    () => saveQuestion(session, open?.kind === "stop" ? open : null),
    [session, open],
  );
  const [undo, setUndo] = useState(() => keptUndo<Undo>(session));
  // Someone who looks at another screen and comes back can still undo it.
  useEffect(() => keepUndo(session, undo), [session, undo]);
  const [error, setError] = useState<Field | null>(null);
  const [dismissed, setDismissed] = useState<Muscle[]>([]);
  // Keeps a card in place after its first answer when work was done out of order.
  const [askedAt, setAskedAt] = useState<Partial<Record<Muscle, string>>>({});
  // The answer stays on the exercise it was given at, and is not asked again.
  const [recoveredAt, setRecoveredAt] = useState<
    Partial<Record<Muscle, string>>
  >({});
  const [announcement, setAnnouncement] = useState("");
  const swapSaid = useStatusPlace();

  const kgRef = useRef<HTMLInputElement>(null);
  const repsRef = useRef<HTMLInputElement>(null);
  const leftRef = useRef<HTMLInputElement>(null);
  const rightRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const nameRef = useRef<HTMLSpanElement>(null);
  const liftRef = useRef<HTMLDivElement>(null);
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

  // Where Back leads, which is where the workout was opened from.
  const [origin] = useState(() => {
    const name = backName("today") ?? "Today";
    // This one is a workout as well.
    return name === "Workout" ? "Past workout" : name;
  });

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

  // Moving between exercises, or finishing one, starts at its heading. Only the
  // exercise itself moves. The bar, the timer and Log stay where they are.
  const view = `${slotId}:${mode}`;
  const lastView = useRef({ view, at, slotId });
  useLayoutEffect(() => {
    const was = lastView.current;
    lastView.current = { view, at, slotId };
    if (was.view === view) return;
    scrollRef.current?.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
    if (was.slotId === slotId) return;
    const from = [
      { transform: `translateX(${at < was.at ? -12 : 12}px)` },
      { transform: "none" },
    ];
    const moves = [nameRef.current, liftRef.current].map((node) =>
      play(node, from, 160, "--e-move"),
    );
    return () => moves.forEach((move) => move?.cancel());
  }, [view, at, slotId]);

  // A comfort limit changes what is safe to lift, so it is never tucked away.
  // Every target shaped by a discomfort report says so in its reason.
  const limit = entry ? limitOf(entry) : null;
  const caution = !!limit || (!!entry && isCaution(entry.target.reason));
  const limited = useRef(false);
  useLayoutEffect(() => {
    limited.current = caution && pick === null && firstOpen === 0;
  });

  /** The least scrolling that shows the whole current row. Usually none. */
  const reveal = () => {
    const pane = scrollRef.current;
    const row = rowRef.current;
    if (!pane || !row) return;
    // Opening on a comfort limit, that is what has to be read first. The
    // editor names the set.
    if (limited.current) return;
    // Where the whole page scrolls, the browser knows best.
    if (getComputedStyle(pane).overflowY === "visible")
      return row.scrollIntoView({ block: "nearest" });
    const { top, bottom } = pane.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (bottom - top < box.height) return;
    if (box.bottom + 4 > bottom) pane.scrollTop += box.bottom + 4 - bottom;
    else if (box.top - 4 < top) pane.scrollTop += box.top - 4 - top;
  };

  /** The way to the next exercise is whole or below the edge, never cut by it. */
  const liftsRef = useRef<HTMLDivElement>(null);
  const placeLifts = () => {
    const pane = scrollRef.current;
    const lifts = liftsRef.current;
    if (!pane || !lifts) return;
    // The keyboard is there for a moment. Nothing moves for that.
    if (mainRef.current?.hasAttribute("data-typing")) return;
    const was = parseFloat(lifts.style.getPropertyValue("--push")) || 0;
    const box = lifts.getBoundingClientRect();
    const top =
      box.top - pane.getBoundingClientRect().top + pane.scrollTop - was;
    const edge =
      getComputedStyle(pane).overflowY === "visible" ? 0 : pane.clientHeight;
    const push =
      top < edge && edge < top + box.height ? Math.ceil(edge - top) : 0;
    if (push !== was) lifts.style.setProperty("--push", `${push}px`);
  };

  const selected = pick ?? firstOpen;
  const count = entry?.sets.length;
  useLayoutEffect(() => {
    placeLifts();
    reveal();
  }, [view, selected, caution, count]);

  // Unequal sides and the keyboard leave less room above the editor.
  useEffect(() => {
    if (!scrollRef.current) return;
    const observer = new ResizeObserver(() => {
      placeLifts();
      reveal();
    });
    observer.observe(scrollRef.current);
    // A question that opens above it moves it as well.
    // In the next frame, because placing it changes what is watched.
    let frame = 0;
    const contents = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(placeLifts);
    });
    if (liftRef.current) contents.observe(liftRef.current);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      contents.disconnect();
    };
  }, [view]);

  // Large text can make the editor taller than the screen has room for. Then
  // the page scrolls as one, and nothing is out of reach.
  useEffect(() => {
    const main = mainRef.current;
    const editor = main?.querySelector(".wk-editor");
    if (!main || !editor) return;
    const measure = () => {
      if (main.contains(document.activeElement?.closest("input") ?? null))
        return;
      const fixed = [...main.querySelectorAll(".wk-nav, .wk-name, .wk-editor")];
      const used = fixed.reduce(
        (sum, node) => sum + node.getBoundingClientRect().height,
        0,
      );
      main.toggleAttribute("data-tall", used + 44 > main.clientHeight);
    };
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(main);
    observer.observe(editor);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [mode]);

  // The layout for typing stays until a press is over. A press takes the focus
  // away first, and its button must not move from under it.
  useEffect(() => {
    let down = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(timer);
      // After the click, which belongs to the same press.
      timer = setTimeout(() => {
        if (!down)
          mainRef.current?.toggleAttribute(
            "data-typing",
            !!document.activeElement?.matches(".wk-editor input"),
          );
      });
    };
    const press = () => (down = true);
    const release = () => {
      down = false;
      settle();
    };
    const typing = ({ target }: FocusEvent) => {
      const field = target as Element;
      if (!field.matches(".wk-editor input")) return;
      mainRef.current?.setAttribute("data-typing", "");
      keepLog(mainRef.current, field);
    };
    document.addEventListener("focusin", typing);
    document.addEventListener("focusout", settle);
    addEventListener("pointerdown", press, true);
    addEventListener("pointerup", release, true);
    addEventListener("pointercancel", release, true);
    settle();
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", typing);
      document.removeEventListener("focusout", settle);
      removeEventListener("pointerdown", press, true);
      removeEventListener("pointerup", release, true);
      removeEventListener("pointercancel", release, true);
    };
  }, []);

  // The keyboard covers the screen without making it smaller. The workout then
  // fits in what is left, with the field being typed in inside it.
  useEffect(() => {
    const visible = window.visualViewport;
    if (!visible) return;
    const fitKeyboard = () => {
      const covered =
        visible.scale > 1.01 ? 0 : Math.round(innerHeight - visible.height);
      mainRef.current?.style.setProperty(
        "--keyboard",
        `${Math.max(0, covered)}px`,
      );
      const field = document.activeElement;
      if (!(field instanceof HTMLInputElement) || !field.closest(".wk-editor"))
        return;
      // The system may have pushed the page up already. Once is enough.
      if (covered > 0) window.scrollTo(0, 0);
      keepLog(mainRef.current, field);
    };
    visible.addEventListener("resize", fitKeyboard);
    return () => visible.removeEventListener("resize", fitKeyboard);
  }, []);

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

  // The summary replaces the sheet and the workout in one step. Closing the
  // sheet first would draw this screen again, only to throw it away.
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(leaving.current), []);
  const finish = () => {
    // The second tap of a double tap. The first one is on its way.
    if (leaving.current !== undefined) return;
    clearDrafts();
    onFinish(closeSession(latest.current));
    answerOverlay();
    // Still here, so it failed. What is said about that is below the sheet.
    leaving.current = setTimeout(() => {
      leaving.current = undefined;
      setOpen(null);
    }, 1000);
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
      state={state}
      session={session}
      onClose={() => setOpen(null)}
      onFinish={finish}
      onDiscard={onDiscard}
      onFeedback={setFeedback}
    />
  );
  const title = `${session.name}, ${session.deload ? "deload (lighter week)" : `week ${session.pass}`}`;

  if (!entry)
    return (
      <main className="workout" aria-label="Active workout">
        <header className="wk-nav">
          <button type="button" className="wk-back" onClick={onExit}>
            <ChevronLeft size={22} aria-hidden /> {origin}
          </button>
        </header>
        <div className="wk-empty">
          <h1>No exercises today</h1>
          <p>Finish to move on to the next workout.</p>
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
      {open?.kind === "exercises" ? `Swap ${item.name}` : "Swap exercise"}
      <small>In this workout or every workout</small>
    </button>
  );
  const ways = swapButton ? "Swap or skip" : "Skip or end";
  const current = entry.sets[selected];
  const key = `${slotId}:${selected}`;
  const base = editing ? draftFor(entry, selected) : null;
  const draft = editing ? filledFor(entry, selected, drafts[key]) : null;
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

  const setDraft = (patch: Partial<Draft>) => {
    if (!base) return;
    lastLog.current = null;
    setError(null);
    setDrafts((all) => ({
      ...all,
      [key]: { ...(all[key] && withinLimit(all[key], limit)), ...patch, limit },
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
    // Adding or ending other sets keeps what is typed for an open one.
    const spent = Object.keys(drafts).filter((k) =>
      entry.sets.some((set, i) => k === `${slotId}:${i}` && set !== sets[i]),
    );
    setUndo({
      label,
      entry: at,
      sets: latest.current.entries[at].sets,
      restUntil: latest.current.restUntil,
      drafts: Object.fromEntries(
        spent
          .filter((k) => !editingLogged || k !== key)
          .map((k) => [k, drafts[k]]),
      ),
    });
    setError(null);
    setOpen(null);
    setPicked(null);
    for (const k of editingLogged ? [...spent, key] : spent) dropDraft(k);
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
    if (editingLogged) dropDraft(key);
    setDrafts((all) => ({ ...all, ...undo.drafts }));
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
    (!recovery || recoveredAt[muscle] === slotId || !loggedSets(entry).length);
  const stopSet =
    open?.kind === "stop" ? entries[open.entry]?.sets[open.set] : null;

  const recoveryName = muscleName(muscle);

  // Discomfort turns the target into a limit, here and wherever else it shows.
  const target = formatGoal(
    entry,
    limit ? limit.kg : entry.target.kg,
    limit?.reps ?? entry.target.reps,
  );
  const goal = limit ? "Limit" : "Target";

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
  const progress = countSets(session);
  const effort = formatRir(entry.target.rir);
  const recoveryFold = editing && showRecovery && (
    <details className="wk-fold">
      <summary>
        <span>
          {recoveryName[0].toUpperCase() + recoveryName.slice(1)} recovery
        </span>
        <small>
          {RECOVERY.find(([value]) => value === recovery)?.[1] ?? "Optional"}
        </small>
        <ChevronRight size={18} aria-hidden />
      </summary>
      <div className="wk-fold-body">
        <Choice
          label={`${recoveryName} recovery`}
          options={RECOVERY}
          value={recovery}
          onChange={(answer) => {
            setRecoveredAt({ ...recoveredAt, [muscle]: slotId });
            update((s) => answerRecovery(s, muscle, answer));
          }}
        />
        <p>
          Last trained in {source.name}
          <button
            type="button"
            className="wk-quiet"
            onClick={() => setDismissed([...dismissed, muscle])}
          >
            {recovery ? "Hide" : "Not now"}
          </button>
        </p>
      </div>
    </details>
  );
  const eachSide = item.isUnilateral ? ", each side" : "";
  const over = !!limit && !!draft && !editingLogged && isOver(limit, draft);

  /** What the next set is measured against, until the rest timer needs it. */
  const context = () => {
    if (!previous)
      return entry.target.kg === null && !bodyweight
        ? "Choose a weight you can control."
        : "First time logging this exercise.";
    if (!isLogged(previousSet)) return `No set ${selected + 1} last time.`;
    const diff = kg === null ? 0 : kg - previousSet.kg;
    // The target, the row and the fields say these numbers already.
    const same =
      kg === previousSet.kg &&
      reps === previousSet.reps &&
      draft?.side === "both" &&
      !previousSet.sides &&
      !previousSet.partial;
    if (same)
      return (
        <span className="wk-last">
          Same as last time
          {previousSet.rir !== null && `, at ${formatRir(previousSet.rir)} RIR`}
        </span>
      );
    const detail = [
      formatSides(previousSet),
      previousSet.partial && "One side",
      previousSet.rir !== null && `${formatRir(previousSet.rir)} RIR`,
    ].filter(Boolean);
    return (
      <>
        <span className="wk-last">
          Last time{" "}
          <b className="wk-figure">
            {formatLoad(entry, previousSet.kg)}
            <i>×</i>
            {previousSet.reps}
          </b>{" "}
          {detail.join(", ")}
        </span>
        {Math.abs(diff) >= 0.005 && (
          <span className="wk-diff">
            {diff > 0 ? "+" : "−"}
            {formatNumber(Math.abs(diff))} kg
          </span>
        )}
      </>
    );
  };
  const rest = (idle: ReactNode) => (
    <RestBar
      until={session.restUntil}
      onChange={(restUntil) => update((s) => ({ ...s, restUntil }))}
      idle={idle}
    />
  );

  return (
    <main
      ref={mainRef}
      className="workout"
      aria-label="Active workout"
      onClickCapture={ignoreDoubleTap}
    >
      <header
        className="wk-nav"
        data-long-back={origin === "Past workout" || undefined}
      >
        <button
          type="button"
          className="wk-back"
          aria-label={`${origin}, workout stays open`}
          onClick={onExit}
        >
          <ChevronLeft size={22} aria-hidden />
          <span>{origin}</span>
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
            <span className="wk-title-word">Exercise </span>
            {at + 1}
            <span className="wk-title-word"> of </span>
            <span className="wk-title-slash">/</span>
            {entries.length}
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
            <i key={item.slot.id} data-current={i === at || undefined}>
              <b
                style={{
                  transform: `scaleX(${item.sets.filter((set) => set !== null).length / item.sets.length})`,
                }}
              />
            </i>
          ))}
        </span>
      </header>

      <h1 className="wk-name" ref={headingRef} tabIndex={-1} data-heading>
        <span ref={nameRef}>
          {item.name}
          {/* The rows show it. A longer title would push them down. */}
          {!editing && (
            <span className="wk-sr">
              {loggedSets(entry).length === entry.sets.length
                ? " complete"
                : loggedSets(entry).length
                  ? " ended early"
                  : " skipped"}
            </span>
          )}
        </span>
      </h1>

      <div className="wk-layout" data-mode={mode}>
        <nav className="wk-rail" aria-label="Exercises">
          <ExerciseList session={session} onPick={goTo} />
        </nav>

        <div
          className="wk-top"
          data-pane
          ref={scrollRef}
          onScroll={({ currentTarget }) =>
            // What passes under the name gets an edge to pass under.
            mainRef.current?.toggleAttribute(
              "data-under",
              currentTarget.scrollTop > 0,
            )
          }
        >
          <div ref={liftRef}>
            <button
              type="button"
              className="wk-target wk-num"
              aria-haspopup="dialog"
              aria-label={`${goal} ${target}, ${effort} in reserve${eachSide}. ${swapped ? "Swapped for this workout. " : ""}Show details`}
              onClick={(event) => {
                // WebKit does not focus the tapped button before showModal.
                event.currentTarget.focus({ preventScroll: true });
                setOpen({ kind: "target" });
              }}
            >
              <span>
                <span>
                  {goal} <b>{target}</b> · {`${effort}\u00A0RIR`}
                  {eachSide} <Info size={16} aria-hidden />
                </span>
                {swapped && <small>Swapped for this workout</small>}
              </span>
            </button>
            {/* A swap for good can still be undone from the next exercise. */}
            <StatusAt
              at={swapSaid?.startsWith("slot:") ? swapSaid : `slot:${slotId}`}
              className="wk-said"
            />
            {caution && (
              <div className="wk-caution" role="note">
                <p>
                  {limit ? (
                    <>
                      You reported discomfort{" "}
                      {limit.set ? `on set ${limit.set}` : "last time"}.{" "}
                      <span className="wk-caution-stay">
                        Stay at or under {target}
                        {eachSide}.{" "}
                      </span>
                      Stop if it returns.
                    </>
                  ) : (
                    inShort(entry.target.reason)
                  )}
                </p>
                {editing && firstOpen >= 0 && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      setOpen({ kind: "options", title: ways });
                    }}
                  >
                    {ways}
                  </button>
                )}
              </div>
            )}

            {!caution && recoveryFold}

            <SetLog
              // Another exercise is another list. Nothing travels between them.
              key={slotId}
              entry={entry}
              previousEntry={previous?.entry}
              selected={editing ? selected : -1}
              draftAt={(i) => filledFor(entry, i, drafts[`${slotId}:${i}`])}
              select={select}
              rowRef={rowRef}
              extra={extraRep(entry)}
            />
            <div className="wk-row-actions">
              <button type="button" className="wk-quiet" onClick={addSet}>
                <Plus size={18} aria-hidden /> Add set
              </button>
              {editing && firstOpen < 0 && (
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
            {/* An optional question comes after a limit and what it is for. */}
            {caution && recoveryFold}
            {!editing &&
              (asksFeedback(session, at) || askedAt[muscle] === slotId) && (
                <FeedbackCard
                  muscle={muscle}
                  value={session.feedback[muscle]}
                  onChange={(patch) => {
                    setAskedAt({ ...askedAt, [muscle]: slotId });
                    setFeedback(muscle, patch);
                  }}
                />
              )}

            {editing && (
              <div className="wk-lifts" ref={liftsRef}>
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
                    {exerciseOf(following).name}, {following.sets.length} sets
                    of {following.target.reps}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {editing && draft ? (
          <form className="wk-editor" aria-label="Set editor" onSubmit={log}>
            {rest(context())}
            <div className="wk-editor-head">
              <div className="wk-editor-title">
                <h2>
                  {editingLogged ? "Edit set" : "Set"} {selected + 1} of{" "}
                  {entry.sets.length}
                </h2>
                {(dirty || over) && (
                  <span className="wk-delta">
                    {over ? "Over your limit" : "Unsaved edit"}
                  </span>
                )}
              </div>
              {undoButton}
            </div>
            {item.isUnilateral && (
              <Choice
                label="Sides completed"
                options={[
                  ["both", "Both sides"],
                  ["unequal", "Unequal"],
                  ["one", "One side"],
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
            <div className="wk-fields" data-sides={draft.side}>
              <Stepper
                name="kg"
                label={bodyweight ? "Added weight" : "Weight"}
                unit="kg"
                caption={
                  bodyweight ? "added kg" : usesPair(item) ? "kg each" : "kg"
                }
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
            </div>
            <div className="wk-rir">
              {/* One line for both, so a mistake never moves the fields. */}
              {error ? (
                <p className="wk-error" id="wk-error" role="alert">
                  {error === "kg"
                    ? Number(draft.kg.replace(",", ".")) > MAX_KG
                      ? `Enter ${MAX_KG} kg or less.`
                      : "Enter the weight you used."
                    : Number(draft[error]) > MAX_REPS
                      ? `Enter ${MAX_REPS} reps or fewer.`
                      : "Enter at least 1 rep, or skip the set."}
                </p>
              ) : (
                <p className="wk-field-label" aria-hidden>
                  <span>Reps left in reserve</span>
                  <span>Optional</span>
                </p>
              )}
              <Choice
                label="Reps in reserve"
                apart
                options={RIR_OPTIONS}
                value={draft.rir}
                onChange={(rir) => setDraft({ rir })}
              />
            </div>
            <div className="wk-cta">
              <button type="submit" className="wk-primary wk-log-btn">
                <span>
                  {editingLogged ? "Save" : "Log"} set {selected + 1}
                </span>
                <Echo
                  draft={draft}
                  bodyweight={bodyweight}
                  each={usesPair(item)}
                />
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
            {rest(null)}
            <div className="wk-editor-head">
              <div className="wk-editor-title">
                <h2>
                  {loggedSets(entry).length} of {entry.sets.length} sets logged
                </h2>
              </div>
              {undoButton}
            </div>
            <button
              type="button"
              className="wk-primary"
              onClick={() =>
                next === null ? setOpen({ kind: "finish" }) : goTo(next)
              }
            >
              {next === null
                ? "Finish workout"
                : `Next · ${exerciseOf(entries[next]).name}`}
            </button>
          </div>
        )}
      </div>

      <p className="wk-sr" role="status">
        {announcement}
      </p>

      {open?.kind === "exercises" && (
        <Sheet title="Exercises" onClose={() => setOpen(null)}>
          <p className="wk-note">
            {title}
            {wasLeftOpen(session, Date.now()) &&
              `. Started ${dayText(session.startedAt)}.`}
          </p>
          <ExerciseList session={session} onPick={goTo} />
          {editing && swapButton && (
            <div className="wk-actions">{swapButton}</div>
          )}
        </Sheet>
      )}

      {open?.kind === "target" && (
        <TargetSheet
          entry={entry}
          target={`${goal} ${target}, ${effort} in reserve${eachSide}`}
          previous={previous?.entry ?? null}
          starting={offersStartingWeight({
            entry,
            hasHistory: !!previous,
            deload: session.deload,
            swapped: !!swapped,
            caution,
          })}
          onClose={() => setOpen(null)}
        />
      )}

      {open?.kind === "options" && editing && (
        <Sheet
          title={open.title ?? `Set ${selected + 1} options`}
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
                  ? "End this exercise"
                  : "Skip this exercise"}
                <small>Skips open sets</small>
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
function Echo({
  draft,
  bodyweight,
  each,
}: {
  draft: Draft;
  bodyweight: boolean;
  each: boolean;
}) {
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
  if (kg === null)
    return (
      <span className="wk-echo" aria-hidden>
        <small>Add weight</small>
      </span>
    );
  return (
    <span className="wk-echo" aria-hidden>
      <span className="wk-figure">
        {bodyweight && (kg === 0 ? "BW" : "BW+")}
        {(!bodyweight || kg > 0) && (
          <>
            {formatNumber(kg)}
            <small>{each ? "kg each" : "kg"}</small>
          </>
        )}
        <i>×</i>
        {reps}
      </span>
      {effort.length > 0 && <small>{effort.join(", ")}</small>}
    </span>
  );
}

/** The first two sentences of a caution, in the units of the screen. */
const inShort = (reason: string) =>
  sentences(inWords(reason))
    .slice(0, 2)
    .join(" ")
    .replaceAll("bodyweight + ", "BW+")
    .replace(/\bbodyweight\b/g, "BW");

const describe = (entry: Entry, set: SetValue) =>
  isLogged(set)
    ? [
        formatSet(entry, set),
        formatSides(set),
        set.partial && "One side",
        set.rir !== null && `${formatRir(set.rir)} RIR`,
        set.stop && STOP_SHORT[set.stop],
      ]
        .filter(Boolean)
        .join(", ")
    : "Skipped";

/** Sets in a row that were the same are said once. Counted from one. */
function runs(values: string[]) {
  const found: { from: number; to: number; value: string }[] = [];
  values.forEach((value, i) => {
    const last = found.at(-1);
    if (last?.value === value) last.to = i + 1;
    else found.push({ from: i + 1, to: i + 1, value });
  });
  return found;
}

/** Everything worth knowing about the target, away from the logging controls. */
function TargetSheet({
  entry,
  target,
  previous,
  starting,
  onClose,
}: {
  entry: Entry;
  target: string;
  previous: Entry | null;
  /** Offer an optional reference for a first weight. */
  starting: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet title="Target details" onClose={onClose}>
      <div className="nt-body wk-details">
        <p className="nt-lead">{target}</p>
        <Reason text={entry.target.reason} />
        <h3>Last time</h3>
        {previous ? (
          <Rows
            label="Last time"
            rows={runs(previous.sets.map((set) => describe(entry, set))).map(
              ({ from, to, value }) => ({
                key: from,
                name: from === to ? `Set ${from}` : `Sets ${from}–${to}`,
                value,
              }),
            )}
          />
        ) : (
          <Notes items={["You haven’t logged this exercise before."]} />
        )}
        <h3>Reps in reserve (RIR)</h3>
        <Notes items={["Reps you could still do. Logging it is optional."]} />
        {starting && <StartingWeight entry={entry} />}
      </div>
    </Sheet>
  );
}

function FinishSheet({
  state,
  session,
  onClose,
  onFinish,
  onDiscard,
  onFeedback,
}: {
  state: State;
  session: Session;
  onClose: () => void;
  onFinish: () => void;
  onDiscard: () => void;
  onFeedback: (muscle: Muscle, patch: object) => void;
}) {
  const [rehearsal, setRehearsal] = useState<ReactNode>(null);
  const [now] = useState({ state, session });
  useEffect(
    () =>
      warmSummary(now.state, now.session, (Rehearsal, finished) =>
        startTransition(() =>
          setRehearsal(
            <Rehearsal state={finished} onDone={() => setRehearsal(null)} />,
          ),
        ),
      ),
    [now],
  );
  const { logged, open, total } = countSets(session);
  const unfinished = session.entries.filter((entry) => !isDone(entry));
  // Keep a muscle on screen after its first answer.
  const [muscles] = useState(() => unaskedMuscles(session));
  const sets = (count: number) => `${count} ${count === 1 ? "set" : "sets"}`;
  if (!logged)
    return (
      <Sheet
        title="Nothing logged yet"
        onClose={onClose}
        footer={
          <>
            <button type="button" className="wk-primary" onClick={onClose}>
              Keep training
            </button>
            <button type="button" className="wk-secondary" onClick={onDiscard}>
              Discard workout
            </button>
            <button type="button" className="wk-warn" onClick={onFinish}>
              Skip this workout
            </button>
          </>
        }
      >
        <p className="wk-note">
          Discard it and {session.name} stays next. Skip it to move on without
          it. History then shows it as skipped.
        </p>
        {rehearsal}
      </Sheet>
    );
  return (
    <Sheet
      title={open ? "Finish early?" : "Finish workout?"}
      onClose={onClose}
      footer={
        open ? (
          <>
            <button type="button" className="wk-primary" onClick={onClose}>
              Keep training
            </button>
            <button type="button" className="wk-warn" onClick={onFinish}>
              <TriangleAlert size={18} aria-hidden />
              Finish and skip {sets(open)}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="wk-primary" onClick={onFinish}>
              Finish workout
            </button>
            <button type="button" className="wk-secondary" onClick={onClose}>
              Keep training
            </button>
          </>
        )
      }
    >
      <p className="wk-note wk-num">
        {logged} of {total}{" "}
        {open > 0 ? `logged · ${open} will be skipped` : "sets logged"}
      </p>
      {open > 0 && (
        <>
          <button
            type="button"
            className="wk-secondary wk-later"
            onClick={() => leave("today")}
          >
            Save for later
          </button>
          <p className="wk-note">It stays open on Today, as it is now.</p>
          <More title={`${open} remaining ${open === 1 ? "set" : "sets"}`}>
            <Rows
              label="Remaining sets"
              rows={unfinished.map((entry) => ({
                key: entry.slot.id,
                name: exerciseOf(entry).name,
                value: sets(entry.sets.filter((set) => set === null).length),
              }))}
            />
            <p className="wk-note">Skipped sets don’t carry over.</p>
          </More>
        </>
      )}
      {rehearsal}
      {muscles.length > 0 && (
        <More title="Add feedback">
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
