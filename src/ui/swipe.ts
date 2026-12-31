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
 * On iOS `touch-action: pan-y` only keeps a scroller from going sideways. Its
 * scroller still takes a finger that set off sideways, as soon as that has gone
 * some 10 px in all, and then scrolls by whatever part of it is up or down
 * (webkit.org/b/232545, since iOS 15). A listener has to stop it before that.
 * Elsewhere `touch-action` is enough for that, and it can wait for a direction.
 */
const MUST_STOP =
  typeof CSS !== "undefined" && CSS.supports("-webkit-touch-callout", "none");
/**
 * Newer versions wait with scrolling only for the answer to the very first
 * movement. After that a quick finger can be past those 10 px before an answer
 * arrives. So one that clearly goes sideways is taken there and then. Less than
 * clearly must wait: once stopped, that finger cannot scroll any more.
 */
const isClear = (dx: number, dy: number) =>
  Math.abs(dx) >= 3 && Math.abs(dx) > 2 * Math.abs(dy);

export interface Swipe {
  /** Whether a finger that comes down here could swipe. */
  down: (target: Element) => boolean;
  /** It goes sideways. False if nothing is to follow it. */
  start: () => boolean;
  /** How far it has gone since then. */
  move: (dx: number) => void;
  /** It let go, at this speed. */
  end: (dx: number, speed: number) => void;
  /** Another finger or the phone took over, or what it was on is gone. */
  cancel: () => void;
}

export function watchSwipe(node: HTMLElement, swipe: Swipe): () => void {
  let id = -1;
  let from = { x: 0, y: 0 };
  let phase: "off" | "waiting" | "going" = "off";
  let trail: Mark[] = [];
  let target: HTMLElement | null = null;

  const passive = { passive: true };
  // Chrome keeps every other finger, also one that `touch-action` lets scroll
  // nothing. One that goes quickly leaves it gliding for half a second, and a
  // tap in that time only ends the glide: no click comes of it.
  const active = { passive: false };

  /** Done with this finger, whatever it does from here on. */
  const release = () => {
    phase = "off";
    lost.disconnect();
    target?.removeEventListener("touchmove", strayMove);
    target?.removeEventListener("touchend", strayUp);
    target?.removeEventListener("touchcancel", strayDrop);
    target = null;
  };
  const drop = () => {
    const going = phase === "going";
    release();
    if (going) swipe.cancel();
  };
  const lost = new MutationObserver(() => {
    if (target && !node.contains(target)) drop();
  });
  const fingerOf = (list: TouchList) => {
    for (let i = 0; i < list.length; i++)
      if (list[i].identifier === id) return list[i];
  };

  const down = (event: TouchEvent) => {
    if (event.touches.length > 1) return drop();
    // One that never ended.
    drop();
    const { identifier, clientX: x, clientY: y } = event.changedTouches[0];
    if (x < EDGE || x > innerWidth - EDGE || isZoomed()) return;
    // Asked now, because it can be gone by the time the finger moves.
    if (!swipe.down(event.target as Element)) return;
    id = identifier;
    from = { x, y };
    phase = "waiting";
    // A finger goes on telling what it was put on, also when that is taken out
    // of the page, as with a screen that was still on its way out. Nothing
    // around it hears of that any more.
    target = event.target as HTMLElement;
    target.addEventListener("touchmove", strayMove, active);
    target.addEventListener("touchend", strayUp, passive);
    target.addEventListener("touchcancel", strayDrop, passive);
  };
  const move = (event: TouchEvent) => {
    if (phase === "off") return;
    const finger = fingerOf(event.changedTouches);
    if (!finger) return;
    const { clientX: x, clientY: y } = finger;
    if (phase === "waiting") {
      const [dx, dy] = [x - from.x, y - from.y];
      if (Math.hypot(dx, dy) < DECIDE && !(MUST_STOP && isClear(dx, dy)))
        return;
      if (
        !isSideways(dx, dy) ||
        event.defaultPrevented ||
        // The phone is scrolling already.
        (MUST_STOP && !event.cancelable) ||
        !swipe.start()
      )
        return release();
      phase = "going";
      // Without what it took to tell. The first news of a quick finger can come
      // late, and a screen that started there would stay behind all the way.
      from = { x: from.x + Math.sign(dx) * Math.min(Math.abs(dx), DECIDE), y };
      trail = [];
      // On something that is gone already it was from the start.
      if (node.contains(target))
        lost.observe(node, { childList: true, subtree: true });
    }
    if (event.cancelable) event.preventDefault();
    trail.push({ x, time: event.timeStamp });
    while (event.timeStamp - trail[0].time > RECENT) trail.shift();
    swipe.move(x - from.x);
  };
  const up = (event: TouchEvent) => {
    if (phase !== "going") return release();
    if (!fingerOf(event.changedTouches)) return;
    release();
    swipe.end(trail.at(-1)!.x - from.x, speedOf(trail, event.timeStamp));
  };
  /** The scroller was quicker after all. Two at once would tear the screen. */
  const scrolled = (event: Event) => {
    if (phase === "going" && (event.target as Node).contains(target)) drop();
  };

  const stray = (handle: (event: TouchEvent) => void) => (event: TouchEvent) =>
    void (node.contains(event.target as Node) || handle(event));
  const strayMove = stray(move);
  const strayUp = stray(up);
  const strayDrop = stray(drop);

  node.addEventListener("touchstart", down, passive);
  // There from the start: Safari does not let one stop anything that was added
  // while the finger was down (webkit.org/b/184250).
  node.addEventListener("touchmove", move, active);
  node.addEventListener("touchend", up, passive);
  node.addEventListener("touchcancel", drop, passive);
  if (MUST_STOP) node.addEventListener("scroll", scrolled, true);
  return () => {
    release();
    node.removeEventListener("touchstart", down);
    node.removeEventListener("touchmove", move);
    node.removeEventListener("touchend", up);
    node.removeEventListener("touchcancel", drop);
    node.removeEventListener("scroll", scrolled, true);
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
