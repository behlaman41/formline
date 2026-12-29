import { Check, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import {
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { onLeave } from "../app/route";
import { Page, Section } from "../app/ui";
import { unfold } from "../app/unfold";
import {
  exercise,
  type Day,
  type Muscle,
  type Profile,
  type Slot,
} from "../model";
import { directMuscles } from "../movements";
import { priorityOf } from "../planning/dose";
import { MAX_DAYS, muscleNames } from "../setup/edit";
import { MIN_DAYS, weekdays } from "../setup/schedule";
import { Dialog } from "../ui/Dialog";
import { focusQuietly } from "../ui/focus";
import { InlineStatus, type Message } from "../ui/InlineStatus";
import { Modal } from "../ui/Modal";
import { play, presentY } from "../ui/motion";
import { coverTap } from "../ui/tap";
import { PaneContext } from "../ui/pane";
import { Segments } from "../ui/Segmented";
import { Sheet } from "../ui/Sheet";
import { dayState, startDay, type DayState } from "./days-done";
import FindRoom from "./FindRoom";
import { useReorderInFront } from "./in-front";
import LiftEditor from "./LiftEditor";
import {
  dropOldChange,
  LiftStatus,
  tellChange,
  useLastChange,
} from "./LiftStatus";
import { LongTitle } from "./LongTitle";
import {
  acceptFocus,
  addDraftDay,
  counted,
  currentDay,
  missingFocus,
  moveDraftDay,
  removeDraftDay,
  renamePlan,
  saveProblem,
  type BuilderProps,
  type Draft,
} from "./model";
import { directOptions, equipmentForDirect, type Fix } from "./observations";
import Repeats from "./Repeats";
import ReviewSheet from "./ReviewSheet";
import { shareAnswers } from "./same-fact";
import Settings from "./Settings";
import {
  changeOf,
  nameOf,
  suggestedSlots,
  withSlots,
  type Change,
} from "./slot-edits";
import {
  dayFacts,
  dayFor,
  guideFor,
  guideText,
  isComplete,
  listed,
  lower,
  muscleFacts,
  plural,
  rangeText,
  settingsSummary,
  stillAway,
  type DayFact,
  type MuscleFact,
  type Work,
} from "./week-facts";
import { reviewWeek, type WeekObservation } from "./week-observations";
import "./week-view.css";

type View =
  | { kind: "name" }
  | { kind: "settings"; nested?: boolean }
  /** Suggestions for the whole week, for when someone asks. */
  | { kind: "review" }
  | { kind: "all" }
  | { kind: "gap" }
  /** What stops a save, while the place for it says that the draft is unsaved. */
  | { kind: "stop" }
  | { kind: "lift"; slotId: string; move?: boolean; nested?: boolean }
  /** `nested` when it was opened from the list of all observations. */
  | { kind: "muscle"; muscle: Muscle; nested?: boolean }
  | { kind: "room"; muscle: Muscle; nested?: boolean }
  | { kind: "order"; dayId: string; nested?: boolean }
  | { kind: "repeat"; id: string; nested?: boolean };

/** What changed, at the row of a day or in the place it left. */
interface Said extends Message {
  dayId: string;
  /** Where the row was, once it is gone. */
  index?: number;
  /** The day changed places, so it is what passes the others on its way back. */
  moved?: boolean;
  /** The week that this led to. Undo is only for that one. */
  plan: Draft["plan"];
}

const Chevron = () => (
  <ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" />
);

/** Facts in a row, with a dot between two that share a line. */
const Parts = ({ items }: { items: ReactNode[] }) =>
  items.map((item, i) => (
    <span key={i}>
      {i > 0 && <i> · </i>}
      {item}
    </span>
  ));

/** How long the place has to be still before it is stored. */
const REST = 200;
/** Text can take a moment to get its size, and the place waits for it. */
const SETTLE = 600;

/**
 * Keeps with the draft how the week was left: what was put away, whether "Also
 * trained" is open, and the place. `put` changes the draft with all of that in
 * it, whichever draft it is given, so an Undo takes none of it back. `keep`
 * stores it by itself.
 */
function useLeft(
  content: RefObject<HTMLElement | null>,
  fold: RefObject<HTMLDetailsElement | null>,
  { draft, update, error, saving }: BuilderProps,
) {
  const pane = useRef<HTMLElement>(null);
  /** Stored already, or being restored right now. */
  const known = useRef(draft.weekScroll ?? 0);
  const restoring = useRef(false);
  const latest = useRef({ draft, update, saving, error });
  latest.current = { draft, update, saving, error };

  /** Also what no longer applies, for when an Undo brings it back. */
  const away = useRef(new Set<string>());
  for (const id of draft.dismissed ?? []) away.current.add(id);
  /** Opened or closed since the draft was last written. */
  const open = useRef<boolean>(undefined);
  /** The draft does not have all of this yet. */
  const owed = useRef(false);
  const [, show] = useState(0);

  const put = (next: Draft) => {
    const { draft, update, saving } = latest.current;
    // Nothing changes a split that is being saved. What is owed waits.
    if (saving) return;
    if (!restoring.current && pane.current)
      known.current = Math.max(0, Math.round(pane.current.scrollTop));
    const looks = reviewWeek(next);
    // First, because this can change what is away.
    const kept = shareAnswers(draft, next, looks, away.current);
    const left: Draft = {
      ...next,
      weekScroll: known.current,
      dismissed: away.current.size
        ? stillAway(next.plan, looks, away.current)
        : undefined,
      kept,
      alsoOpen: open.current ?? draft.alsoOpen,
    };
    open.current = undefined;
    owed.current = false;
    // A second change can come before the next render.
    latest.current.draft = left;
    update(left);
  };
  /** Writes only what someone changed, and into the newest draft. */
  const keep = (leaving = false) => {
    const { draft, saving, error } = latest.current;
    // Any change to the draft takes back what a failed save has to say.
    if (saving || (error && !leaving)) return;
    const top = restoring.current
      ? known.current
      : Math.max(0, Math.round(pane.current!.scrollTop));
    if (owed.current || top !== known.current) put(draft);
  };
  const latestKeep = useRef(keep);
  latestKeep.current = keep;

  const putAway = (id: string) => {
    away.current.add(id);
    owed.current = true;
    show((n) => n + 1);
    keep();
  };
  const toggleAlso = (event: MouseEvent<HTMLElement>) => {
    open.current = unfold(event);
    owed.current = true;
    keep();
  };

  useLayoutEffect(() => {
    const node = content.current!.closest<HTMLElement>("[data-pane]")!;
    pane.current = node;
    let resting: ReturnType<typeof setTimeout> | undefined;
    const scrolled = () => {
      clearTimeout(resting);
      resting = setTimeout(() => latestKeep.current(), REST);
    };

    // Page brings back folds from an earlier visit. The draft knows better, and
    // the place depends on it.
    if (fold.current)
      fold.current.open = latest.current.draft.alsoOpen ?? false;
    const place = () => (node.scrollTop = known.current);
    const sizes = new ResizeObserver(place);
    const touches = ["pointerdown", "wheel", "keydown"];
    const settled = () => {
      restoring.current = false;
      sizes.disconnect();
      clearTimeout(settling);
      for (const type of touches) removeEventListener(type, settled, true);
    };
    const settling = setTimeout(settled, SETTLE);
    // Also the top, which Page would leave for the place of an earlier visit.
    // Nothing is on its way there, so a scroll from it counts at once.
    restoring.current = known.current > 0;
    place();
    sizes.observe(node.firstElementChild!);
    for (const type of touches) addEventListener(type, settled, true);

    const leave = () => latestKeep.current(true);
    const hide = () =>
      document.visibilityState === "hidden" && latestKeep.current();
    node.addEventListener("scroll", scrolled, { passive: true });
    addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hide);
    const stay = onLeave(leave);
    return () => {
      settled();
      // A view that takes over has the place already. See `put`.
      clearTimeout(resting);
      node.removeEventListener("scroll", scrolled);
      removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hide);
      stay();
    };
  }, [content, fold]);

  // What had to wait for a save, or for its error to be read.
  const waits = !!saving || !!error;
  useEffect(() => {
    if (!waits) latestKeep.current();
  }, [waits]);

  return {
    put,
    keep,
    putAway,
    /** What the review leaves out by now, for an Undo that puts an older draft
        back. */
    kept: () => latest.current.draft.kept,
    /** Nothing can change until the split is saved. */
    busy: () => !!latest.current.saving,
    toggleAlso,
    isAway: (id: string) => away.current.has(id),
    alsoOpen: open.current ?? draft.alsoOpen ?? false,
  };
}

const STATES: Record<Exclude<DayState, "empty">, string> = {
  open: "Started",
  changed: "Changed",
  done: "Done",
};

/**
 * Sums up one day in a place that does not move as the numbers change. How far
 * it is comes after them, and says nothing about its time.
 */
function DayFigures({
  fact,
  state,
  next,
}: {
  fact: DayFact;
  state: DayState;
  /** The first day that still needs lifts. */
  next: boolean;
}) {
  if (state === "empty")
    return <em className={`bw-empty ${next ? "is-next" : ""}`}>Add lifts</em>;
  return (
    <>
      <span className={`bw-figures ${fact.over ? "is-over" : ""}`}>
        <span>
          <b>{fact.sets}</b> {fact.sets === 1 ? "set" : "sets"}
        </span>{" "}
        <span>
          ~<b>{fact.minutes}</b> min
          {fact.over > 0 && (
            <strong>
              <i> · </i>
              {fact.over} over
            </strong>
          )}
        </span>
      </span>{" "}
      <span className={`bw-state is-${state}`}>
        {state === "done" && (
          <Check size={14} strokeWidth={2.5} aria-hidden="true" />
        )}
        {STATES[state]}
      </span>
    </>
  );
}

function ObservationText({ item }: { item: WeekObservation }) {
  return (
    <>
      <p className="bw-look-text">{item.text}</p>
      {item.detail && <p className="bw-look-detail">{item.detail}</p>}
    </>
  );
}

/** Lifts with their day. Each opens where it can be changed. */
function WorkRows({
  work,
  onOpen,
}: {
  work: Work[];
  onOpen: (work: Work) => void;
}) {
  return (
    <div className="bw-rows">
      {work.map((x) => (
        <button
          type="button"
          className="bw-row"
          key={x.slotId}
          onClick={() => onOpen(x)}
        >
          <span className="ui-row-text">
            <b>{exercise(x.exerciseId).name}</b>
            <small>{x.day}</small>
          </span>
          <span className="bw-count">
            <b>{x.sets}</b> {x.sets === 1 ? "set" : "sets"}
          </span>
          <Chevron />
        </button>
      ))}
    </div>
  );
}

function NameSheet({
  name,
  onSave,
  onClose,
}: {
  name: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(name);
  const done = () => {
    if (text.trim()) onSave(text);
    onClose();
  };
  return (
    <Sheet
      title="Name your split"
      view="name"
      onClose={onClose}
      footer={
        <button
          type="button"
          className="ui-primary"
          disabled={!text.trim()}
          onClick={done}
        >
          Done
        </button>
      }
    >
      <label className="bw-field">
        <span>Split name</span>
        <input
          className="ui-input"
          value={text}
          maxLength={40}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && done()}
        />
      </label>
    </Sheet>
  );
}

/** The whole split: its days, what they add up to, and the one Save. */
export default function Week({
  onBack,
  ...builder
}: BuilderProps & { onBack: () => void }) {
  const { draft, state, onSave, saved, error, retry, saving } = builder;
  const [view, setView] = useState<View | null>(null);
  /** Order and removal are a mode, so a tap never both opens and moves. */
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  /** The days travel already, so a line that goes now goes at once. If it closed
      up by itself after that, they would make room twice. */
  const [overtaken, setOvertaken] = useState(false);
  const [gone, setGone] = useState<{ id: string; index: number } | null>(null);
  const [tried, setTried] = useState(false);
  const { list, mark, markFront } = useReorderInFront<HTMLDivElement>();
  const fold = useRef<HTMLDetailsElement>(null);
  const left = useLeft(list, fold, builder);
  const { put: update } = left;
  const last = useLastChange();
  /** What was said on another screen stays there. */
  const [earlier] = useState(last);
  const lift = last === earlier ? null : last;
  /** What Find room did, which can be on several days. Its muscle tells of it. */
  const [room, setRoom] = useState<{ change: Change; muscle: Muscle }>();
  const roomed = !!lift && lift === room?.change;
  useLayoutEffect(dropOldChange, []);
  /** Advice is below the days, so what came of it can be out of sight above. */
  const advised = useRef(false);
  useLayoutEffect(() => {
    if (lift && !roomed && advised.current)
      list.current
        ?.querySelector(`[data-item="${lift.dayId}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [lift, roomed, list]);

  const { plan } = draft;
  const known = useMemo(() => counted(plan), [plan]);
  const days = useMemo(() => dayFacts(known), [known]);
  const facts = useMemo(() => muscleFacts(known), [known]);
  const looks = useMemo(
    () => reviewWeek({ plan, unknown: draft.unknown }),
    [plan, draft.unknown],
  );
  const complete = isComplete(plan);
  const waiting = looks.filter(({ id, blocks }) => blocks || !left.isAway(id));
  const states = plan.days.map((day) => dayState(draft, day));
  const done = states.filter((is) => is === "done").length;
  const next = states.indexOf("empty");
  const lead = waiting[0] as WeekObservation | undefined;
  const problem = saveProblem(draft);
  if (!problem && tried) setTried(false);
  // Another window changed the week, and Undo would take that back too.
  if (said?.undo && said.plan !== plan) {
    setSaid(null);
    setOvertaken(false);
  }
  // Put right elsewhere, so the next problem does not open it by itself.
  if (!problem && view?.kind === "stop") setView(null);
  /** Another window can remove the day whose order is open here. */
  const ordered =
    view?.kind === "order"
      ? plan.days.find((day) => day.id === view.dayId)
      : undefined;
  if (view?.kind === "order" && !ordered) setView(null);
  // Or empty one, and a week with a gap in it is not ready for a review.
  if (view?.kind === "review" && !complete) setView(null);
  // Or end a repeat, which would open here by itself once it is there again.
  if (
    view?.kind === "repeat" &&
    !looks.some(({ fix }) => fix.kind === "repeat" && fix.id === view.id)
  )
    setView(null);

  const uncounted = plan.days.reduce(
    (n, day, i) => n + day.slots.length - known.days[i].slots.length,
    0,
  );
  const total = days.reduce((sum, day) => sum + day.sets, 0);
  /** Lifts whose sets are not simply one muscle's, so the sums can differ. */
  const special = [
    ...new Set(known.days.flatMap((day) => day.slots.map((s) => s.exerciseId))),
  ].filter((id) => directMuscles(id).length !== 1);
  const minutes = days.reduce((sum, day) => sum + day.minutes, 0);
  const lifts = days.reduce((sum, day) => sum + day.lifts, 0);
  const also = facts
    .filter((fact) => fact.alsoSets)
    .sort((a, b) => b.alsoSets - a.alsoSets);

  const focusDay = (dayId: string) => {
    const row = list.current?.querySelector<HTMLElement>(
      `[data-item="${dayId}"] button`,
    );
    if (row) focusQuietly(row);
    return row;
  };
  /**
   * Also brings the day into view with what is said of it. If both are too
   * high, the Undo goes first. The screen travels there together with the days,
   * so that no row turns back on its way.
   */
  const showDay = (dayId: string) => {
    const row = focusDay(dayId)?.closest(".bw-day");
    const pane = row?.closest<HTMLElement>("[data-pane]");
    const screen = pane?.firstElementChild;
    if (!row || !pane || !screen) return;
    // The message can have scrolled already. This is where that comes to rest.
    const moving = presentY(screen);
    const edge = pane.getBoundingClientRect();
    const said = row.nextElementSibling!.getBoundingClientRect();
    const above = row.getBoundingClientRect().top - moving - edge.top;
    // As far from the edge as the message keeps by itself.
    const below = said.bottom - moving + 2 - edge.bottom;
    const was = pane.scrollTop;
    if (below > 0) pane.scrollTop += Math.ceil(below);
    else if (above < 0) pane.scrollTop += Math.floor(Math.max(above, below));
    const by = moving + pane.scrollTop - was;
    if (!by) return;
    for (const motion of screen.getAnimations()) motion.cancel();
    play(
      screen,
      [{ transform: `translateY(${by}px)` }, { transform: "none" }],
      "--t-move",
      "--e-move",
    );
  };
  /** Its Undo puts back this very draft, so the next change ends it. */
  const change = (next: Draft, done?: Omit<Said, "undo" | "plan">) => {
    if (next === draft || saving) return;
    if (done) {
      setSaid({
        ...done,
        plan: next.plan,
        undo: () => {
          if (left.busy()) return;
          if (done.moved) markFront(done.dayId, () => showDay(done.dayId));
          else
            mark(
              // The line where a day was goes at once, and the day takes its place.
              done.index === undefined ? undefined : () => focusDay(done.dayId),
            );
          setSaid(null);
          setOvertaken(true);
          setMoving(null);
          update({ ...draft, kept: left.kept() });
          // The day comes up where Undo was, with Remove at the same edge.
          coverTap();
        },
      });
      setGone(
        done.index === undefined ? null : { id: done.dayId, index: done.index },
      );
    } else
      // Where a day is now can be another place after the next change.
      setSaid((was) =>
        was?.moved ? null : was && { ...was, undo: undefined },
      );
    setOvertaken(!!done);
    update(next);
  };
  /** A sheet changes the same draft, which ends the Undo of a day. */
  const shared: BuilderProps = { ...builder, update: (next) => change(next) };

  const close = () => setView(null);
  /** One without lifts opens on the list, from its top. */
  const openDay = (dayId: string) => {
    const started = startDay(draft, dayId);
    update(started === draft ? { ...draft, dayId, view: "day" } : started);
  };
  const openLift = (
    dayId: string,
    slotId: string,
    how?: { move?: boolean; nested: boolean },
  ) => {
    if (dayId !== draft.dayId) update({ ...draft, dayId });
    setView({ kind: "lift", slotId, ...how });
  };
  const follow = (fix: Fix, nested = false) => {
    advised.current = true;
    switch (fix.kind) {
      case "lift":
        return openLift(fix.dayId, fix.slotId, { move: fix.move, nested });
      case "day":
        return openDay(fix.dayId);
      case "add":
        return update({
          ...draft,
          dayId: fix.dayId,
          view: "lifts",
          filter: "muscle",
          muscle: fix.muscle,
          query: "",
        });
      case "order":
        return setView({ kind: "order", dayId: fix.dayId, nested });
      case "muscle":
        return setView({ kind: "muscle", muscle: fix.muscle, nested });
      case "repeat":
        return setView({ kind: "repeat", id: fix.id, nested });
      case "settings":
        return setView({ kind: "settings", nested });
    }
  };

  const stopEditing = () => {
    setEditing(false);
    setMoving(null);
  };
  const placeOf = (i: number, long = false) => {
    const at = plan.profile.schedule?.[i];
    return at
      ? weekdays[at.weekday][long ? 2 : 1]
      : long
        ? `Day ${i + 1}`
        : `${i + 1}`;
  };
  const source = plan.days.find((day) => day.id === moving);
  /** Focus stays with the day that moved. */
  const pickDay = (day: Day, i: number) => {
    if (!source || source.id === day.id)
      return setMoving(source ? null : day.id);
    if (saving) return;
    const next = moveDraftDay(draft, source.id, i);
    const [at, { name }] = [placeOf(i, true), next.plan.days[i]];
    // A day without a name of its own is called after its place.
    const named = name === source.name || name === at ? "" : `, named ${name}`;
    // One Undo at a time, also after a change to a lift.
    tellChange(null);
    markFront(source.id, () => showDay(source.id));
    change(next, {
      text: `${source.name} is now ${at}${named}`,
      dayId: source.id,
      moved: true,
    });
    setMoving(null);
  };
  const removeDay = (day: Day, index: number) => {
    const next = removeDraftDay(draft, day.id);
    mark();
    change(next, {
      text: `${day.name} removed`,
      dayId: day.id,
      index,
    });
  };
  const addDay = () => {
    const next = addDraftDay(draft);
    const had = new Set(plan.days.map((day) => day.id));
    const added = next?.plan.days.find((day) => !had.has(day.id));
    if (!next || !added) return;
    mark();
    change(next, { text: `${added.name} added`, dayId: added.id });
  };

  const missing = missingFocus(draft);
  /** The gap is all that is left, so it is a question and not a problem. */
  const onlyGap =
    !!problem && missing.length > 0 && !saveProblem(acceptFocus(draft));
  const without = `Save without direct ${listed(missing.map(lower))}?`;
  /** The first of them that a lift can be added for. */
  const fillable =
    missing.find((muscle) => directOptions(plan.profile, muscle).length) ??
    missing[0];
  const accepting = useRef(false);
  useEffect(() => {
    // Saves the draft that carries the answer, not the one before it.
    if (!accepting.current || saveProblem(draft)) return;
    accepting.current = false;
    onSave();
  }, [draft, onSave]);
  const save = () => {
    if (saving) return;
    if (!problem) return onSave();
    if (onlyGap) return setView({ kind: "gap" });
    setTried(true);
    // Both would leave no room for the week with large text.
    if (error) setView({ kind: "stop" });
  };
  /** Where the first thing that stops a save can be put right. */
  const stuck =
    plan.days
      .flatMap((day) => day.slots.map((slot) => ({ day, slot })))
      .find(({ slot }) => draft.unknown[slot.id] !== undefined) ??
    plan.days
      .filter((day) => !day.slots.length)
      .map((day) => ({ day, slot: undefined }))[0];
  const unstick = () =>
    stuck.slot ? openLift(stuck.day.id, stuck.slot.id) : openDay(stuck.day.id);

  const saidClass = (here: boolean) =>
    `bw-said ${overtaken && !here ? "is-overtaken" : ""}`;
  const statusAt = (dayId: string) => (
    <Fragment key="status">
      <InlineStatus
        message={said?.dayId === dayId ? said : null}
        onDone={() => {
          setSaid(null);
          setOvertaken(false);
        }}
        vacated={gone?.id === dayId}
        returnTo={`[data-item="${dayId}"] button`}
        className={saidClass(said?.dayId === dayId)}
      />
      {/* A lift that was changed from here is spoken of at its day. */}
      <LiftStatus
        draft={draft}
        update={shared.update}
        at={lift?.dayId === dayId && !roomed ? lift.at : ""}
        returnTo={`[data-item="${dayId}"] button`}
        onExpire={() => setOvertaken(false)}
        className={saidClass(lift?.dayId === dayId && !roomed)}
      />
    </Fragment>
  );
  const rows: (Day | string)[] = [...plan.days];
  if (gone && !plan.days.some((day) => day.id === gone.id))
    rows.splice(gone.index, 0, gone.id);

  // Its place is its own, apart from the other views at the same address.
  const pane = useContext(PaneContext);
  const place = useMemo(
    () => ({ id: pane.id && `${pane.id}#week`, scope: pane.scope }),
    [pane.id, pane.scope],
  );

  return (
    <PaneContext.Provider value={place}>
      <Page
        className="bw"
        back={{
          go: () => {
            left.keep(true);
            onBack();
          },
          label: (
            <span>
              <span className="fl-sr">Back to </span>
              Day {plan.days.indexOf(currentDay(draft)) + 1}
            </span>
          ),
        }}
        action={
          // An error has its own words. Until the draft is kept, nothing is.
          saved &&
          !error && (
            <span className="bw-kept">
              <Check size={14} strokeWidth={2.5} aria-hidden="true" />
              <span>
                Draft saved<span className="fl-sr"> on this device</span>
              </span>
            </span>
          )
        }
        title={plan.name}
        beside={
          <button
            type="button"
            className="ui-icon"
            aria-label="Rename split"
            onClick={() => setView({ kind: "name" })}
          >
            <Pencil size={17} strokeWidth={1.8} aria-hidden="true" />
          </button>
        }
        meta={
          <span className="bw-parts">
            <Parts
              items={[
                plural(lifts, "lift"),
                `~${minutes} min a week`,
                ...(uncounted
                  ? [<strong>{plural(uncounted, "lift")} uncounted</strong>]
                  : []),
              ]}
            />
          </span>
        }
        footer={
          <>
            {error ? (
              <div className="sb-error bw-problem" role="alert">
                <span>{error}</span>
                <button type="button" className="ui-quiet" onClick={retry}>
                  Try again
                </button>
              </div>
            ) : (
              tried &&
              problem && (
                <div className="sb-error bw-problem" role="alert">
                  <span>{problem}</span>
                  {stuck && (
                    <button
                      type="button"
                      className="ui-quiet"
                      onClick={unstick}
                    >
                      {stuck.slot ? "Choose" : "Add lifts"}
                    </button>
                  )}
                </div>
              )
            )}
            <button
              type="button"
              // Second to what is missing, and there to say what that is.
              className={problem && !onlyGap ? "ui-secondary" : "ui-primary"}
              // Not disabled, which would lose the focus.
              aria-disabled={saving || undefined}
              aria-busy={saving || undefined}
              onClick={save}
            >
              {saving && <i className="ui-spinner" aria-hidden="true" />}
              {saving ? "Saving…" : "Save plan"}
            </button>
          </>
        }
      >
        <div ref={list}>
          {/* Above the days, which can fill the screen. It stays while they are
              put in order, so nothing moves under the thumb. */}
          {complete && (
            <button
              type="button"
              className="bw-row bw-ask"
              data-moves="ask"
              onClick={() => setView({ kind: "review" })}
            >
              <span>Review my week</span>
              <Chevron />
            </button>
          )}

          <section className="bw-section" aria-labelledby="bw-days">
            <div className="bw-head" data-moves="days">
              <h2 id="bw-days">Days</h2>
              {!editing && done > 0 && (
                <span className="bw-count bw-progress">
                  <b>{done}</b> of {plan.days.length} done
                </span>
              )}
              {editing && (
                <span className="bw-how" aria-live="polite">
                  {source ? "Tap its new place" : "Tap a day to move it"}
                </span>
              )}
              <button
                type="button"
                className="ui-quiet"
                onClick={() => (editing ? stopEditing() : setEditing(true))}
              >
                {editing ? "Done" : "Reorder or remove"}
              </button>
            </div>
            <div
              className={`fl-card bw-days ${plan.profile.schedule ? "has-dates" : ""}`}
            >
              {rows.map((day) => {
                if (typeof day === "string")
                  return (
                    // Another key than the day has, or the day would come back
                    // with this line still in it and push the others down.
                    <div className="bw-day is-gone" key={`${day}:gone`}>
                      {statusAt(day)}
                    </div>
                  );
                const i = plan.days.indexOf(day);
                const fact = days[i];
                const content = (
                  <>
                    <span className="bw-place">{placeOf(i)}</span>{" "}
                    <span className="bw-day-text">
                      <b>{day.name}</b>{" "}
                      <DayFigures
                        fact={fact}
                        state={states[i]}
                        next={!editing && i === next}
                      />
                    </span>
                  </>
                );
                return (
                  <Fragment key={day.id}>
                    <div
                      className="bw-day"
                      data-item={day.id}
                      data-moves={day.id}
                    >
                      {editing ? (
                        <div className="bw-edit">
                          <button
                            type="button"
                            className="bw-pick"
                            aria-pressed={moving === day.id}
                            aria-label={
                              source && source.id !== day.id
                                ? `Move ${source.name} to ${placeOf(i).length > 1 ? placeOf(i, true) : i + 1}, now ${day.name}`
                                : `${day.name}, now ${placeOf(i, true)}`
                            }
                            onClick={() => pickDay(day, i)}
                          >
                            {content}
                          </button>
                          <button
                            type="button"
                            className="ui-icon"
                            aria-label={`Remove ${day.name}`}
                            // Its slot stays, so no row changes width.
                            style={
                              source ? { visibility: "hidden" } : undefined
                            }
                            disabled={plan.days.length <= MIN_DAYS}
                            onClick={() => removeDay(day, i)}
                          >
                            <Trash2
                              size={18}
                              strokeWidth={1.8}
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="bw-open"
                          onClick={() => openDay(day.id)}
                        >
                          {content}
                          <Chevron />
                        </button>
                      )}
                    </div>
                    {/* Apart from the day, so that only the day is in front. What
                        says that it moved is at its new place from the start:
                        it scrolls to where it is, not to where it came from. */}
                    <div
                      className="bw-told"
                      data-moves={
                        said?.moved && said.dayId === day.id
                          ? undefined
                          : `${day.id}:said`
                      }
                    >
                      {statusAt(day.id)}
                    </div>
                  </Fragment>
                );
              })}
              {editing && plan.days.length <= MIN_DAYS && (
                <p className="bw-hint" data-moves="hint">
                  Two days is the fewest.
                </p>
              )}
              {!editing && plan.days.length < MAX_DAYS && (
                <button
                  type="button"
                  className="bw-add"
                  data-moves="add"
                  onClick={addDay}
                >
                  <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
                  Add day
                </button>
              )}
            </div>
          </section>

          {lead && !editing && (
            <section
              className="bw-look"
              aria-label="Worth a look"
              data-moves="look"
            >
              <div className="bw-look-body" key={lead.id}>
                <h2>{lead.place}</h2>
                <ObservationText item={lead} />
                <div className="bw-look-actions">
                  <button
                    type="button"
                    className="ui-quiet"
                    onClick={() => follow(lead.fix)}
                  >
                    {lead.action}
                  </button>
                  {!lead.blocks && (
                    <button
                      type="button"
                      className="ui-quiet is-soft"
                      aria-label={`Keep as is: ${lead.place}`}
                      onClick={() => left.putAway(lead.id)}
                    >
                      Keep as is
                    </button>
                  )}
                </div>
              </div>
              {waiting.length > 1 && (
                <button
                  type="button"
                  className="bw-row bw-more"
                  onClick={() => setView({ kind: "all" })}
                >
                  <span>{waiting.length - 1} more to check</span>
                  <Chevron />
                </button>
              )}
            </section>
          )}

          <section
            className="bw-section"
            aria-labelledby="bw-direct"
            data-moves="direct"
          >
            <div className="bw-head">
              <h2 id="bw-direct">Direct sets per week</h2>
              <span className="bw-count">
                Weekly total <b>{total}</b>
              </span>
            </div>
            <div className="fl-card bw-muscles">
              <div className="bw-grid">
                {facts.map(({ muscle, sets }) => {
                  const level = priorityOf(plan.profile, muscle);
                  const off = level === "off";
                  return (
                    <button
                      type="button"
                      className={`bw-muscle ${off && !sets ? "is-off" : ""} ${complete && !sets && !off ? "is-gap" : ""}`}
                      key={muscle}
                      data-muscle={muscle}
                      onClick={() => {
                        advised.current = false;
                        setView({ kind: "muscle", muscle });
                      }}
                    >
                      <span>
                        {muscleNames[muscle]}
                        {level === "emphasize" && <small> Focus</small>}
                      </span>{" "}
                      <b>
                        {sets}
                        <span className="fl-sr"> direct sets</span>
                      </b>
                    </button>
                  );
                })}
              </div>
            </div>
            {special.length > 0 && (
              <p className="bw-guide bw-counts">
                {special.map(countsFor).join(" ")}
              </p>
            )}
            <LiftStatus
              draft={draft}
              update={shared.update}
              at={roomed ? lift.at : ""}
              returnTo={`[data-muscle="${room?.muscle}"]`}
              onExpire={() => setOvertaken(false)}
              className={saidClass(roomed)}
            />
          </section>

          {also.length > 0 && (
            <div className="fl-card bw-also" data-moves="also">
              <details ref={fold} open={left.alsoOpen}>
                <summary onClick={left.toggleAlso}>
                  <span className="ui-row-text">
                    <b>Also trained</b>
                    <small>Work that helps, not counted as direct sets</small>
                  </span>
                  <Chevron />
                </summary>
                <ul>
                  {also.map((fact) => (
                    <li key={fact.muscle}>
                      <span className="ui-row-text">
                        <b>{muscleNames[fact.muscle]}</b>
                        <small>{alsoNames(fact)}</small>
                      </span>
                      <span className="bw-count">
                        <b>{fact.alsoSets}</b>{" "}
                        {fact.alsoSets === 1 ? "set" : "sets"}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}

          <div className="fl-card bw-settings" data-moves="settings">
            <button
              type="button"
              className="bw-row"
              onClick={() => setView({ kind: "settings" })}
            >
              <span className="ui-row-text">
                <b>Training settings</b>
                {settingsSummary(plan).map((line) => (
                  <small className="bw-parts" key={line}>
                    <Parts items={line.split(" · ")} />
                  </small>
                ))}
              </span>
              <Chevron />
            </button>
          </div>

          {!!state?.history.length && (
            <div className="bw-weights" data-moves="weights">
              <Section title="Starting weights">
                <Segments
                  label="Starting weights"
                  value={draft.reuseWeights ? "history" : "manual"}
                  options={[
                    { value: "manual", label: "Choose myself" },
                    { value: "history", label: "Use past lifts" },
                  ]}
                  onChange={(value) =>
                    change({ ...draft, reuseWeights: value === "history" })
                  }
                />
              </Section>
            </div>
          )}
        </div>
      </Page>

      {view?.kind === "name" && (
        <NameSheet
          name={plan.name}
          onSave={(name) => change(renamePlan(draft, name))}
          onClose={close}
        />
      )}
      {view?.kind === "settings" && (
        <Settings
          {...shared}
          onClose={close}
          onBack={view.nested ? () => setView({ kind: "all" }) : undefined}
        />
      )}
      {view?.kind === "review" && complete && (
        <ReviewSheet
          draft={draft}
          update={shared.update}
          saving={saving}
          error={error}
          retry={retry}
          waiting={waiting.length}
          onClose={close}
        />
      )}
      {view?.kind === "lift" && (
        <LiftEditor
          {...shared}
          slotId={view.slotId}
          start={view.move ? "move" : "lift"}
          onClose={close}
          onBack={view.nested ? () => setView({ kind: "all" }) : undefined}
          onChanged={() => mark()}
        />
      )}
      {view?.kind === "all" && (
        <Sheet title="Worth checking" view="all" onClose={close}>
          <div className="bw-list">
            {looks.map((item) => (
              <section key={item.id}>
                <h3>{item.place}</h3>
                <ObservationText item={item} />
                <button
                  type="button"
                  className="ui-quiet"
                  aria-label={`${item.action}: ${item.place}`}
                  onClick={() => follow(item.fix, true)}
                >
                  {item.action}
                </button>
              </section>
            ))}
          </div>
        </Sheet>
      )}
      {view?.kind === "muscle" && (
        <MuscleSheet
          fact={facts.find((fact) => fact.muscle === view.muscle)!}
          draft={draft}
          looks={looks}
          addTo={dayFor(known, view.muscle)}
          onOpen={(work) => openLift(work.dayId, work.slotId)}
          onAdd={(dayId, muscle) => follow({ kind: "add", dayId, muscle })}
          onSettings={() => setView({ kind: "settings" })}
          onRoom={() => setView({ ...view, kind: "room" })}
          onClose={close}
          onBack={view.nested ? () => setView({ kind: "all" }) : undefined}
        />
      )}
      {view?.kind === "room" && (
        <FindRoom
          draft={draft}
          update={shared.update}
          muscle={view.muscle}
          onApply={(change) => setRoom({ change, muscle: view.muscle })}
          onSettings={() => setView({ kind: "settings" })}
          onClose={close}
          onBack={() => setView({ ...view, kind: "muscle" })}
        />
      )}
      {view?.kind === "order" && ordered && (
        <OrderSheet
          draft={draft}
          day={ordered}
          onUse={(day, slots) => {
            const next = { ...draft, plan: withSlots(plan, day.id, slots) };
            tellChange(
              changeOf(draft, next, {
                text: "Uses the suggested order",
                at: "order",
                dayId: day.id,
              }),
            );
            change(next);
            close();
          }}
          onKeep={(day) => {
            const item = looks.find(
              ({ fix }) => fix.kind === "order" && fix.dayId === day.id,
            );
            if (item) left.putAway(item.id);
            close();
          }}
          onClose={close}
          onBack={view.nested ? () => setView({ kind: "all" }) : undefined}
        />
      )}
      {view?.kind === "repeat" && (
        <Repeats
          {...shared}
          id={view.id}
          onOpen={(dayId, slotId) => openLift(dayId, slotId)}
          onKeep={() => {
            left.putAway(view.id);
            close();
          }}
          onClose={close}
          onBack={view.nested ? () => setView({ kind: "all" }) : undefined}
        />
      )}
      {view?.kind === "stop" && problem && (
        <Dialog
          title="Your split isn’t ready"
          body={problem}
          onClose={close}
          actions={
            <>
              {stuck && (
                <button
                  type="button"
                  className="ui-primary"
                  onClick={() => {
                    close();
                    unstick();
                  }}
                >
                  {stuck.slot ? "Choose a lift" : "Add lifts"}
                </button>
              )}
              <button type="button" className="ui-secondary" onClick={close}>
                {stuck ? "Cancel" : "OK"}
              </button>
            </>
          }
        />
      )}
      {view?.kind === "gap" && missing.length > 0 && (
        <Modal
          kind="dialog"
          title={without}
          onClose={close}
          footer={
            <>
              <button
                type="button"
                className="ui-primary"
                onClick={() => {
                  const [lift] = directOptions(plan.profile, fillable);
                  if (!lift) return setView({ kind: "settings" });
                  const { id } = dayFor(known, fillable);
                  follow({ kind: "add", dayId: id, muscle: lift.muscleGroup });
                }}
              >
                {directOptions(plan.profile, fillable).length
                  ? `Add ${lower(fillable)}`
                  : "Open settings"}
              </button>
              <button
                type="button"
                className="ui-secondary"
                onClick={() => {
                  accepting.current = true;
                  update(acceptFocus(draft));
                  close();
                }}
              >
                Save without
              </button>
            </>
          }
        >
          <LongTitle>{without}</LongTitle>
          <p className="ui-panel-text">
            You set {missing.length === 1 ? "it" : "them"} to Focus, but no lift
            in this week trains {missing.length === 1 ? "it" : "them"} directly.{" "}
            {directNote(plan.profile, fillable)}
          </p>
        </Modal>
      )}
    </PaneContext.Provider>
  );
}

/** What a lift counts towards, when that is not exactly one muscle. */
const countsFor = (id: string) => {
  const direct = directMuscles(id);
  const { name } = exercise(id);
  return direct.length
    ? `Each ${name} set counts once in your weekly total and once each for ${listed(direct.map(lower))}.`
    : `${name} sets count toward your weekly total. They don’t count as direct sets for any one muscle.`;
};

const alsoNames = ({ also }: MuscleFact) => {
  const names = [...new Set(also.map((x) => exercise(x.exerciseId).name))];
  return names.length > 3
    ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`
    : listed(names);
};

/** Where to find a lift that counts, when it is not under the muscle itself. */
function directNote(profile: Profile, muscle: Muscle): string | null {
  const [lift] = directOptions(profile, muscle);
  if (lift?.muscleGroup === muscle) return null;
  if (lift)
    return `${lift.name} trains ${lower(muscle)} directly. Find it under ${muscleNames[lift.muscleGroup]}.`;
  const need = equipmentForDirect(profile, muscle);
  return `No lift you can use trains ${lower(muscle)} directly. ${need ? `Add ${need}, or allow a lift you avoid.` : "Allow a lift you avoid first."}`;
}

/** Where a count comes from, and straight to any lift in it. */
function MuscleSheet({
  fact,
  draft,
  looks,
  addTo,
  onOpen,
  onAdd,
  onSettings,
  onRoom,
  onClose,
  onBack,
}: {
  fact: MuscleFact;
  draft: Draft;
  looks: WeekObservation[];
  addTo: Day;
  onOpen: (work: Work) => void;
  /** `group` is where the list has the lift. */
  onAdd: (dayId: string, group: Muscle) => void;
  onSettings: () => void;
  onRoom: () => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const { muscle, sets, work, also, days } = fact;
  const { profile } = draft.plan;
  const guide = guideFor(profile, muscle, days);
  const [lift] = directOptions(profile, muscle);
  const note = directNote(profile, muscle);
  // The count and the guide are above already.
  const notes = looks.filter(
    (item) => item.muscle === muscle && item.id.startsWith("day:"),
  );
  return (
    <Sheet
      title={muscleNames[muscle]}
      view={`muscle-${muscle}`}
      onClose={onClose}
      onBack={onBack}
      footer={
        <div className="fr-pair">
          {lift ? (
            <button
              type="button"
              className="ui-secondary"
              onClick={() => onAdd(addTo.id, lift.muscleGroup)}
            >
              <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
              Add to {addTo.name}
            </button>
          ) : (
            <button type="button" className="ui-secondary" onClick={onSettings}>
              Open settings
            </button>
          )}
          <button type="button" className="ui-secondary" onClick={onRoom}>
            Find room
          </button>
        </div>
      }
    >
      <p className="bw-total">
        <b>{sets}</b> direct {sets === 1 ? "set" : "sets"} a week
      </p>
      <p className="bw-guide">
        {guide
          ? `${guideText(guide)} ${rangeText(guide)}`
          : "Set to Off, so no direct work is expected."}
      </p>
      {note && <p className="bw-guide">{note}</p>}
      {notes.map((item) => (
        <p className="bw-guide" key={item.id}>
          <strong>{item.place}:</strong> {item.text} {item.detail}
        </p>
      ))}
      {work.length > 0 && <WorkRows work={work} onOpen={onOpen} />}
      {also.length > 0 && (
        <>
          <h3 className="bw-sub">Also trained by</h3>
          <p className="bw-guide">
            These lifts help. Their sets are not in the total above.
          </p>
          <WorkRows work={also} onOpen={onOpen} />
        </>
      )}
    </Sheet>
  );
}

/** The whole sequence before anyone agrees to it. */
function OrderSheet({
  draft,
  day,
  onUse,
  onKeep,
  onClose,
  onBack,
}: {
  draft: Draft;
  day: Day;
  onUse: (day: Day, slots: Slot[]) => void;
  onKeep: (day: Day) => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  // It stays as it was offered while the sheet leaves.
  const [next] = useState(
    () => suggestedSlots(draft.plan, day.id) ?? day.slots,
  );
  const [was] = useState(() => day.slots.map((slot) => slot.id));
  const title = `Order for ${day.name}`;
  return (
    <Sheet
      title={title}
      view={`order-${day.id}`}
      onClose={onClose}
      onBack={onBack}
      footer={
        <>
          <button
            type="button"
            className="ui-primary"
            onClick={() => onUse(day, next)}
          >
            Use this order
          </button>
          <button
            type="button"
            className="ui-secondary"
            onClick={() => onKeep(day)}
          >
            Keep mine
          </button>
        </>
      }
    >
      <LongTitle>{title}</LongTitle>
      <p className="bw-guide">
        Lifts that tire a later one go after it. Sets stay the same.
      </p>
      <ol className="bw-order">
        {next.map((slot, i) => {
          const from = was.indexOf(slot.id);
          return (
            <li key={slot.id} className={from === i ? undefined : "is-moved"}>
              <span className="bw-place">{i + 1}</span>
              <b>{nameOf(draft, slot)}</b>
              {from !== i && <small>was {from + 1}</small>}
            </li>
          );
        })}
      </ol>
    </Sheet>
  );
}
