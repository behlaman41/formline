import { Check } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { focusQuietly } from "./focus";
import { inPace } from "./frame";
import { sheetLeaves } from "./Modal";
import { play, presentY, still } from "./motion";
import { layOutNow } from "./pane";

export interface Message {
  text: string;
  undo?: () => void;
  /** Where the change happened, as a screen names it with `StatusAt`. */
  at?: string;
}

const PASSIVE = 6_000;
const UNDO = 10_000;

/* What the app has to say right now, and the places that can say it. */

let current: Message | null = null;
let since = 0;
const places = new Map<string, HTMLElement[]>();
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((watcher) => watcher());
const subscribe = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
const placeOf = (at?: string) => (at ? places.get(at)?.at(-1) : undefined);

/** For the app's message only. A screen never calls this. */
export function publish(next: Message | null) {
  current = next;
  since = performance.now();
  tell();
}
export const usePlaceOf = (at?: string) =>
  useSyncExternalStore(subscribe, () => placeOf(at));

/**
 * The place of the change that can be undone right now, if it named one. For a
 * list that must keep a line where something is no longer.
 */
export const useStatusPlace = () =>
  useSyncExternalStore(subscribe, () => current?.at ?? null);

/* Time. It waits while someone holds the message or has the keys on it. */

let held = false;
const hold = (next: boolean) => {
  if (held === next) return;
  held = next;
  tell();
};
export const holding = {
  onPointerDown: () => hold(true),
  onPointerUp: () => hold(false),
  onPointerCancel: () => hold(false),
  onPointerLeave: () => hold(false),
  // Focus that a script moved here after a touch is nobody reading.
  onFocus: ({ target }: { target: EventTarget }) =>
    hold(!(target as Element).hasAttribute("data-quiet")),
  onBlur: () => hold(false),
};

/** Takes a message away once there was time to read it and to act on it. */
export function useExpiry(
  message: Message | null,
  waits: boolean,
  onDone: () => void,
) {
  const touched = useSyncExternalStore(subscribe, () => held);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const look = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  const left = useRef(0);
  const text = message?.text;
  const lasting = !!message?.undo;
  useEffect(() => {
    left.current = lasting ? UNDO : PASSIVE;
    // A button that goes away with its message reports no blur.
    hold(false);
  }, [message, text, lasting]);
  const done = useRef(onDone);
  done.current = onDone;
  const waiting = waits || touched || hidden;
  const showing = !!message;
  useEffect(() => {
    if (!showing || waiting) return;
    const since = Date.now();
    const timer = setTimeout(() => done.current(), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(1_000, left.current - (Date.now() - since));
    };
  }, [message, showing, waiting]);
}

/* The line itself. */

/** How long what is below takes to make room, and the line to be uncovered. */
const TRAVEL = 160;
const PANE = "[data-pane], .ui-panel-body, .fs-scroll";

/** Everything below it on the same scroller, which moves when it goes. */
function below(line: Element): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (
    let node: Element | null = line;
    node && !node.matches(PANE);
    node = node.parentElement
  )
    for (let next = node.nextElementSibling; next;) {
      if (next instanceof HTMLElement) found.push(next);
      next = next.nextElementSibling;
    }
  return found;
}

/** Whether a sheet covers it, open or on its way out. */
const covered = (line: Element) =>
  (sheetLeaves() || !!document.querySelector("dialog[open]")) &&
  !line.closest("dialog");

/**
 * Changes the layout once. What is below then travels to its new place.
 * Returns where that is and how far it has to go, unless nothing travels.
 */
function reflow(line: HTMLElement, change: () => void) {
  const pane = line.closest<HTMLElement>(PANE);
  const edge = pane?.getBoundingClientRect().top ?? 0;
  const passed = line.getBoundingClientRect().bottom <= edge;
  const rows = below(line);
  const from = rows.map((row) => row.getBoundingClientRect().top);
  change();
  const to = rows.map((row) => row.getBoundingClientRect().top);
  if (passed && pane && rows.length) {
    // It is above what someone reads, which must not move.
    pane.scrollTop += to[0] - from[0];
    return;
  }
  if (!rows.length || still()) return;
  rows.forEach((row, i) => {
    const by = from[i] - to[i];
    if (Math.abs(by) < 0.5 || Math.min(from[i], to[i]) > innerHeight) return;
    play(
      row,
      [{ transform: `translateY(${by}px)` }, { transform: "none" }],
      TRAVEL,
      "--e-move",
    );
  });
  return { top: to[0], by: from[0] - to[0] };
}

/** Where a pane was before a line below the fold moved it, and where to. */
interface Moved {
  pane: HTMLElement;
  from: number;
  to: number;
}

function scrollTo(pane: HTMLElement, top: number) {
  const was = pane.scrollTop;
  pane.scrollTop = top;
  play(
    pane.firstElementChild,
    [
      { transform: `translateY(${pane.scrollTop - was}px)` },
      { transform: "none" },
    ],
    160,
    "--e-move",
  );
}

/**
 * An Undo below the fold, or behind what stays above the rows, helps nobody.
 * Scrolls only as far as it takes.
 */
function reveal(line: HTMLElement, before: Moved | null): Moved | null {
  const pane = line.closest<HTMLElement>(PANE);
  if (!pane) return before;
  // Where it will be at rest: the pane can still be on its way from before.
  const moving = pane.firstElementChild ? presentY(pane.firstElementChild) : 0;
  const { top, bottom } = line.getBoundingClientRect();
  const below = bottom - moving + 8 - pane.getBoundingClientRect().bottom;
  // It moves along with the rows until it sticks, and so does its lower edge.
  const cover = pane.querySelector("[data-cover]")?.getBoundingClientRect();
  const above = cover ? cover.bottom - top : 0;
  // WebKit scrolls by whole pixels, and a second write for the pixel that is
  // left over takes it back to where it was.
  if (below <= 1 && above <= 0) return before;
  const from = pane.scrollTop;
  scrollTo(pane, from + (above > 0 ? -Math.ceil(above) : Math.ceil(below)));
  const to = pane.scrollTop;
  // A fraction of a pixel that is left over is no move.
  if (Math.abs(to - from) < 1) return before;
  // A step further on the same way still leads back to its start.
  const further = before && Math.abs(before.to - from) < 1;
  return { pane, from: further ? before.from : from, to };
}

/** Whether it is still where that left it. Someone who scrolled stays there. */
const untouched = ({ pane, to }: Moved) => Math.abs(pane.scrollTop - to) <= 1;

let down = false;
if (typeof document !== "undefined") {
  const passive = { capture: true, passive: true };
  document.addEventListener("pointerdown", () => (down = true), passive);
  for (const type of ["pointerup", "pointercancel"])
    document.addEventListener(type, () => (down = false), passive);
}

/** Not in a fold that is closed, where the focus would get lost. */
export const canFocus = (node: HTMLElement | null | undefined) =>
  !!node && (node.checkVisibility?.() ?? node.offsetParent !== null);

interface LineProps {
  /** It took the place of something that is gone, so nothing makes room. */
  vacated?: boolean;
  /** Selects what gets focus after Undo, when what led here is not there. */
  returnTo?: string;
  /** How far its pane was scrolled right before the change. A list that got
      shorter can no longer stay there, and Undo leads back to it. The first
      message after that takes it. */
  before?: RefObject<number | null>;
  className?: string;
}

/**
 * Says what changed, in the row it changed or the place that row left, with
 * Undo beside it. In the flow of the screen, so it covers nothing.
 */
function Line({
  message,
  vacated = false,
  returnTo,
  before,
  className = "",
  host,
}: LineProps & {
  message: Message | null;
  host?: RefObject<HTMLDivElement | null>;
}) {
  const own = useRef<HTMLDivElement>(null);
  const root = host ?? own;
  const box = useRef<HTMLDivElement>(null);
  const wash = useRef<HTMLElement>(null);
  const caller = useRef<Element | null>(null);
  const undoing = useRef(false);
  const moved = useRef<Moved | null>(null);
  /** Stays for the moment it takes to go. */
  const [shown, setShown] = useState(message);
  if (message && message !== shown) setShown(message);
  const going = !message && !!shown;
  const there = !!shown;

  // Once per appearance. A new text in the same line just replaces the old.
  useLayoutEffect(() => {
    if (!there) return;
    layOutNow();
    const line = root.current!;
    const inside = box.current!;
    // Someone came back to it. The screen is as they left it.
    if (host && performance.now() - since > 1_000) return;
    // The words are there at once. Only the colour behind them arrives.
    play(wash.current, [{ opacity: 0 }, { opacity: 1 }], TRAVEL, "--e-out");
    if (vacated) return;
    // Behind a sheet nobody sees rows make room, and working that out would
    // take the frame in which the sheet answers.
    if (covered(line)) return;
    inside.style.display = "none";
    const next = reflow(line, () => (inside.style.display = ""));
    if (!next || next.by >= 0) return;
    // Uncovered by the edge of what makes room, so the two never overlap.
    const gap = next.top - inside.getBoundingClientRect().bottom;
    play(
      inside,
      [
        { clipPath: `inset(0 0 ${-next.by - gap}px)` },
        { clipPath: `inset(0 0 ${-gap}px)` },
      ],
      TRAVEL,
      "--e-move",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [there]);

  // Each new way back is brought into view, also in a line that is there still.
  const seen = useRef(false);
  useLayoutEffect(() => {
    const first = !seen.current;
    seen.current = !!message;
    if (!message || !(first || message.undo)) return;
    if (host && performance.now() - since > 1_000) return;
    const from = before?.current ?? null;
    if (before) before.current = null;
    const look = () => {
      moved.current = reveal(root.current!, moved.current);
      const pane = root.current!.closest<HTMLElement>(PANE);
      if (from !== null && pane && Math.abs(pane.scrollTop - from) >= 1)
        moved.current = { pane, from, to: pane.scrollTop };
    };
    // Behind a sheet the next frame is soon enough: nothing is drawn before it.
    if (!covered(root.current!)) look();
    // A sheet that comes back to this view scrolls to its old place first.
    const frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message]);

  // An answer that takes its place is there already. Both would be one too many.
  const beside = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const was = beside.current;
    beside.current = root.current!.previousElementSibling;
    if (going && vacated && beside.current && beside.current !== was)
      setShown(null);
  });

  useLayoutEffect(() => {
    if (!going) return;
    let current = true;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const collapse = () => {
      if (!current) return;
      // Nothing moves while a finger is on the screen.
      if (down) wait = setTimeout(collapse, 100);
      else {
        reflow(root.current!, () => (box.current!.style.display = "none"));
        setShown(null);
      }
    };
    const motion = play(
      box.current,
      [{ opacity: 1 }, { opacity: 0 }],
      100,
      "--e-exit",
      { hold: true, then: collapse },
    );
    return () => {
      current = false;
      clearTimeout(wait);
      motion?.cancel();
    };
  }, [going]);

  // The row that comes back can take the place of this line at once. The line
  // is gone before its message is, so it looks here. By then the row is there.
  useLayoutEffect(
    () => () => {
      const back = undoing.current && moved.current;
      if (back) queueMicrotask(() => scrollTo(back.pane, back.from));
    },
    [],
  );

  // Focus never gets lost: not with the row that went, nor with Undo.
  useLayoutEffect(() => {
    const { activeElement } = document;
    const undone = undoing.current;
    undoing.current = false;
    // All is as it was, so the row that was tapped is back where it was too.
    if (undone && moved.current)
      scrollTo(moved.current.pane, moved.current.from);
    // Another message, or none, is not what the screen moved for.
    if (undone || !message?.undo) moved.current = null;
    // Its time can run out while the keys are on Undo.
    const leaving = !message && !!box.current?.contains(activeElement);
    if (activeElement && activeElement !== document.body && !leaving) return;
    // A sheet that goes in a frame of its own returns the focus in the next.
    if (!undone && !leaving && inPace() && sheetLeaves()) return;
    if (undone || leaving) {
      const was = caller.current;
      const back = returnTo
        ? document.querySelector<HTMLElement>(returnTo)
        : null;
      const next =
        (canFocus(back) ? back : null) ||
        (was?.isConnected && was !== document.body
          ? (was as HTMLElement)
          : null) ||
        document.querySelector<HTMLElement>(
          "dialog[open] h2[tabindex], main h1[tabindex]",
        );
      if (next) focusQuietly(next);
    } else if (message?.undo) {
      const undo = box.current?.querySelector("button");
      if (undo) focusQuietly(undo);
    }
  }, [message, returnTo]);

  // A screen reader only speaks of what is put into a region it knows.
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setTurn((n) => n + 1));
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      ref={root}
      className={`ui-status-place ${className}`}
      role="status"
      data-status
      {...holding}
    >
      {shown && (
        <div className="ui-status" ref={box} inert={going}>
          <i ref={wash} aria-hidden />
          <Check size={16} strokeWidth={2.5} aria-hidden />
          <span key={turn && "said"}>{shown.text}</span>
          {shown.undo && (
            <button
              type="button"
              onFocus={({ relatedTarget }) => {
                if (relatedTarget) caller.current = relatedTarget;
              }}
              // WebKit takes focus away without giving it to the button.
              onPointerDown={({ currentTarget }) => {
                const { activeElement } = document;
                if (activeElement !== currentTarget)
                  caller.current = activeElement;
              }}
              onClick={({ currentTarget }) => {
                undoing.current = true;
                // Asked now: the change itself can shift what is on screen.
                if (moved.current && !untouched(moved.current))
                  moved.current = null;
                currentTarget.blur();
                shown.undo!();
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** For a change that the screen itself keeps, such as in an unsaved plan. */
export function InlineStatus({
  message,
  onDone,
  ...line
}: LineProps & {
  /** Render this all the time, and without a message while there is none. */
  message: Message | null;
  onDone: () => void;
}) {
  useExpiry(message, false, onDone);
  return <Line message={message} {...line} />;
}

/** For a change made with `act`. It speaks of the one that names this place. */
export function StatusAt({ at, ...line }: LineProps & { at: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = host.current!;
    places.set(at, [...(places.get(at) ?? []), node]);
    tell();
    return () => {
      const rest = places.get(at)!.filter((other) => other !== node);
      if (rest.length) places.set(at, rest);
      else places.delete(at);
      tell();
    };
  }, [at]);
  const message = useSyncExternalStore(subscribe, () =>
    current?.at === at && placeOf(at) === host.current ? current : null,
  );
  return <Line message={message} host={host} {...line} />;
}
