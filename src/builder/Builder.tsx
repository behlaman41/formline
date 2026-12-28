import { ChevronLeft, ChevronRight, Ellipsis, Pencil } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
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
  | { kind: "lift"; slotId: string };

/** Lists keep a place each. A day has none: the same rows serve every day. */
const listOf = ({ filter, muscle, query }: Draft): string =>
  filter === "muscle"
    ? `muscle:${muscle ?? ""}`
    : filter === "search" && query.trim()
      ? `search:${query.trim().toLowerCase()}`
      : "browse";

/** The very top of a list, whatever is above its rows. */
const TOP = -Infinity;

/** Another tap this close and this soon was meant for what was there before. */
const SPOT = 24;
const DOUBLE = 250;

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
  const quick = useRef<HTMLDivElement>(null);
  const wash = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboard(root, input);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [said, setSaid] = useState("");

  /* Two quick taps can come before the next render, so handlers read this. */
  const now = useRef(draft);
  now.current = draft;

  /* Places. Each is how far the rows are up from below the fixed header, not
     counting the shortcuts, which come and go above them. The top of a list is
     the top with and without them. */
  const list = listOf(draft);
  const tops = useRef<Map<string, number>>(null!);
  tops.current ??= new Map([
    [list.startsWith("search:") ? "browse" : list, draft.scroll || TOP],
  ]);
  const dayTops = useRef(new Map<string, number>());

  const commit = useCallback(
    (next: Draft) => {
      const key = listOf(next);
      // Results are short. What is worth coming back to is the list below them.
      const place =
        tops.current.get(key.startsWith("search:") ? "browse" : key) ?? TOP;
      const kept = { ...next, scroll: Math.max(0, Math.round(place)) };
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

  /* A visit starts when a view opens on a day. What was empty then keeps its
     shortcuts, so the first pick does not move the list. */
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
  const quickly =
    visit.place === place &&
    visit.empty &&
    !visit.named &&
    (view === "lifts" ? filter !== "search" : !day.slots.length);

  /* The order of the list. Only a new shape changes it while it is open. */
  const [used] = useState(() => usedLifts(state));
  const [shape, setShape] = useState(() => shapeOf(draft.shapes[day.id]));
  /** Grows with every shape, which opens its shortlist from the top. */
  const [turn, setTurn] = useState(0);
  const shapedAt = useRef({ x: 0, y: 0, time: -Infinity });

  /** What a tap may take back: only what was picked since the list opened. */
  const fresh = useRef<Set<string>>(null!);
  fresh.current ??= new Set();

  /** Where Week was opened from. */
  const before = useRef<"lifts" | "day">("day");
  if (view !== "week") before.current = view;

  const quickHeight = () => quick.current?.offsetHeight ?? 0;

  // Another list or view: back to its own place, before it is painted.
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const top =
      view === "day"
        ? (dayTops.current.get(day.id) ?? 0)
        : Math.max(0, (tops.current.get(list) ?? TOP) + quickHeight());
    // What was there before can have been short, which locks the scroller.
    if (top) node.removeAttribute("data-fits");
    node.scrollTop = top;
    // In the list, a new day only changes the marks and what is above the rows.
  }, [view, list, turn, day.id, quickly]);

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
    const draft = now.current;
    const key = listOf(draft);
    const at = tops.current.get(key.startsWith("search:") ? "browse" : key);
    if (at !== undefined && Math.max(0, Math.round(at)) !== draft.scroll)
      commit(draft);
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
    else {
      tops.current.set(list, top > 0 ? top - quickHeight() : TOP);
      clearTimeout(resting.current);
      resting.current = setTimeout(rest, 200);
    }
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
    (id: string, { clientX, clientY, detail }: MouseEvent) => {
      const { x, y, time } = shapedAt.current;
      if (
        detail &&
        performance.now() - time < DOUBLE &&
        Math.abs(clientX - x) < SPOT &&
        Math.abs(clientY - y) < SPOT
      )
        return;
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

  /** Names the day. On an empty one it also opens the lifts that suit it. */
  const giveShape = (name: Shape, at?: { x: number; y: number }) => {
    const next = nameDay(now.current, day.id, name, true);
    setPanel(null);
    // A new name for a day that is built already is only a name.
    if (!quickly && day.slots.length) return commit(next);
    if (at) shapedAt.current = { ...at, time: performance.now() };
    tops.current.set("browse", TOP);
    setShape(name);
    setTurn((n) => n + 1);
    setVisit({ place: `lifts:${day.id}`, empty: true, named: true });
    commit({
      ...next,
      view: "lifts",
      filter: "browse",
      query: "",
      muscle: undefined,
    });
  };
  const copyFrom = (sourceId: string) => {
    dayTops.current.delete(day.id);
    setPanel(null);
    commit(copyDay(now.current, sourceId, day.id));
  };
  const pickDay = (id: string) => {
    if (id !== now.current.dayId) commit(openDay(now.current, id));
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
  const searching = lifts && filter === "search";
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
          data-quick={quickly || undefined}
          onScroll={scrolled}
          onMouseDown={keepTyping}
        >
          <div className="fl-column" ref={fitPane}>
            {quickly && (
              <div className="sb-quick-place" ref={quick}>
                <QuickName
                  copies={copies}
                  onShape={giveShape}
                  onMore={() => setPanel({ kind: "name" })}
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
          onShape={(name) => giveShape(name)}
          onName={(name) => {
            setPanel(null);
            commit(nameDay(now.current, day.id, name, false));
          }}
          onBack={panel.menu ? () => setPanel({ kind: "menu" }) : undefined}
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
