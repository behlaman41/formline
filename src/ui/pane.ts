import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type RefObject,
} from "react";
import { here, onLeave } from "../app/route";
import { focusQuietly, lastControl } from "./focus";
import { atFrame } from "./frame";

/**
 * What a screen looked like when it was left, so that coming back shows it
 * again. Kept in memory only: it is about this launch, not about training.
 */
interface Kept {
  scope: string;
  top: number;
  anchor?: { id: string; offset: number };
  folds: { text: string; open: boolean }[];
  caller?: { index: number; text: string };
}
const kept = new Map<string, Kept>();
/** Choices made on a screen, such as the measure of a chart. */
const choices = new Map<
  string,
  { scope: string; values: Map<string, unknown> }
>();
const LIMIT = 60;

/** Which screen this is, and what would make its old position meaningless. */
export interface PaneId {
  /** A tab has one place. A detail has one for every time it was opened. */
  id: string;
  /** A position is only good for the same content. */
  scope: string;
  /** Drawn while nothing else happens, before anyone goes there. */
  ahead?: boolean;
}
export const PaneContext = createContext<PaneId>({ id: "", scope: "" });

const FOCUSABLE = "a[href], button, summary";
const textOf = (node: Element) => (node.textContent ?? "").slice(0, 80);
const partsOf = (node: Element, selector: string) => [
  ...(node.closest("main") ?? node).querySelectorAll(selector),
];

function describe(node: HTMLElement, scope: string): Kept {
  const top = node.scrollTop;
  const edge = node.getBoundingClientRect().top;
  const item =
    top > 0
      ? [...node.querySelectorAll<HTMLElement>("[data-item]")].find(
          (el) => el.getBoundingClientRect().bottom > edge,
        )
      : undefined;
  const control = lastControl();
  const index = control ? partsOf(node, FOCUSABLE).indexOf(control) : -1;
  return {
    scope,
    top,
    anchor: item && {
      id: item.dataset.item!,
      offset: item.getBoundingClientRect().top - edge,
    },
    folds: partsOf(node, "details").map((el) => ({
      text: textOf(el.firstElementChild ?? el),
      open: (el as HTMLDetailsElement).open,
    })),
    caller:
      control && index >= 0 ? { index, text: textOf(control) } : undefined,
  };
}

/** Where each scroller was put, to tell that from where someone took it. */
const placed = new WeakMap<Element, number>();

/** Sets the exact position, by the row that was at the top if it is there. */
function place(node: HTMLElement, { top, anchor }: Kept) {
  node.scrollTop = top;
  const item =
    anchor && node.querySelector(`[data-item="${CSS.escape(anchor.id)}"]`);
  if (item) {
    const offset =
      item.getBoundingClientRect().top - node.getBoundingClientRect().top;
    if (Math.abs(offset - anchor.offset) > 0.5)
      node.scrollTop += offset - anchor.offset;
  }
  placed.set(node, node.scrollTop);
}

const keptFor = ({ id, scope }: PaneId) => {
  const stored = kept.get(id);
  return stored?.scope === scope ? stored : undefined;
};

function unfold(node: HTMLElement, was: Kept) {
  partsOf(node, "details").forEach((el, i) => {
    const fold = was.folds[i];
    if (fold?.text === textOf(el.firstElementChild ?? el))
      (el as HTMLDetailsElement).open = fold.open;
  });
}

/**
 * A screen arrives whole. What is open on it does not open again. All of it as
 * one, the scroller or the column in it, can be on its way in by now, and that
 * goes on.
 */
function settle(node: HTMLElement) {
  const whole: unknown[] = [node, node.firstElementChild];
  for (const animation of node.getAnimations({ subtree: true })) {
    const { effect } = animation;
    if (
      effect?.getComputedTiming().endTime !== Infinity &&
      !whole.includes((effect as KeyframeEffect | null)?.target)
    )
      animation.finish();
  }
}

/**
 * Makes a screen that is not open yet look the way it will once it is, for as
 * long as it is seen beside the one that is.
 */
export function rehearse(main: Element, pane: PaneId) {
  const node = main.querySelector<HTMLElement>("[data-pane]");
  if (!node) return;
  const was = keptFor(pane);
  if (was) {
    unfold(node, was);
    place(node, was);
  }
  settle(node);
}

/** The scrollers that are held, and what moves the place each is held in. */
const held = new WeakMap<Element, (by: number) => void>();

/**
 * Keeps what someone reads where it is when what is above the scroller gets
 * higher or lower. One that is held is held there from now on.
 */
export function nudge(node: Element, by: number) {
  const move = held.get(node);
  if (move) move(by);
  else node.scrollTop += by;
}

/**
 * What someone does with a screen. A screen reader or a voice command only
 * clicks. From then on it is theirs, and nothing puts it back.
 */
const ACTS = ["pointerdown", "wheel", "keydown", "click"];

/** Text and data can take this long to get their size. */
const SETTLE = 600;

/**
 * Puts a scroller in its place, and again whenever that moment changes a size.
 * It ends as soon as anyone moves it. Most start with a touch, the wheel or a
 * key. A screen reader or a voice command just scrolls, or clicks, so a place
 * that is not the one it was put in ends it too.
 *
 * Until then the browser may not move it as well. Chrome keeps the letters at the
 * top where they are, and a late font can sit a few pixels lower in a line that
 * stays as high. That looks just like someone who scrolls.
 */
export function holdPlace(
  node: HTMLElement,
  place: () => void,
  then?: () => void,
) {
  const sizeOf = () => `${node.scrollHeight} ${node.clientHeight}`;
  let at = 0;
  let size = "";
  let moved = 0;
  const put = () => {
    place();
    if (moved) node.scrollTop += moved;
    at = node.scrollTop;
    size = sizeOf();
  };
  const watch = new ResizeObserver(() => {
    // A scroll in the frame that just began is told only in the next one.
    scrolled();
    if (!stopped) put();
  });
  let stopped = false;
  // Its listeners and its timer can each call it; what follows runs once.
  const stop = () => {
    if (stopped) return;
    stopped = true;
    held.delete(node);
    watch.disconnect();
    clearTimeout(timer);
    for (const type of ACTS) removeEventListener(type, stop, true);
    node.removeEventListener("scroll", scrolled);
    node.style.removeProperty("overflow-anchor");
    then?.();
  };
  const scrolled = () => {
    if (Math.abs(node.scrollTop - at) <= 1) return;
    // With another size the browser moves it too, to stay within the end. It
    // never does that at the top.
    if (!at || sizeOf() === size) stop();
  };
  const timer = setTimeout(stop, SETTLE);
  node.style.setProperty("overflow-anchor", "none");
  put();
  held.set(node, (by) => {
    moved += by;
    put();
  });
  for (const type of ACTS) addEventListener(type, stop, true);
  node.addEventListener("scroll", scrolled, { passive: true });
  if (node.firstElementChild) watch.observe(node.firstElementChild);
  return stop;
}

/**
 * Remembers and restores a screen's scroller, folds and focus. `pinned` marks
 * where a sticky bar starts, which must not move when what is below it changes.
 */
export function usePane(
  ref: RefObject<HTMLElement | null>,
  heading: RefObject<HTMLElement | null>,
  pinned?: RefObject<HTMLElement | null>,
) {
  const { id, scope } = useContext(PaneContext);
  const [first] = useState({
    mounting: true,
    /** Puts it in its place right now, if that is still to come. */
    arrive: () => {},
  });

  // Gone from sight, but not always for good: a screen that is swiped away can
  // be pulled back before it is over. Then it opens like any other.
  useLayoutEffect(() => () => void (first.mounting = true), [first]);

  useLayoutEffect(() => {
    const node = ref.current!;
    const { move } = here();
    const mounting = first.mounting;
    first.mounting = false;
    const was = keptFor({ id, scope });
    if (!mounting) {
      // The same screen with other content, as in History. What was just
      // tapped stays under the finger.
      const stuck = pinned?.current?.offsetTop ?? 0;
      if (node.scrollTop > stuck)
        node.scrollTop = Math.max(stuck, was?.top ?? 0);
      return;
    }
    // Each of these lays out the whole screen. Done here, that would be in the
    // middle of a frame, wherever the tap fell, and would run past its end.
    const { activeElement } = document;
    let stop: (() => void) | undefined;
    let gone = false;
    let scrolled = false;
    // Someone can be quicker than that frame. Then it is put back before what
    // they do counts, and not over it. Who only scrolls, as a screen reader
    // does, is seen by the place.
    const scroll = () => (scrolled = true);
    const giveWay = () => {
      first.arrive();
      stop?.();
    };
    const listen = (on: boolean) => {
      for (const type of ACTS)
        if (on) addEventListener(type, giveWay, true);
        else removeEventListener(type, giveWay, true);
      if (on) node.addEventListener("scroll", scroll, { passive: true });
      else node.removeEventListener("scroll", scroll);
    };
    listen(true);
    first.arrive = atFrame(() => {
      listen(false);
      if (gone) return;
      const taken =
        scrolled &&
        [0, placed.get(node) ?? 0].every(
          (top) => Math.abs(node.scrollTop - top) > 1,
        );
      if (was) {
        unfold(node, was);
        if (!taken) stop = holdPlace(node, () => place(node, was));
      }
      settle(node);
      // Something on it has asked for the focus itself. The title has not: that
      // is where a sheet that closed on the way here leaves it.
      const now = document.activeElement;
      if (
        now &&
        now !== document.body &&
        now !== activeElement &&
        now !== heading.current
      )
        return;
      const caller =
        was?.caller && move !== "peer" && move !== "swipe"
          ? partsOf(node, FOCUSABLE)[was.caller.index]
          : undefined;
      if (caller && textOf(caller) === was!.caller!.text)
        focusQuietly(caller as HTMLElement);
      else heading.current?.focus({ preventScroll: true });
    });
    return () => {
      gone = true;
      listen(false);
      stop?.();
    };
    // Only another screen is restored. A new scope is new content in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useLayoutEffect(
    () =>
      onLeave(() => {
        if (!ref.current || !id) return;
        first.arrive();
        kept.delete(id);
        kept.set(id, describe(ref.current, scope));
        if (kept.size > LIMIT) kept.delete(kept.keys().next().value!);
      }),
    [id, scope, ref, first],
  );
}

/** State that is still there when the person comes back to this screen. */
export function useKept<T>(name: string, initial: T | (() => T)) {
  const { id, scope } = useContext(PaneContext);
  const [value, setValue] = useState<T>(() => {
    const own = choices.get(id);
    if (own?.scope === scope && own.values.has(name))
      return own.values.get(name) as T;
    return initial instanceof Function ? initial() : initial;
  });
  useEffect(() => {
    if (!id) return;
    let own = choices.get(id);
    if (own?.scope !== scope) own = { scope, values: new Map() };
    own.values.set(name, value);
    choices.delete(id);
    choices.set(id, own);
    if (choices.size > LIMIT) choices.delete(choices.keys().next().value!);
  }, [id, scope, name, value]);
  return [value, setValue] as const;
}

/**
 * Turns scrolling off while everything fits, so a screen with little on it
 * cannot be pulled around. Use as the ref of a scroller.
 */
export function fit(node: HTMLElement | null) {
  if (!node) return;
  const measure = () => {
    const { overflowY, paddingBottom } = getComputedStyle(node);
    // Its height includes the padding below only while it can scroll.
    const end = overflowY === "clip" ? 0 : parseFloat(paddingBottom) || 0;
    const fits = node.scrollHeight - end <= node.clientHeight + 0.5;
    // The keyboard covers the screen without making it smaller.
    const typing = node.contains(
      document.activeElement?.closest(FIELDS) ?? null,
    );
    node.toggleAttribute("data-fits", fits && !typing);
  };
  const sizes = new ResizeObserver(measure);
  const watch = () => {
    sizes.disconnect();
    sizes.observe(node);
    for (const child of node.children) sizes.observe(child);
  };
  const children = new MutationObserver(watch);
  children.observe(node, { childList: true });
  // Only a field brings the keyboard. Any other focus would measure for nothing.
  const typed = ({ target }: Event) => {
    if ((target as Element).matches(FIELDS)) measure();
  };
  node.addEventListener("focusin", typed);
  node.addEventListener("focusout", typed);
  watch();
  return () => {
    sizes.disconnect();
    children.disconnect();
    node.removeEventListener("focusin", typed);
    node.removeEventListener("focusout", typed);
  };
}

/** The same, for a scroller that has a ref already. */
export const useFit = (ref: RefObject<HTMLElement | null>) =>
  useEffect(() => fit(ref.current), [ref]);

const FIELDS = "input, textarea, select";
