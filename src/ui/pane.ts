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

/** Sets the exact position, by the row that was at the top if it is there. */
function place(node: HTMLElement, { top, anchor }: Kept) {
  node.scrollTop = top;
  if (!anchor) return;
  const item = node.querySelector(`[data-item="${CSS.escape(anchor.id)}"]`);
  if (!item) return;
  const offset =
    item.getBoundingClientRect().top - node.getBoundingClientRect().top;
  if (Math.abs(offset - anchor.offset) > 0.5)
    node.scrollTop += offset - anchor.offset;
}

const keptFor = ({ id, scope }: PaneId) => {
  const stored = kept.get(id);
  return stored?.scope === scope ? stored : undefined;
};

/** Puts folds and position back. */
function restore(node: HTMLElement, was: Kept) {
  partsOf(node, "details").forEach((el, i) => {
    const fold = was.folds[i];
    if (fold?.text === textOf(el.firstElementChild ?? el))
      (el as HTMLDetailsElement).open = fold.open;
  });
  place(node, was);
}

/**
 * A screen arrives whole. What is open on it does not open again. The screen
 * itself can be on its way in by now, and goes on.
 */
function settle(node: HTMLElement) {
  for (const animation of node.getAnimations({ subtree: true })) {
    const { effect } = animation;
    if (
      effect?.getComputedTiming().endTime !== Infinity &&
      (effect as KeyframeEffect | null)?.target !== node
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
  if (was) restore(node, was);
  settle(node);
}

/** Text and data can take a moment longer. The place is held until someone moves it. */
function reconcile(node: HTMLElement, was: Kept) {
  const touched = () => stop();
  const watch = new ResizeObserver(() => place(node, was));
  const types = ["pointerdown", "wheel", "keydown"];
  const stop = () => {
    watch.disconnect();
    clearTimeout(timer);
    for (const type of types) removeEventListener(type, touched, true);
  };
  const timer = setTimeout(stop, 600);
  for (const type of types) addEventListener(type, touched, true);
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
    first.arrive = atFrame(() => {
      if (gone) return;
      if (was) {
        restore(node, was);
        stop = reconcile(node, was);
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
