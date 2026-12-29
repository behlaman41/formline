/**
 * A tap belongs to the screen it began on. Whatever replaces the screen, or
 * goes on top of it, calls `coverTap`, so the second half of a double tap
 * cannot press what has just appeared under the finger.
 *
 * A clear element takes it, in that one spot. Taps elsewhere count at once.
 *
 * A busy phone handles a tap long after it was made, when the new screen is
 * there and the clear element may be gone. What counts is when the finger went
 * down, which the event itself knows.
 */

/** As long as phones wait for the second tap of a double tap. */
const DOUBLE = 300;
/** A screen that came late, after saving. Nobody reacts to it sooner. */
const UNSEEN = 150;
/** After this long a new screen has nothing to do with the last tap. */
const RELATED = 1000;
/** No tap waits this long. The event has the time wrong. */
const LATE = 10_000;
/** Half the size of .ui-tapped. */
const REACH = 24;

let last = { x: 0, y: 0, time: -Infinity };
let spot: HTMLElement | undefined;
/** Where the last clear element was, and when it went. */
let past = { x: 0, y: 0, gone: -Infinity };
/** When the newest screen replaced the one before it. */
let shown = -Infinity;
/** When the finger went down, until its click has come. */
let pressed = Infinity;
/** It went down on the clear element, or where that was at the time. */
let caught = false;

/** When it happened, which can be long before it is handled. */
function timeOf({ timeStamp }: Event) {
  const now = performance.now();
  return timeStamp > 0 && now - timeStamp < LATE
    ? Math.min(timeStamp, now)
    : now;
}

if (typeof window !== "undefined") {
  addEventListener(
    "pointerdown",
    (event) => {
      pressed = timeOf(event);
      caught =
        (!!spot && event.target === spot) ||
        (pressed < past.gone &&
          Math.abs(event.clientX - past.x) <= REACH &&
          Math.abs(event.clientY - past.y) <= REACH);
    },
    true,
  );
  addEventListener("pointercancel", () => (pressed = Infinity), true);
  addEventListener(
    "pointerup",
    ({ clientX: x, clientY: y }) => {
      last = { x, y, time: performance.now() };
    },
    true,
  );
  addEventListener(
    "click",
    (event) => {
      // A key or a script presses without a finger.
      if (!event.detail) return;
      const stale = caught || pressed <= shown;
      pressed = Infinity;
      caught = false;
      if (!stale || event.target === spot) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
}

/** Call it in the commit that shows something new. */
export function coverTap() {
  shown = performance.now();
  spot?.remove();
  spot = undefined;
  const { x, y, time } = last;
  if (shown - time > RELATED) return;
  const node = document.createElement("div");
  node.className = "ui-tapped";
  node.setAttribute("aria-hidden", "true");
  node.setAttribute("popover", "manual");
  node.style.left = `${x}px`;
  node.style.top = `${y}px`;
  // Everything outside an open dialog is inert, and so would this be.
  const open = document.querySelectorAll("dialog[open]");
  (open[open.length - 1] ?? document.body).append(node);
  node.showPopover?.();
  spot = node;
  // Counted from when it can be seen, however long it took to draw.
  requestAnimationFrame(() => {
    const now = performance.now();
    setTimeout(
      () => {
        node.remove();
        if (spot !== node) return;
        spot = undefined;
        past = { x, y, gone: performance.now() };
      },
      Math.max(time + DOUBLE - now, UNSEEN),
    );
  });
}
