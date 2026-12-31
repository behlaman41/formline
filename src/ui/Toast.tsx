import { useLayoutEffect, useRef, useState } from "react";
import { lastControl } from "./focus";
import {
  holding,
  publish,
  useExpiry,
  usePlaceOf,
  type Message,
} from "./InlineStatus";
import { play } from "./motion";

const GAP = 8;

/** The bars at the bottom of a screen. The highest visible one counts. */
const SHELVES = ".fl-footer, .fs-foot, .wk-editor, .fl-open, .fl-tabs";

const PANES = ".fl-scroll, .fs-scroll, .ui-stage > .fl-alone";
const CONTROLS = "button, a[href], summary, input, select, textarea";

/** Not on a screen that is being swiped away. */
const visible = (node: Element) =>
  node.getClientRects().length > 0 && !node.closest("[data-aside]");

/**
 * How many controls a message between `top` and `bottom` would keep from being
 * used: the one just used, and any that scrolling cannot bring out from under it.
 */
function obstructed(
  pane: HTMLElement,
  top: number,
  bottom: number,
  above: boolean,
) {
  // After a sheet it is the row the sheet came from.
  const used = [lastControl(), document.activeElement];
  const room = above
    ? pane.scrollTop
    : pane.scrollHeight - pane.clientHeight - pane.scrollTop;
  return [...pane.querySelectorAll(CONTROLS)].filter((control) => {
    const box = control.getBoundingClientRect();
    if (!box.height || box.bottom <= top || box.top >= bottom) return false;
    if (used.includes(control) || control.closest(".fl-pinned")) return true;
    return (above ? bottom - box.top : box.bottom - top) > room;
  }).length;
}

/**
 * Puts the message right above the bar at the bottom of this screen, or at the
 * top of the screen while it would be in the way there.
 */
function place(host: HTMLElement) {
  const box = host.querySelector<HTMLElement>(".fl-toast");
  if (!box) return;
  const edge = [...document.querySelectorAll(SHELVES)]
    .filter(visible)
    .map((node) => node.getBoundingClientRect())
    // On a wide screen the tabs, and the set editor, are at the side.
    .filter(({ top, width }) => top > innerHeight / 3 && width > innerWidth / 2)
    .reduce((top, { top: next }) => Math.min(top, next), innerHeight);
  const view = window.visualViewport;
  const keyboard = view
    ? Math.max(0, innerHeight - view.height - view.offsetTop)
    : 0;
  const under = Math.max(innerHeight - edge, keyboard) + GAP;
  const pane = [...document.querySelectorAll<HTMLElement>(PANES)].find(visible);
  if (pane) {
    const high = pane.getBoundingClientRect().top + GAP;
    const low = innerHeight - under - box.offsetHeight;
    const below = obstructed(pane, low, low + box.offsetHeight, false);
    if (
      below &&
      obstructed(pane, high, high + box.offsetHeight, true) < below
    ) {
      // Not over the name of the screen, if there is room right under it.
      const name = [...pane.querySelectorAll("h1")].find(visible);
      const { top = 0, bottom = 0 } = name?.getBoundingClientRect() ?? {};
      const next = bottom + GAP;
      const lower =
        bottom > high &&
        top < high + box.offsetHeight &&
        obstructed(pane, next, next + box.offsetHeight, true) < below;
      host.style.bottom = "auto";
      host.style.top = `${lower ? next : high}px`;
      return;
    }
  }
  host.style.top = "auto";
  host.style.bottom = `${under}px`;
}

/**
 * The app's one message at a time. It is said where the change happened when
 * the screen has a place for that, and floats above the bottom bar otherwise.
 */
export function Toast({
  message: current,
  screen,
  held,
  onDone,
}: {
  message: Message | null;
  /** Changes with the screen, so the message finds its new bar. */
  screen: string;
  /** Something is in front of it. Its time waits as well. */
  held: boolean;
  onDone: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const spot = usePlaceOf(current?.at);
  /** Once said in its place it stays there, and never follows to a screen. */
  const [placed, setPlaced] = useState<Message | null>(null);
  if (current && spot && placed !== current) setPlaced(current);
  const message = spot || placed === current ? null : current;
  useLayoutEffect(() => publish(current), [current]);
  useExpiry(current, held && !spot?.closest("dialog[open]"), onDone);
  /** Stays for the moment it takes to fade. */
  const [shown, setShown] = useState(message);
  if (message && message !== shown) setShown(message);
  const going = !message && !!shown;

  useLayoutEffect(() => {
    if (!message) return;
    const motion = play(
      host.current!.firstElementChild,
      [
        { transform: "translateY(6px)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      140,
      "--e-enter",
    );
    return () => motion?.cancel();
  }, [message]);

  useLayoutEffect(() => {
    if (!going) return;
    let current = true;
    const motion = play(
      host.current!.firstElementChild,
      [{ opacity: 1 }, { opacity: 0 }],
      100,
      "--e-exit",
      { hold: true, then: () => current && setShown(null) },
    );
    return () => {
      current = false;
      motion?.cancel();
    };
  }, [going]);

  useLayoutEffect(() => {
    const node = host.current!;
    place(node);
    if (!shown) return;
    const again = () => place(node);
    addEventListener("resize", again);
    window.visualViewport?.addEventListener("resize", again);
    // The bar itself can grow, as when the rest timer starts.
    const watch = new ResizeObserver(again);
    for (const bar of document.querySelectorAll(SHELVES)) watch.observe(bar);
    // Scrolled to the end, the last control may be under it. Looked at once
    // the screen is still, so the message never moves along with a finger.
    let still = 0;
    const scrolled = () => {
      clearTimeout(still);
      still = window.setTimeout(again, 120);
    };
    const panes = [...document.querySelectorAll(PANES)];
    for (const pane of panes)
      pane.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      clearTimeout(still);
      for (const pane of panes) pane.removeEventListener("scroll", scrolled);
      removeEventListener("resize", again);
      window.visualViewport?.removeEventListener("resize", again);
      watch.disconnect();
    };
  }, [shown, screen, held]);

  return (
    <div
      ref={host}
      className="fl-toasts"
      role="status"
      data-held={held || undefined}
      {...holding}
    >
      {shown && (
        <div className="fl-toast" inert={going}>
          <span>{shown.text}</span>
          {shown.undo && (
            <button type="button" onClick={shown.undo}>
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
