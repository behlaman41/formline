/**
 * Focus that moves by itself. WebKit does not focus a tapped button, so the
 * control behind a tap is noted here, and it draws a ring around whatever a
 * script focuses, which only helps someone who uses a keyboard.
 */
let control: { node: HTMLElement; at: number } | null = null;
let keyboard = false;

const CONTROLS = "button, a[href], summary, label, [role='button']";
const RECENT = 1000;

if (typeof document !== "undefined") {
  document.addEventListener(
    "click",
    ({ target }) => {
      const node = (target as Element | null)?.closest?.<HTMLElement>(CONTROLS);
      control = node ? { node, at: performance.now() } : null;
    },
    true,
  );
  document.addEventListener("pointerdown", () => (keyboard = false), true);
  document.addEventListener("keydown", () => (keyboard = true), true);
}

/** The control that led to what happens now, by touch or by keyboard. */
export function lastControl(): HTMLElement | null {
  if (control && performance.now() - control.at < RECENT) return control.node;
  const { activeElement } = document;
  return activeElement instanceof HTMLElement && activeElement !== document.body
    ? activeElement
    : null;
}

/** Returns focus without scrolling, and without a ring after a touch. */
export function focusQuietly(node: HTMLElement) {
  if (!keyboard) {
    node.setAttribute("data-quiet", "");
    const loud = () => {
      node.removeAttribute("data-quiet");
      node.removeEventListener("blur", loud);
      document.removeEventListener("keydown", loud, true);
    };
    node.addEventListener("blur", loud);
    document.addEventListener("keydown", loud, true);
  }
  node.focus({ preventScroll: true });
}
