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
import { play } from "./motion";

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

/** Changes the layout once. What is below then travels to its new place. */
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
  rows.forEach((row, i) => {
    const by = from[i] - to[i];
    if (Math.abs(by) < 0.5 || Math.min(from[i], to[i]) > innerHeight) return;
    play(
      row,
      [{ transform: `translateY(${by}px)` }, { transform: "none" }],
      160,
      "--e-move",
    );
  });
}

/** Scrolls at once. What is on the scroller then travels to its new place. */
function glide(pane: HTMLElement, top: number) {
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
 * An Undo below the fold helps nobody. Scrolls only as far as it takes, and
 * returns the way back, for when it is used.
 */
function reveal(line: HTMLElement): (() => void) | undefined {
  const pane = line.closest<HTMLElement>(PANE);
  if (!pane) return;
  const hidden =
    line.getBoundingClientRect().bottom +
    8 -
    pane.getBoundingClientRect().bottom;
  if (hidden <= 0) return;
  const was = pane.scrollTop;
  glide(pane, was + hidden);
  const top = pane.scrollTop;
  return () => {
    // Whoever scrolled since then chose this place.
    if (Math.abs(pane.scrollTop - top) <= 1) glide(pane, was);
  };
}

let down = false;
if (typeof document !== "undefined") {
  const passive = { capture: true, passive: true };
  document.addEventListener("pointerdown", () => (down = true), passive);
  for (const type of ["pointerup", "pointercancel"])
    document.addEventListener(type, () => (down = false), passive);
}

interface LineProps {
  /** It took the place of something that is gone, so nothing makes room. */
  vacated?: boolean;
  /** Selects what gets focus after Undo, when what led here is not there. */
  returnTo?: string;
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
  className = "",
  host,
}: LineProps & {
  message: Message | null;
  host?: RefObject<HTMLDivElement | null>;
}) {
  const own = useRef<HTMLDivElement>(null);
  const root = host ?? own;
  const box = useRef<HTMLDivElement>(null);
  const caller = useRef<Element | null>(null);
  const undoing = useRef(false);
  /** Takes back what it scrolled to be seen. */
  const unscroll = useRef<() => void>(undefined);
  /** Stays for the moment it takes to go. */
  const [shown, setShown] = useState(message);
  if (message && message !== shown) setShown(message);
  const going = !message && !!shown;
  const there = !!shown;

  // Once per appearance. A new text in the same line just replaces the old.
  useLayoutEffect(() => {
    if (!there) return;
    const line = root.current!;
    const inside = box.current!;
    unscroll.current = undefined;
    // Someone came back to it. The screen is as they left it.
    if (host && performance.now() - since > 1_000) return;
    if (!vacated) {
      inside.style.display = "none";
      reflow(line, () => (inside.style.display = ""));
    }
    unscroll.current = reveal(line);
    // What is below passes over it first.
    play(
      inside,
      [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }],
      180,
      "linear",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [there]);

  useLayoutEffect(() => {
    if (!going) return;
    const undone = undoing.current;
    let current = true;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const collapse = () => {
      if (!current) return;
      // Nothing moves while a finger is on the screen.
      if (down) wait = setTimeout(collapse, 100);
      else {
        reflow(root.current!, () => {
          // Together, so what is below it hardly moves.
          if (undone) unscroll.current?.();
          box.current!.style.display = "none";
        });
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

  // The row that comes back can take its place at once. By then it is there.
  useLayoutEffect(
    () => () => {
      if (undoing.current && unscroll.current) queueMicrotask(unscroll.current);
    },
    [],
  );

  // Focus never gets lost: not with the row that went, nor with Undo.
  useLayoutEffect(() => {
    const { activeElement } = document;
    const undone = undoing.current;
    undoing.current = false;
    // Its time can run out while the keys are on Undo.
    const leaving = !message && !!box.current?.contains(activeElement);
    if (activeElement && activeElement !== document.body && !leaving) return;
    if (undone || leaving) {
      const was = caller.current;
      const next =
        (returnTo && document.querySelector<HTMLElement>(returnTo)) ||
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
