/**
 * A tap belongs to the screen it began on. Whatever replaces the screen, or
 * goes on top of it, calls `coverTap`, so the second half of a double tap
 * cannot press what has just appeared under the finger.
 *
 * A clear element takes it, in that one spot. Taps elsewhere count at once.
 */

/** As long as phones wait for the second tap of a double tap. */
const DOUBLE = 300;
/** As long as a slow hand takes for one. For a screen that puts something under
    the finger that cannot be taken back. Nobody reads and answers that soon. */
export const SLOW = 500;
/** A screen that came late, after saving. Nobody reacts to it sooner. */
const UNSEEN = 150;
/** After this long a new screen has nothing to do with the last tap. */
const RELATED = 1000;

let last = { x: 0, y: 0, time: -Infinity };
let spot: HTMLElement | undefined;
let down = false;
/** The finger went down on something that is not there any more. */
let stale = false;

if (typeof window !== "undefined") {
  const up = () => (down = false);
  addEventListener(
    "pointerdown",
    ({ target }) => {
      down = true;
      stale = !!spot && target === spot;
    },
    true,
  );
  addEventListener("pointercancel", up, true);
  addEventListener(
    "pointerup",
    ({ clientX: x, clientY: y }) => {
      up();
      last = { x, y, time: performance.now() };
    },
    true,
  );
  addEventListener(
    "click",
    (event) => {
      // A key or a script presses without a finger.
      if (!stale || !event.detail || event.target === spot) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
}

/** Call it in the commit that shows something new. */
export function coverTap(wait = DOUBLE) {
  if (down) stale = true;
  spot?.remove();
  spot = undefined;
  const { x, y, time } = last;
  if (performance.now() - time > RELATED) return;
  const node = document.createElement("div");
  node.className = "ui-tapped";
  node.setAttribute("aria-hidden", "true");
  node.setAttribute("popover", "manual");
  node.style.left = `${x}px`;
  node.style.top = `${y}px`;
  node.addEventListener("mousedown", (event) => event.preventDefault());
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
        if (spot === node) spot = undefined;
      },
      Math.max(time + wait - now, UNSEEN),
    );
  });
}
