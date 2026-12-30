/**
 * A finger that moves sideways. This only tells what the finger does, and
 * leaves every other gesture alone: which way it goes is decided once, from its
 * first few pixels, and a finger that goes any other way is never looked at
 * again. What moves along with it is in `app/Deck.tsx`.
 */

/** The phone's own swipe for Back starts here, on either side. */
export const EDGE = 24;
/** Far enough to tell a direction, and less than a phone needs to scroll. */
const DECIDE = 6;
/** Sideways means clearly so. Someone who scrolls with a thumb draws an arc. */
const SIDEWAYS = 1.2;
/** Speeds are in pixels per millisecond. This and more is a flick. */
const FLICK = 0.3;
/** A flick that goes no further than this was a slip. */
const SLIP = 10;
/** Let go of without a flick, it goes on from here. */
const PART = 0.4;
/** How far back the finger is looked at to tell its speed. */
const RECENT = 80;

export const isSideways = (dx: number, dy: number) =>
  Math.abs(dx) > SIDEWAYS * Math.abs(dy);

/**
 * Which neighbour a released drag ends on: 1 is the next one, -1 the one
 * before, 0 none. `x` is how far the screen is from its place, to the right,
 * and `dx` how much of that this finger did. It is less when a screen was
 * caught on its way: a second flick then leads one further.
 */
export function landing(
  x: number,
  speed: number,
  width: number,
  dx = x,
): -1 | 0 | 1 {
  const flick = Math.abs(speed) >= FLICK;
  const by = flick ? dx : x;
  if (Math.abs(by) < (flick ? SLIP : width * PART)) return 0;
  // Pushed back at the last moment.
  if (flick && Math.sign(speed) !== Math.sign(by)) return 0;
  return by < 0 ? 1 : -1;
}

/** At the ends there is nothing to go to: it gives less the further it goes. */
export const resist = (x: number, width: number) =>
  Math.sign(x) * width * (1 - 1 / ((Math.abs(x) * 0.4) / width + 1));

/**
 * The time and the curve for the rest of the way. It starts as fast as the
 * finger was, so letting go cannot be seen.
 */
export function glide(rest: number, speed: number, width: number) {
  const pace = Math.max(speed, 0);
  const calm = 160 + 120 * Math.min(1, rest / width);
  const time = Math.max(120, pace ? Math.min(calm, (2.4 * rest) / pace) : calm);
  const slope = Math.min(5, (pace * time) / Math.max(rest, 1));
  const y = Math.round(Math.min(1, 0.2 * slope) * 1000) / 1000;
  return { time, curve: `cubic-bezier(0.2, ${y}, 0.3, 1)` as const };
}

/** Where a finger was, and when. */
export interface Mark {
  x: number;
  time: number;
}

/**
 * How fast it went when it let go. One that was held still by then has no speed
 * left. One that turned back counts from there, but not for the pixel or two
 * that every finger slips back as it lifts.
 */
export function speedOf(trail: Mark[], released: number): number {
  let recent = trail.filter(({ time }) => released - time <= RECENT);
  const last = recent.at(-1);
  if (!last) return 0;
  for (const side of [1, -1]) {
    const peak = recent.reduce((a, b) => (b.x * side > a.x * side ? b : a));
    if ((peak.x - last.x) * side >= SLIP)
      recent = recent.slice(recent.lastIndexOf(peak));
  }
  const time = last.time - recent[0].time;
  return time > 0 ? (last.x - recent[0].x) / time : 0;
}

const FIELDS =
  "input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable]";
/** These answer to a finger that moves sideways themselves. */
const OWN = `input, textarea, select, [contenteditable], [role="slider"], dialog, [data-own-swipe]`;

/**
 * Whether something between the finger and the screen wants the movement: a
 * field, a slider, a row that scrolls sideways, or anything that asked the
 * browser to keep its hands off, as a handle to drag things by must.
 */
export function isTaken(target: Element, root: Element): boolean {
  for (
    let node: Element | null = target;
    node && node !== root;
    node = node.parentElement
  ) {
    if (node.matches(OWN)) return true;
    if (node.matches("main, [data-pane]")) continue;
    const { touchAction, overflowX } = getComputedStyle(node);
    if (touchAction !== "auto" && touchAction !== "manipulation") return true;
    if (/auto|scroll/.test(overflowX) && node.scrollWidth > node.clientWidth)
      return true;
  }
  return false;
}

/** Someone is typing, or has marked text, which has handles of its own. */
export const isBusy = () =>
  !!document.activeElement?.matches(FIELDS) ||
  getSelection()?.isCollapsed === false;

const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;

/**
 * iOS starts to scroll with any finger that moves, whatever `touch-action`
 * says about sideways, unless a listener may stop it and does. Elsewhere
 * `touch-action` is enough, and such a listener would only delay scrolling.
 */
const MUST_STOP =
  typeof CSS !== "undefined" && CSS.supports("-webkit-touch-callout", "none");

export interface Swipe {
  /** The finger goes sideways. False if nothing is to follow it. */
  start: (target: Element) => boolean;
  /** How far it has gone since then. */
  move: (dx: number) => void;
  /** It let go, at this speed. */
  end: (dx: number, speed: number) => void;
  /** Another finger, or the phone, took over. */
  cancel: () => void;
}

export function watchSwipe(node: HTMLElement, swipe: Swipe): () => void {
  let id = -1;
  let from = { x: 0, y: 0 };
  let phase: "off" | "waiting" | "going" = "off";
  let trail: Mark[] = [];

  const drop = () => {
    if (phase === "going") swipe.cancel();
    phase = "off";
  };
  const fingerOf = (list: TouchList) => {
    for (let i = 0; i < list.length; i++)
      if (list[i].identifier === id) return list[i];
  };

  const down = (event: TouchEvent) => {
    if (event.touches.length > 1) return drop();
    // One that never ended, as when what was under it is gone.
    drop();
    const { identifier, clientX: x, clientY: y } = event.changedTouches[0];
    id = identifier;
    from = { x, y };
    if (x >= EDGE && x <= innerWidth - EDGE && !isZoomed()) phase = "waiting";
  };
  const move = (event: TouchEvent) => {
    if (phase === "off") return;
    const finger = fingerOf(event.changedTouches);
    if (!finger) return;
    const { clientX: x, clientY: y } = finger;
    if (phase === "waiting") {
      const [dx, dy] = [x - from.x, y - from.y];
      if (Math.hypot(dx, dy) < DECIDE) return;
      phase = "off";
      if (!isSideways(dx, dy) || event.defaultPrevented) return;
      // The phone is scrolling already.
      if (MUST_STOP && !event.cancelable) return;
      if (!swipe.start(event.target as Element)) return;
      phase = "going";
      // Without what it took to tell. The first news of a quick finger can come
      // late, and a screen that started there would stay behind all the way.
      from = { x: from.x + Math.sign(dx) * Math.min(Math.abs(dx), DECIDE), y };
      trail = [];
    }
    if (MUST_STOP && event.cancelable) event.preventDefault();
    trail.push({ x, time: event.timeStamp });
    while (event.timeStamp - trail[0].time > RECENT) trail.shift();
    swipe.move(x - from.x);
  };
  const up = (event: TouchEvent) => {
    if (phase !== "going") return void (phase = "off");
    if (!fingerOf(event.changedTouches)) return;
    phase = "off";
    swipe.end(trail.at(-1)!.x - from.x, speedOf(trail, event.timeStamp));
  };

  node.addEventListener("touchstart", down, { passive: true });
  node.addEventListener("touchmove", move, { passive: !MUST_STOP });
  node.addEventListener("touchend", up, { passive: true });
  node.addEventListener("touchcancel", drop, { passive: true });
  return () => {
    phase = "off";
    node.removeEventListener("touchstart", down);
    node.removeEventListener("touchmove", move);
    node.removeEventListener("touchend", up);
    node.removeEventListener("touchcancel", drop);
  };
}

/**
 * Someone who has zoomed in moves around with one finger, sideways as well, so
 * the screens let go of it for as long as that lasts.
 */
export function watchZoom(node: HTMLElement) {
  const view = window.visualViewport;
  const look = () => node.toggleAttribute("data-zoomed", isZoomed());
  look();
  view?.addEventListener("resize", look);
  return () => view?.removeEventListener("resize", look);
}
