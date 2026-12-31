import {
  Activity,
  Component,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { afterFrame, atFrame } from "../ui/frame";
import { play, presentX, still } from "../ui/motion";
import { PaneContext, rehearse, type PaneId } from "../ui/pane";
import {
  glide,
  isBusy,
  isTaken,
  landing,
  resist,
  watchSwipe,
  watchZoom,
} from "../ui/swipe";
import { Context, type AppContext } from "./context";
import { OpenWorkout } from "./OpenWorkout";
import { here, overlayOpen, parseRoute, swipeTo } from "./route";

/** What one screen consists of. A new key is a new visit to it. */
export interface Card {
  key: string;
  pane: PaneId;
  node: ReactNode;
}

/** A screen that was opened from another one. It has no neighbours. */
const PUSHED = "pushed";

/**
 * One copy of a tab, for one visit. The next visit gets another, so nothing
 * that was open or half done is still there. It is drawn ahead, while nothing
 * else happens, from the log as it is then (`app`), and thrown away unseen if
 * the log or the day has changed since.
 */
interface Copy {
  visit: number;
  app: AppContext;
  day: string;
  ahead: boolean;
  /** Seen already, with this address. It can be pulled back for a moment. */
  spent?: string;
}
interface Copies {
  shown: string | null;
  page: string;
  of: Partial<Record<string, Copy>>;
}

/** After a change of screen, so that drawing ahead takes no frame from it. */
const LATER = 300;
/** Pressed for longer than this, or let go of elsewhere, it was no tap. */
const PRESSED = 700;
/** Settings tells how long ago the last backup was, in minutes. */
const MINUTE = 60_000;

let visits = 0;
const today = () => new Date().toDateString();
const copy = (app: AppContext, ahead: boolean): Copy => ({
  visit: ++visits,
  app,
  day: today(),
  ahead,
});
const isGood = (one: Copy | undefined, app: AppContext) =>
  one?.app === app && one.day === today();

/** Another tab is on screen now, or none. */
function turn(
  { shown: was, page: from, of }: Copies,
  shown: string | null,
  page: string,
  app: AppContext,
  swiped: boolean,
): Copies {
  if (was === shown) return { shown, page, of };
  const next = { ...of };
  if (was) {
    const { [was]: left } = next;
    // Swiped away, it is still in sight.
    if (swiped && left) next[was] = { ...left, app, spent: from };
    else delete next[was];
  }
  if (shown && !isGood(next[shown], app)) next[shown] = copy(app, false);
  return { shown, page, of: next };
}

/** Draws it again from this log. The view that was open on it stays open. */
function renew(now: Copies, tab: string, app: AppContext): Copies {
  const one = now.of[tab];
  if (tab === now.shown || isGood(one, app)) return now;
  const next = { ...copy(app, true), spent: one?.spent };
  return { ...now, of: { ...now.of, [tab]: next } };
}

/** Gives every other tab a copy that is up to date. */
function restock(
  now: Copies,
  tabs: readonly string[],
  app: AppContext,
): Copies {
  const due = tabs.filter(
    (tab) =>
      tab !== now.shown && (now.of[tab]?.spent || !isGood(now.of[tab], app)),
  );
  if (!due.length) return now;
  const of = { ...now.of };
  for (const tab of due) of[tab] = copy(app, true);
  return { ...now, of };
}

/** One that cannot be drawn ahead is nobody's problem until it is opened. */
class Unseen extends Component<
  { hidden: boolean; children: ReactNode },
  { error: unknown }
> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.hidden) return null;
    throw this.state.error;
  }
}

/**
 * While it is hidden, React draws a screen in its spare time and runs none of
 * its effects, so it asks for nothing, takes no focus and listens to nothing.
 * Its elements are kept out of the page as well, until someone comes.
 */
function Slot({
  host,
  hidden,
  app,
  card: {
    key,
    node,
    pane: { id, scope, ahead },
  },
}: {
  host: HTMLElement;
  hidden: boolean;
  app: AppContext;
  card: Card;
}) {
  const pane = useMemo(() => ({ id, scope, ahead }), [id, scope, ahead]);
  const { active } = app.state;
  return createPortal(
    <Activity mode={hidden ? "hidden" : "visible"}>
      <Unseen key={key} hidden={hidden}>
        <Context.Provider value={app}>
          {/* Today says it itself, with the way to discard it. */}
          {active && id !== "today" && <OpenWorkout session={active} />}
          <PaneContext.Provider value={pane}>{node}</PaneContext.Provider>
        </Context.Provider>
      </Unseen>
    </Activity>,
    host,
  );
}

/** Draws a tab again only when its copy, or what it shows, is another one. */
const Tab = memo(function Tab({
  host,
  hidden,
  name,
  page,
  copy: { visit, ahead },
  app,
  deal,
}: {
  host: HTMLElement;
  hidden: boolean;
  name: string;
  page: string;
  copy: Copy;
  app: AppContext;
  deal: (page: string, app: AppContext) => Card;
}) {
  const card = deal(page, app);
  return (
    <Slot
      host={host}
      hidden={hidden}
      app={app}
      card={{
        ...card,
        key: `${name}/${visit}/${card.key}`,
        pane: { ...card.pane, ahead },
      }}
    />
  );
});

/** Comes before the screens, so theirs is in the page before their effects. */
function Track({ shown, land }: { shown: string; land: Rail["land"] }) {
  const track = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => land(track.current!, shown), [land, shown]);
  return <div className="fl-track" ref={track} />;
}

/**
 * The tabs, side by side in the order of the bar. Only the one on screen is in
 * the page. A finger that goes sideways brings in the one beside it and moves
 * both, with nothing drawn anew. Letting go changes the screen at once, as a
 * tap on its tab does. What is left of the way is only shown.
 */
export function Deck({
  tabs,
  shown,
  page,
  app,
  mark,
  deal,
  pushed,
}: {
  tabs: readonly string[];
  /** The tab on screen, if it is one. */
  shown: string | null;
  page: string;
  app: AppContext;
  /** Shows in the bar which tab it is. */
  mark: RefObject<HTMLElement | null>;
  deal: (page: string, app: AppContext) => Card;
  /** Instead of a tab. */
  pushed: Card | null;
}) {
  const deck = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState<Copies>({ shown: null, page, of: {} });
  let copies = kept;
  if (shown !== kept.shown || page !== kept.page) {
    copies = turn(kept, shown, page, app, here().move === "swipe");
    setKept(copies);
  }

  // After the screens have landed, so until then it is the one before.
  const latest = useRef({ copies, app });
  useLayoutEffect(() => void (latest.current = { copies, app }));

  /** Goes up when the screens beside this one should be looked at again. */
  const [round, setRound] = useState(0);
  const [rail] = useState(() =>
    createRail({
      tabs,
      mark,
      pageOf(tab) {
        const { copies } = latest.current;
        const page = tab === copies.shown ? copies.page : copies.of[tab]?.spent;
        return page ?? tab;
      },
      paneOf: (page) => deal(page, latest.current.app).pane,
      isFresh(tab) {
        const { copies, app } = latest.current;
        return tab === copies.shown || isGood(copies.of[tab], app);
      },
      onRest: () => setRound((n) => n + 1),
      // Swiped before there was time. It is drawn as soon as can be.
      onMissing: (tab) => setKept((now) => renew(now, tab, latest.current.app)),
    }),
  );
  // The log can change while a finger holds the screen beside this one in sight.
  useLayoutEffect(() => rail.refresh(), [rail, app]);

  useEffect(() => {
    const later = () => {
      if (!rail.moving()) setKept((now) => restock(now, tabs, app));
    };
    let idle = 0;
    const timer = setTimeout(() => {
      if (typeof requestIdleCallback === "function")
        idle = requestIdleCallback(later, { timeout: 1000 });
      else later();
    }, LATER);
    return () => {
      clearTimeout(timer);
      if (idle) cancelIdleCallback(idle);
    };
  }, [rail, tabs, shown, app, round]);

  useEffect(() => {
    // Another day, and what was drawn before midnight speaks of the wrong one.
    const look = () =>
      document.visibilityState === "visible" && setRound((n) => n + 1);
    document.addEventListener("visibilitychange", look);
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible" || rail.moving()) return;
      setKept((now) =>
        now.shown === "settings"
          ? now
          : { ...now, of: { ...now.of, settings: undefined } },
      );
      setRound((n) => n + 1);
    }, MINUTE);
    return () => {
      document.removeEventListener("visibilitychange", look);
      clearInterval(timer);
    };
  }, [rail]);

  useEffect(() => {
    const node = deck.current!;
    const stops = [
      watchZoom(node),
      watchSwipe(node, rail.swipe),
      deafen(node, "[data-aside]"),
      watchPresses(node.parentElement!, rail.expect),
    ];
    return () => {
      for (const stop of stops) stop();
      rail.stop();
    };
  }, [rail]);

  return (
    <div className="fl-deck" ref={deck} data-swipes={shown ? "" : undefined}>
      <Track shown={shown ?? PUSHED} land={rail.land} />
      {tabs.map((tab) => {
        const one = copies.of[tab];
        const hidden = tab !== shown;
        return (
          one && (
            <Tab
              // Another copy takes the place of the last one at once, so what is
              // in a host is always the copy that is kept for it.
              key={`${tab}/${one.visit}`}
              host={rail.host(tab)}
              hidden={hidden}
              name={tab}
              page={hidden ? (one.spent ?? tab) : page}
              copy={one}
              app={hidden ? one.app : app}
              deal={deal}
            />
          )
        );
      })}
      {pushed && (
        <Slot
          key={PUSHED}
          host={rail.host(PUSHED)}
          hidden={false}
          app={app}
          card={pushed}
        />
      )}
    </div>
  );
}

/** What matches can be seen, but neither pressed nor focused by a tap. */
function deafen(node: HTMLElement, what: string) {
  const stop = (event: Event) => {
    if (!(event.target as Element).closest(what)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const types = ["mousedown", "click"];
  for (const type of types) node.addEventListener(type, stop, true);
  return () => {
    for (const type of types) node.removeEventListener(type, stop, true);
  };
}

/**
 * A mouse button down on a tab, or on Back, tells where it is about to lead.
 *
 * Not a finger. On an iPhone, Safari watches what appears from when a finger
 * goes down until just after it lets go, and takes a screen that shows up then
 * for a menu that opened under the finger: it sends no click, so the tap does
 * nothing. A heavy screen such as History is ready just about when a quick
 * tap ends, and its tab could not be tapped at all.
 */
function watchPresses(node: HTMLElement, expect: (tab: string) => void) {
  const down = ({ target, isPrimary, pointerType }: PointerEvent) => {
    if (!isPrimary || pointerType !== "mouse") return;
    if (!(target instanceof Element)) return;
    const link = target.closest<HTMLAnchorElement>(".fl-tabs a");
    if (link) expect(parseRoute(link.hash).page);
    else if (target.closest(".fl-back")) expect(here().from ?? "");
  };
  node.addEventListener("pointerdown", down, { passive: true });
  return () => node.removeEventListener("pointerdown", down);
}

type Rail = ReturnType<typeof createRail>;

/** Moves the screens. React puts something in them, and never moves them. */
function createRail({
  tabs,
  mark,
  pageOf,
  paneOf,
  isFresh,
  onRest,
  onMissing,
}: {
  tabs: readonly string[];
  mark: RefObject<HTMLElement | null>;
  /** What is open on this tab. History has two views. */
  pageOf: (tab: string) => string;
  paneOf: (page: string) => PaneId;
  /** Whether its copy tells what is in the log now. */
  isFresh: (tab: string) => boolean;
  onRest: () => void;
  onMissing: (tab: string) => void;
}) {
  const hosts = new Map<string, HTMLElement>();
  const host = (name: string) => {
    let node = hosts.get(name);
    if (!node) {
      node = document.createElement("div");
      node.className = "fl-host";
      hosts.set(name, node);
    }
    return node;
  };

  /** Not the bar of an open workout, which comes with it. */
  const screenOf = (name: string) =>
    host(name).querySelector<HTMLElement>(":scope > main");

  let track: HTMLElement | null = null;
  let shown = "";
  let width = 0;
  /**
   * Screens beside the one that is shown: 1 is the next, -1 the one before.
   * Two away is one that several quick swipes have not left behind yet.
   */
  const beside = new Map<number, string>();
  let dragging = false;
  let motions: (Animation | undefined)[] = [];
  /** Goes up when a move is taken over, so that its end means nothing. */
  let takeover = 0;
  /** Where the last drag began. A screen on its way can be caught. */
  let origin = 0;
  /** A swipe that is about to change the screen. */
  let leaving: { x: number; speed: number; step: number } | null = null;
  /** Beside this one, but still to be drawn. */
  const missing = new Set<string>();
  const arrivals = new MutationObserver(() => {
    for (const name of missing) if (reveal(name)) missing.delete(name);
  });
  /** In the page beside this one, but not in the layout yet. */
  const waiting = new Set<HTMLElement>();
  /** Goes up when what a press was about to lead to does not matter any more. */
  let presses = 0;

  const at = () => tabs.indexOf(shown);
  const along = (x: number) => `translate3d(${x}px, 0, 0)`;
  const markAt = (x: number) =>
    `translateX(${(at() - (width ? x / width : 0)) * 100}%)`;

  /** Shows it as it will be. React hides what is not open by its own style. */
  const reveal = (name: string, when = atFrame) => {
    const main = screenOf(name);
    // One from an earlier log can be from the log of someone else.
    if (!main || !isFresh(name)) return false;
    for (const part of host(name).children)
      (part as HTMLElement).style.removeProperty("display");
    const pane = paneOf(pageOf(name));
    when(() => {
      // Once it is the one that is open, it does this itself.
      if (name !== shown) rehearse(main, pane);
    });
    return true;
  };

  const put = (name: string, side: number) => {
    const node = host(name);
    node.style.left = side ? `${side * 100}%` : "";
    // For what reads the page, there is one screen at any time. Not `inert`, nor
    // a style that it hands down: both screens would be worked out again, all
    // of them, in the very frame in which the finger lets go.
    node.toggleAttribute("data-aside", !!side);
    if (side) node.setAttribute("aria-hidden", "true");
    else node.removeAttribute("aria-hidden");
    if (side) beside.set(side, name);
    if (node.parentNode !== track) track!.append(node);
  };

  const layOut = () => {
    for (const node of waiting) node.style.removeProperty("display");
    waiting.clear();
  };

  const request = (name: string) => {
    missing.add(name);
    arrivals.observe(host(name), { childList: true });
    onMissing(name);
  };

  const bring = (side: number) => {
    const name = tabs[at() + side];
    if (!name) return false;
    if (beside.get(side) === name) return true;
    // To lay out a whole screen and to draw it is more than one frame of work.
    // The first frame only shows that the screen follows the finger, and what
    // that uncovers is no more than the margin of the one beside it.
    const node = host(name);
    if (node.parentNode !== track) {
      node.style.display = "none";
      waiting.add(node);
      afterFrame(layOut);
    }
    put(name, side);
    if (!reveal(name, afterFrame)) request(name);
    return true;
  };

  const halt = () => {
    takeover++;
    for (const motion of motions) motion?.cancel();
    motions = [];
  };

  /** Everything where it belongs, and only what is shown in the page. */
  const rest = (keep?: string) => {
    halt();
    arrivals.disconnect();
    missing.clear();
    dragging = false;
    layOut();
    for (const name of beside.values()) if (name !== keep) host(name).remove();
    beside.clear();
    if (track) {
      track.style.transform = "";
      track.parentElement?.removeAttribute("data-moving");
    }
    if (mark.current) mark.current.style.transition = "";
  };

  const draw = (x: number) => {
    track!.style.transform = x ? along(x) : "";
    if (mark.current) mark.current.style.transform = markAt(x);
  };

  /** The rest of the way to the screen that is shown. */
  const settle = (x: number, speed: number) => {
    halt();
    const mine = takeover;
    const { time, curve } = glide(Math.abs(x), x > 0 ? -speed : speed, width);
    draw(0);
    const done = () => {
      if (mine !== takeover) return;
      rest();
      onRest();
    };
    if (Math.abs(x) < 0.5) return done();
    motions = [
      play(
        mark.current,
        [{ transform: markAt(x) }, { transform: markAt(0) }],
        time,
        curve,
      ),
      play(
        track,
        [{ transform: along(x) }, { transform: along(0) }],
        time,
        curve,
        { then: done },
      ),
    ];
    // Nothing is played while the app is out of sight.
    if (mine !== takeover) motions = [];
  };

  /** Runs in the commit that shows another screen, before its own effects. */
  const land = (node: HTMLElement, name: string) => {
    const going = leaving;
    leaving = null;
    presses++;
    const was = shown;
    track = node;
    // What is open is in the layout from the start, however soon it was let go.
    layOut();
    if (!going) {
      rest(name);
      shown = name;
      put(name, 0);
      // A drag that this broke off had taken the mark with it.
      if (mark.current && at() >= 0) mark.current.style.transform = markAt(0);
      for (const other of [...node.children])
        if (other !== host(name)) other.remove();
      return;
    }
    // The same picture, seen from the screen that it leads to.
    const others = [...beside].filter(([, other]) => other !== name);
    beside.clear();
    shown = name;
    put(name, 0);
    for (const [side, other] of others) put(other, side - going.step);
    put(was, -going.step);
    reveal(was);
    settle(going.x + going.step * width, going.speed);
  };

  /**
   * A finger is down on what leads to this tab. By the time it lets go the tab
   * is laid out, out of sight, and only has to be moved to its place. After the
   * frame that shows what is pressed, so that one is not late.
   */
  const expect = (name: string) => {
    const mine = ++presses;
    const idle = () =>
      mine === presses && !dragging && !motions.length && !beside.size;
    afterFrame(() => {
      // One that is not drawn yet is no slower than it would have been.
      if (!idle() || !track?.isConnected || !tabs.includes(name)) return;
      if (name === shown || !screenOf(name) || !isFresh(name)) return;
      put(name, at() < 0 ? 1 : tabs.indexOf(name) - at());
      reveal(name);
      setTimeout(() => {
        if (mine === presses && !dragging && !motions.length) rest();
      }, PRESSED);
    });
  };

  /** Where the finger has taken it. */
  const reach = (dx: number) => {
    const x = Math.max(-width, Math.min(width, origin + dx));
    if (!x) return 0;
    return bring(x < 0 ? 1 : -1) ? x : resist(x, width);
  };

  /** What a finger holds in sight is drawn again if the log is another one. */
  const refresh = () => {
    if (!dragging) return;
    for (const name of beside.values()) if (!isFresh(name)) request(name);
  };

  const swipe = {
    down: (target: Element) =>
      !!track?.isConnected && at() >= 0 && !isTaken(target, track),
    start() {
      if (!track?.isConnected || at() < 0) return false;
      if (overlayOpen() || isBusy()) return false;
      width = track.clientWidth;
      presses++;
      // Caught on its way, it goes on from right there.
      origin = motions.length ? presentX(track) : 0;
      halt();
      dragging = true;
      refresh();
      if (still()) return true;
      if (mark.current) mark.current.style.transition = "none";
      track.parentElement!.setAttribute("data-moving", "");
      draw(origin);
      return true;
    },
    move(dx: number) {
      if (dragging && !still()) draw(reach(dx));
    },
    end(dx: number, speed: number) {
      if (!dragging) return;
      dragging = false;
      // Without motion nothing has moved, but it counts just the same.
      const x = still() ? dx : reach(dx);
      const step = overlayOpen() ? 0 : landing(x, speed, width, dx);
      const next = tabs[at() + step];
      if (!step || !next) return still() ? rest() : settle(x, speed);
      if (still()) rest();
      else {
        bring(step);
        leaving = { x, speed, step };
      }
      flushSync(() => swipeTo(pageOf(next)));
      // Nothing came of it.
      if (leaving) {
        leaving = null;
        settle(x, 0);
      }
    },
    cancel() {
      if (!dragging) return;
      dragging = false;
      if (still()) rest();
      else settle(track ? presentX(track) : 0, 0);
    },
  };

  return {
    host,
    land,
    expect,
    refresh,
    swipe,
    stop: () => rest(),
    moving: () => dragging || motions.length > 0,
  };
}
