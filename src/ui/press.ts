/**
 * Marks what a finger, mouse or key is holding down, so press.css can tint it.
 * `:active` alone is late on touch screens and stays on after the finger pans
 * away. This never handles the action itself: the native click still does.
 */
const TAPPABLE =
  'button, summary, a[href], [data-press], label:has(> input:is([type="radio"], [type="checkbox"]))';
/** A finger that travels further than this is scrolling, not pressing. */
const PAN = 10;

const isOff = (el: Element) =>
  el.matches(
    ':disabled, [aria-disabled="true"], :has(> input:is([type="radio"], [type="checkbox"]):disabled)',
  );

export function watchPress() {
  let held: Element | null = null;
  let painted = true;
  /** Let go of because the finger moved, although it may still be a tap. */
  let drifted: Element | null = null;
  let start = { x: 0, y: 0, mouse: false, box: new DOMRect() };

  const press = (el: Element) => {
    held = el;
    painted = false;
    el.setAttribute("data-pressed", "");
    // Two callbacks later the tint has been on screen for a frame.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (held === el) painted = true;
        else el.removeAttribute("data-pressed");
      }),
    );
  };
  const release = () => {
    // A tap shorter than a frame keeps its tint until it has been seen.
    if (painted) held?.removeAttribute("data-pressed");
    held = null;
  };

  const passive = { capture: true, passive: true } as const;
  addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary) return release();
      document.documentElement.dataset.input = "pointer";
      release();
      drifted = null;
      const el =
        event.target instanceof Element ? event.target.closest(TAPPABLE) : null;
      if (event.button !== 0 || !el || isOff(el)) return;
      start = {
        x: event.clientX,
        y: event.clientY,
        mouse: event.pointerType === "mouse",
        box: el.getBoundingClientRect(),
      };
      press(el);
    },
    passive,
  );
  addEventListener(
    "pointermove",
    (event) => {
      if (!held || !event.isPrimary) return;
      const { clientX: x, clientY: y } = event;
      const { box } = start;
      const away =
        x < box.left || x > box.right || y < box.top || y > box.bottom;
      if (
        away ||
        (!start.mouse && Math.hypot(x - start.x, y - start.y) > PAN)
      ) {
        drifted = away ? null : held;
        release();
      }
    },
    passive,
  );
  addEventListener("pointerup", release, passive);
  addEventListener(
    "pointercancel",
    () => {
      drifted = null;
      release();
    },
    passive,
  );
  addEventListener("blur", release);
  document.addEventListener("visibilitychange", release);

  // Browsers let a finger drift a little further before they give up on a tap.
  // Whatever still counts is shown, so nothing ever happens without a tint.
  addEventListener(
    "click",
    ({ target, detail }) => {
      if (!detail || !drifted || !(target instanceof Element)) return;
      const el = target.closest(TAPPABLE);
      if (el !== drifted || isOff(el)) return;
      press(el);
      release();
    },
    passive,
  );
  // A key that is held down would press a button again and again.
  addEventListener(
    "keydown",
    (event) => {
      const { target } = event;
      if (
        event.repeat &&
        event.key === "Enter" &&
        target instanceof Element &&
        target.matches("button, summary, a[href]")
      )
        event.preventDefault();
    },
    true,
  );

  addEventListener(
    "keydown",
    (event) => {
      document.documentElement.dataset.input = "keys";
      if (event.repeat || (event.key !== " " && event.key !== "Enter")) return;
      const { target } = event;
      if (!(target instanceof Element)) return;
      // Enter submits from a radio or a checkbox. Only Space presses it.
      if (target.matches("input") && event.key === "Enter") return;
      const el = target.closest(TAPPABLE);
      release();
      if (el && !isOff(el)) press(el);
    },
    passive,
  );
  addEventListener("keyup", release, passive);
}
