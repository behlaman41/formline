import { ChevronLeft, ChevronRight, Ellipsis, Pencil } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import { fitPane } from "../app/ui";
import { dayLimit, exercise, type Muscle } from "../model";
import { dayMinutes, plural, sum, validSets } from "../planning/dose";
import { focusQuietly } from "../ui/focus";
import { play } from "../ui/motion";
import { Segments } from "../ui/Segmented";
import Day from "./Day";
import LiftEditor from "./LiftEditor";
import { gymName, sameLabel, shapeOf, usedLifts, type Shape } from "./lifts";
import {
  addLift,
  addUnknown,
  copyDay,
  counted,
  currentDay,
  nameDay,
  openDay,
  removeLift,
  type BuilderProps,
  type Draft,
} from "./model";
import { Picker, SearchBar, UNKNOWN, type Edited } from "./Picker";
import {
  CopySheet,
  MenuSheet,
  NameSheet,
  QuickName,
  ShortlistSheet,
  sourcesFor,
} from "./QuickName";
import Settings from "./Settings";
import Week from "./Week";
import "./builder.css";

const FILTERS = [
  { value: "browse", label: "Browse" },
  { value: "muscle", label: "Muscle" },
  { value: "search", label: "Search" },
] as const;

type Panel =
  | { kind: "menu" }
  | { kind: "name"; menu?: boolean }
  | { kind: "copy"; menu?: boolean }
  | { kind: "settings" }
  | { kind: "shortlist" }
  | { kind: "lift"; slotId: string };

type Place = Pick<Draft, "filter" | "muscle" | "query">;
const muscleList = ({ muscle }: Place) => `muscle:${muscle ?? ""}`;
const resultsOf = ({ query }: Place) => `search:${query.trim().toLowerCase()}`;
/** Lists keep a place each. Search shows Browse until something is typed. */
const listOf = (draft: Place): string =>
  draft.filter === "muscle"
    ? muscleList(draft)
    : draft.filter === "search" && draft.query.trim()
      ? resultsOf(draft)
      : "browse";

/** How far each list was scrolled, as it is stored. None is the top. */
const PLACES = ["scroll", "muscleScroll", "searchScroll", "dayScroll"] as const;

/**
 * Text and data can take a moment longer after the app opens. The place is held
 * until then, or until someone moves it.
 */
function holdPlace(node: HTMLElement, top: number) {
  const watch = new ResizeObserver(() => (node.scrollTop = top));
  const types = ["pointerdown", "wheel", "keydown"];
  const stop = () => {
    watch.disconnect();
    clearTimeout(timer);
    for (const type of types) removeEventListener(type, stop, true);
  };
  const timer = setTimeout(stop, 600);
  for (const type of types) addEventListener(type, stop, true);
  if (node.firstElementChild) watch.observe(node.firstElementChild);
  return stop;
}

/** Lifts the bottom of the screen above the keyboard while someone types. */
function useKeyboard(
  root: RefObject<HTMLElement | null>,
  input: RefObject<HTMLInputElement | null>,
): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const measure = () => {
      const typing =
        !!input.current && document.activeElement === input.current;
      const covered =
        typing && view.scale <= 1.01
          ? Math.max(0, Math.round(innerHeight - view.height - view.offsetTop))
          : 0;
      root.current?.style.setProperty("--keyboard", `${covered}px`);
      setUp(covered > 80);
    };
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    document.addEventListener("focusin", measure);
    document.addEventListener("focusout", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
      document.removeEventListener("focusin", measure);
      document.removeEventListener("focusout", measure);
    };
  }, [root, input]);
  return up;
}

export default function Builder(props: BuilderProps) {
  const { draft, state, error, retry, onExit } = props;
  const { plan, view, filter } = draft;
  const day = currentDay(draft);

  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const shortcuts = useRef<HTMLDivElement>(null);
  const wash = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboard(root, input);
  const [panel, setPanel] = useState<Panel | null>(null);
  // Another window can go to Week. A sheet left open here would wait behind it.
  if (view === "week" && panel) setPanel(null);
  const [said, setSaid] = useState("");

  /* Two quick taps can come before the next render, so handlers read this. */
  const now = useRef(draft);
  now.current = draft;

  /* Places, as far as each list is scrolled with the shortcuts above it. Only
     Search leaves those out, so Browse is that much shorter there. */
  const list = listOf(draft);
  const tops = useRef<Map<string, number>>(null!);
  tops.current ??= new Map([
    ["browse", draft.scroll],
    [muscleList(draft), draft.muscleScroll ?? 0],
    [resultsOf(draft), draft.searchScroll ?? 0],
  ]);
  const dayTops = useRef<Map<string, number>>(null!);
  dayTops.current ??= new Map([[day.id, draft.dayScroll ?? 0]]);

  /** The draft with the places that matter for coming back to it. */
  const placed = (next: Draft): Draft => {
    const at = (key: string) => Math.round(tops.current.get(key) ?? 0);
    return {
      ...next,
      scroll: at("browse"),
      muscleScroll: at(muscleList(next)) || undefined,
      searchScroll: (next.query.trim() && at(resultsOf(next))) || undefined,
      dayScroll: Math.round(dayTops.current.get(next.dayId) ?? 0) || undefined,
    };
  };
  const commit = useCallback(
    (next: Draft) => {
      const kept = placed(next);
      now.current = kept;
      props.update(kept);
    },
    // The parent's function may be a new one every time.
    [props.update],
  );
  const patch = (change: Partial<Draft>) =>
    commit({ ...now.current, ...change });

  /** The row whose lift was opened. What was changed is said below it. */
  const [edited, setEdited] = useState<Edited | null>(null);

  /* A visit starts when a view opens on a day. What was empty then can still be
     named after the first pick, and its shortcuts stay in view until it is. */
  const place = `${view}:${day.id}`;
  const [visit, setVisit] = useState({
    place,
    empty: !day.slots.length,
    named: false,
  });
  if (visit.place !== place) {
    setVisit({ place, empty: !day.slots.length, named: false });
    setEdited(null);
  }
  const searching = view === "lifts" && filter === "search";
  const starting =
    visit.place === place &&
    visit.empty &&
    !visit.named &&
    (view === "lifts" ? !searching : !day.slots.length);
  /* On a day with lifts the same shortcuts only open a shortlist. They are there
     for every day, so no row moves on the way from one to another. */
  const naming = starting || !day.slots.length;
  /* Browse without them, in Search, still has to know how high they are. */
  const away = searching && list === "browse";
  const quick = view === "lifts" ? !searching || away : !day.slots.length;

  /* The order of the list. Only a shortcut changes it, never another day. */
  const [used] = useState(() => usedLifts(state));
  const shape = shapeOf(draft.shortlist);
  /** Grows with every shape, which opens its shortlist from the top. */
  const [turn, setTurn] = useState(0);

  /** What a tap may take back: only what was picked since the list opened. */
  const fresh = useRef<Set<string>>(null!);
  fresh.current ??= new Set();

  /** Where Week was opened from. */
  const before = useRef<"lifts" | "day">("day");
  if (view !== "week") before.current = view;

  /** How much of Browse is above its rows. One line, until it is measured. */
  const above = useRef(56);
  useLayoutEffect(() => {
    if (shortcuts.current) above.current = shortcuts.current.scrollHeight;
    scroller.current?.style.setProperty("--above", `${above.current}px`);
  });
  const missing = away ? above : null;

  /** A row and where it was when another day was chosen. */
  const held = useRef<{ id: string; y: number } | null>(null);
  const opening = useRef(true);

  // Another list or view: back to its own place, before it is painted.
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const row = held.current;
    held.current = null;
    if (row) {
      // In the list, a new day only changes the marks. Large text can wrap them.
      const now = node.querySelector(`[data-item="${CSS.escape(row.id)}"]`);
      const moved = now ? now.getBoundingClientRect().top - row.y : 0;
      if (Math.abs(moved) > 0.5) node.scrollTop += moved;
      return;
    }
    const top =
      view === "day"
        ? (dayTops.current.get(day.id) ?? 0)
        : Math.max(0, (tops.current.get(list) ?? 0) - (missing?.current ?? 0));
    // What was there before can have been short, which locks the scroller.
    if (top) node.removeAttribute("data-fits");
    node.scrollTop = top;
    const first = opening.current;
    opening.current = false;
    if (first && top) return holdPlace(node, top);
  }, [view, list, turn, day.id, searching]);

  const shown = useRef(`${view}:${filter}`);
  useLayoutEffect(() => {
    if (view !== "lifts") fresh.current = new Set();
    const next = `${view}:${filter}`;
    if (shown.current === next) return;
    shown.current = next;
    play(
      wash.current,
      [{ opacity: 0.06 }, { opacity: 0 }],
      "--t-peer",
      "--e-out",
    );
  }, [view, filter]);

  // The builder opens on its heading, and never on the keyboard.
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  // A shortcut goes away with the tap on it. Focus must not go with it.
  useLayoutEffect(() => {
    if (
      !panel &&
      view !== "week" &&
      (document.activeElement ?? document.body) === document.body &&
      heading.current
    )
      focusQuietly(heading.current);
  }, [panel, view, list, turn]);

  // The place is stored once the list comes to rest, and before it goes away.
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const rest = useCallback(() => {
    clearTimeout(resting.current);
    resting.current = undefined;
    const next = placed(now.current);
    if (PLACES.some((key) => next[key] !== now.current[key])) commit(next);
  }, [commit]);
  const latestRest = useRef(rest);
  latestRest.current = rest;
  useEffect(() => {
    const flush = () => {
      if (resting.current !== undefined) latestRest.current();
    };
    const hide = () => document.visibilityState === "hidden" && flush();
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hide);
    return () => {
      removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hide);
      // Week is where a draft becomes the plan. Nothing may bring it back.
      if (now.current.view === "week") clearTimeout(resting.current);
      else flush();
    };
  }, []);

  const scrolled = () => {
    const top = scroller.current!.scrollTop;
    if (view === "day") dayTops.current.set(day.id, top);
    else tops.current.set(list, top && top + (missing?.current ?? 0));
    clearTimeout(resting.current);
    resting.current = setTimeout(rest, 200);
  };

  /* Lifts */

  const tell = (what: string, next: Draft) => {
    const { minutes, sets } = factsOf(next);
    setSaid(
      `${what}. About ${minutes} minutes. ${plural(sets, "set")} this week.`,
    );
  };
  const openLift = (slotId: string, row: string) => {
    setEdited({ slotId, row });
    setPanel({ kind: "lift", slotId });
  };
  const takeBack = (slotId: string, name: string) => {
    fresh.current.delete(slotId);
    const next = removeLift(now.current, slotId);
    commit(next);
    tell(`${name} removed`, next);
  };
  const added = (next: Draft, name: string) => {
    const was = new Set(currentDay(now.current).slots.map((slot) => slot.id));
    for (const { id } of currentDay(next).slots)
      if (!was.has(id)) fresh.current.add(id);
    commit(next);
    tell(`${name} added`, next);
  };

  const onTap = useCallback(
    (id: string) => {
      const slot = currentDay(now.current).slots.find(
        (s) => s.exerciseId === id,
      );
      const { name } = exercise(id);
      if (!slot) added(addLift(now.current, id), name);
      else if (fresh.current.has(slot.id)) takeBack(slot.id, name);
      else openLift(slot.id, id);
    },
    // Everything else it uses is read from a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commit],
  );

  const onUnknown = (label: string) => {
    const slot = currentDay(now.current).slots.find(
      (s) => !s.exerciseId && sameLabel(now.current.unknown[s.id] ?? "", label),
    );
    if (!slot) added(addUnknown(now.current, label), label);
    else if (fresh.current.has(slot.id)) takeBack(slot.id, label);
    else openLift(slot.id, UNKNOWN);
  };

  const allow = (id: string) => {
    const { plan } = now.current;
    patch({
      plan: {
        ...plan,
        profile: {
          ...plan.profile,
          excluded: plan.profile.excluded.filter((other) => other !== id),
        },
      },
    });
    setSaid(`${exercise(id).name} is off your avoid list`);
    input.current?.focus({ preventScroll: true });
  };

  /* Names, copies and days */

  /** Opens the lifts that suit a shape, from the first one. */
  const openShortlist = (name: Shape, next = now.current) => {
    setPanel(null);
    tops.current.set("browse", 0);
    setTurn((n) => n + 1);
    commit({
      ...next,
      view: "lifts",
      filter: "browse",
      query: "",
      muscle: undefined,
      shortlist: name,
    });
  };
  /** Names the day. On an empty one it also opens the lifts that suit it. */
  const giveShape = (name: Shape) => {
    const next = nameDay(now.current, day.id, name, true);
    if (naming) {
      setVisit({ place: `lifts:${day.id}`, empty: true, named: true });
      return openShortlist(name, next);
    }
    // A new name for a day that is built already is only a name.
    setPanel(null);
    commit(next);
  };
  const copyFrom = (sourceId: string) => {
    dayTops.current.delete(day.id);
    setPanel(null);
    commit(copyDay(now.current, sourceId, day.id));
  };
  const pickDay = (id: string) => {
    if (id === now.current.dayId) return;
    if (view === "lifts") held.current = firstRow(scroller.current!);
    commit(openDay(now.current, id));
  };

  /* Filters */

  const wantsKeyboard = useRef(false);
  const setFilter = (next: Draft["filter"]) => {
    if (next === now.current.filter) return;
    wantsKeyboard.current = next === "search";
    patch({ filter: next });
  };
  // The field comes with this change. iOS opens the keyboard only for a focus
  // that is still part of the tap, so it cannot wait for a later frame.
  useLayoutEffect(() => {
    if (filter !== "search" || !wantsKeyboard.current) return;
    wantsKeyboard.current = false;
    input.current?.focus({ preventScroll: true });
  }, [filter]);
  const closeSearch = () => {
    patch({ filter: "browse", query: "" });
  };

  /** With large text the bottom covers part of the list until the header has
      left. A row reached with a keyboard must not stay behind it. */
  const uncover = ({ target }: FocusEvent) => {
    const screen = root.current;
    // An Undo that is still there takes the focus while the screen comes up,
    // before there is a screen. The heading has it right after.
    if (
      !screen ||
      screen.scrollHeight <= screen.clientHeight ||
      !target.matches(":focus-visible")
    )
      return;
    screen.scrollTop = screen.scrollHeight;
    target.scrollIntoView({ block: "nearest" });
  };

  /** A pick or another day leaves the keyboard and the query as they are. */
  const keepTyping = (event: MouseEvent) => {
    if (document.activeElement === input.current) event.preventDefault();
  };

  const exit = () => {
    if (resting.current !== undefined) rest();
    onExit();
  };

  const shared: BuilderProps = { ...props, update: commit };
  if (view === "week")
    return <Week {...shared} onBack={() => patch({ view: before.current })} />;

  const facts = factsOf(draft);
  const at = plan.days.indexOf(day);
  const lifts = view === "lifts";
  const copies = sourcesFor(draft, day).length > 0;
  const setup = `${gymName(plan.profile)} · ${facts.limit} min`;

  return (
    <main
      className="fl-page sb"
      ref={root}
      data-keyboard={keyboard || undefined}
    >
      <header className="sb-top">
        <div className="fl-column">
          {searching ? (
            <>
              <h1 className="sb-sr" ref={heading} tabIndex={-1} data-heading>
                {day.name}
              </h1>
              <SearchBar
                query={draft.query}
                input={input}
                onQuery={(query) => patch({ query })}
                onClose={closeSearch}
              />
            </>
          ) : (
            <div className="sb-bar">
              <button
                type="button"
                className="ui-icon sb-back"
                aria-label="Back"
                onClick={exit}
              >
                <ChevronLeft size={22} strokeWidth={1.8} aria-hidden />
              </button>
              <div className="sb-names">
                <div className="sb-title">
                  <h1 ref={heading} tabIndex={-1} data-heading>
                    {day.name}
                  </h1>
                  <Pencil size={15} strokeWidth={1.8} aria-hidden />
                  <button
                    type="button"
                    aria-label={`Rename ${day.name}`}
                    aria-haspopup="dialog"
                    onClick={() => setPanel({ kind: "name" })}
                  />
                </div>
                <button
                  type="button"
                  className="sb-setup"
                  aria-haspopup="dialog"
                  onClick={() => setPanel({ kind: "settings" })}
                >
                  {setup}
                </button>
              </div>
              <button
                type="button"
                className="ui-icon sb-more"
                aria-label="Day options"
                aria-haspopup="dialog"
                onClick={() => setPanel({ kind: "menu" })}
              >
                <Ellipsis size={22} strokeWidth={1.8} aria-hidden />
              </button>
            </div>
          )}
          {lifts && !searching && (
            <Segments
              className="sb-filters bd-filters"
              label="Find lifts by"
              value={filter}
              options={FILTERS}
              onChange={setFilter}
            />
          )}
        </div>
      </header>
      <div className="sb-pane">
        <div
          className="fl-scroll"
          key={lifts ? "lifts" : "day"}
          ref={scroller}
          data-pane
          data-quick={starting || undefined}
          onScroll={scrolled}
          onMouseDown={keepTyping}
          onFocus={uncover}
        >
          <div className="fl-column" ref={fitPane}>
            {quick && (
              <div
                className="sb-quick-place"
                ref={shortcuts}
                data-away={away || undefined}
              >
                <QuickName
                  naming={naming}
                  open={
                    filter === "browse" &&
                    (!naming || draft.shapes[day.id] === shape)
                      ? shape
                      : undefined
                  }
                  copies={copies}
                  onShape={naming ? giveShape : openShortlist}
                  onMore={() =>
                    setPanel({ kind: naming ? "name" : "shortlist" })
                  }
                  onCopy={() => setPanel({ kind: "copy" })}
                />
              </div>
            )}
            {lifts ? (
              <Picker
                draft={draft}
                day={day}
                fresh={fresh.current}
                shape={shape}
                used={used}
                edited={edited}
                update={commit}
                onTap={onTap}
                onUnknown={onUnknown}
                onMuscle={(muscle: Muscle | undefined) => {
                  if (muscle) tops.current.delete(`muscle:${muscle}`);
                  patch({ muscle });
                }}
                onAllow={allow}
                onSetup={() => setPanel({ kind: "settings" })}
              />
            ) : (
              <Day {...shared} />
            )}
          </div>
        </div>
        <div className="ui-wash" ref={wash} aria-hidden />
      </div>
      <footer className="sb-foot">
        <div className="fl-column">
          {error && (
            <div className="sb-error" role="alert">
              <span>{error}</span>
              <button type="button" className="ui-quiet" onClick={retry}>
                Retry
              </button>
            </div>
          )}
          <div
            className="sb-days"
            role="group"
            aria-label="Days"
            onMouseDown={keepTyping}
            style={{ "--days": plan.days.length } as CSSProperties}
          >
            {plan.days.map((one, i) => (
              <button
                type="button"
                key={one.id}
                data-chosen={one === day || undefined}
                aria-label={[
                  `Day ${i + 1}`,
                  ...(one.name === `Day ${i + 1}` ? [] : [one.name]),
                  one.slots.length
                    ? plural(one.slots.length, "exercise")
                    : "empty",
                  ...(one === day ? ["selected"] : []),
                ].join(", ")}
                onClick={() => pickDay(one.id)}
              >
                {i + 1}
                <i data-filled={one.slots.length > 0 || undefined} />
              </button>
            ))}
            <span
              className="sb-line"
              style={{ transform: `translateX(${at * 100}%)` }}
              aria-hidden
            />
          </div>
          <div className="sb-facts">
            <span
              className="sb-time bd-time"
              data-over={facts.over > 0 || undefined}
            >
              ~<b>{facts.minutes}</b> min
              {facts.over > 0 && (
                <>
                  {" · "}
                  <b>{facts.over}</b> over
                </>
              )}
            </span>
            <button
              type="button"
              className="sb-week"
              onClick={() => patch({ view: "week" })}
            >
              <span>
                Week <b>{facts.sets}</b> {facts.sets === 1 ? "set" : "sets"}
                {facts.uncounted > 0 && (
                  <small>{plural(facts.uncounted, "lift")} uncounted</small>
                )}
              </span>
              <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
            </button>
          </div>
          {!keyboard && (
            <button
              type="button"
              className="ui-primary"
              onClick={() => patch({ view: lifts ? "day" : "lifts" })}
            >
              {lifts ? "See day" : "Add lifts"}
            </button>
          )}
        </div>
        <p className="sb-sr" role="status">
          {said}
        </p>
      </footer>
      {panel?.kind === "menu" && (
        <MenuSheet
          copies={copies}
          onName={() => setPanel({ kind: "name", menu: true })}
          onCopy={() => setPanel({ kind: "copy", menu: true })}
          onSetup={() => setPanel({ kind: "settings" })}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "name" && (
        <NameSheet
          draft={draft}
          day={day}
          onShape={giveShape}
          onName={(name) => {
            setPanel(null);
            commit(nameDay(now.current, day.id, name, false));
          }}
          onBack={panel.menu ? () => setPanel({ kind: "menu" }) : undefined}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "shortlist" && (
        <ShortlistSheet
          open={filter === "browse" ? shape : undefined}
          onShape={openShortlist}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "copy" && (
        <CopySheet
          draft={draft}
          day={day}
          onCopy={copyFrom}
          onBack={panel.menu ? () => setPanel({ kind: "menu" }) : undefined}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "settings" && (
        <Settings {...shared} onClose={() => setPanel(null)} />
      )}
      {panel?.kind === "lift" && (
        <LiftEditor
          {...shared}
          slotId={panel.slotId}
          onChanged={() => {}}
          onClose={() => setPanel(null)}
        />
      )}
    </main>
  );
}

/** The first lift that is wholly in view. */
function firstRow(pane: HTMLElement) {
  const edge = pane.getBoundingClientRect().top;
  for (const row of pane.querySelectorAll<HTMLElement>("[data-item]")) {
    const { top } = row.getBoundingClientRect();
    if (top >= edge) return { id: row.dataset.item!, y: top };
  }
  return null;
}

/** The numbers under the thumb. A lift without a match counts for nothing. */
function factsOf(draft: Draft) {
  const plan = counted(draft.plan);
  const day = currentDay({ ...draft, plan });
  const minutes = dayMinutes(day);
  const limit = dayLimit(plan, day);
  const slots = (days: typeof plan.days) => days.flatMap((d) => d.slots);
  return {
    minutes,
    limit,
    over: Math.max(0, minutes - limit),
    sets: sum(slots(plan.days).map(validSets)),
    uncounted: slots(draft.plan.days).length - slots(plan.days).length,
  };
}
