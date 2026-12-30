import { useLayoutEffect, useRef, type RefObject } from "react";
import { presentY } from "../ui/motion";
import { paneOf } from "./in-pane";

/** Goes away as one thing, or half a button would be left without its words. */
const WHOLE = "button, summary";
/** Less than this is the empty space around the letters. */
const SLACK = 1;

/** The rows of text in a node, each as high as its line. */
function linesIn(text: Node): { top: number; bottom: number }[] {
  const range = document.createRange();
  range.selectNodeContents(text);
  // The letters of some fonts reach into the lines above and below.
  const line = parseFloat(getComputedStyle(text.parentElement!).lineHeight);
  return [...range.getClientRects()].map(({ top, height }) => {
    const middle = top + height / 2;
    const half = Math.min(height, line || height) / 2;
    return { top: middle - half, bottom: middle + half };
  });
}

/** How far down a line of text goes that `edge` cuts, or `edge` itself. */
function endOfCut(root: Element, edge: number): number {
  const isCut = ({ top, bottom }: { top: number; bottom: number }) =>
    top < edge - SLACK && bottom > edge + SLACK;
  let end = edge;
  for (const node of root.childNodes) {
    if (node instanceof Element) {
      const box = node.getBoundingClientRect();
      if (!isCut(box)) continue;
      const to = endOfCut(node, edge);
      if (to > edge) end = Math.max(end, node.matches(WHOLE) ? box.bottom : to);
    } else if (node.nodeType === Node.TEXT_NODE)
      for (const line of linesIn(node))
        if (isCut(line)) end = Math.max(end, line.bottom);
  }
  return end;
}

/**
 * A change in a list keeps the row under the finger where it is, and so the top
 * edge can end up halfway through a line. `cover` hides what is left of that
 * line until someone scrolls, so nothing has to move for it. It goes in
 * something that sticks to the top. Run what this returns after every change.
 */
export function useWholeLines(
  root: RefObject<HTMLElement | null>,
  cover: RefObject<HTMLElement | null>,
) {
  /** From a change until someone scrolls. */
  const resting = useRef(false);
  /** Someone has a hand on it, so a scroll is theirs. */
  const hands = useRef(false);

  const hide = (height: number, top = 0) => {
    const node = cover.current!;
    node.toggleAttribute("data-on", height > 0);
    if (!height) return;
    const from = node.parentElement!.getBoundingClientRect().top;
    node.style.top = `${top - from}px`;
    node.style.height = `${height}px`;
  };
  const look = () => {
    const node = root.current;
    if (!node || !resting.current) return;
    const pane = paneOf(node)!;
    // Where it comes to rest, while it can still be on its way there.
    const edge = pane.getBoundingClientRect().top + presentY(node);
    let end = edge;
    // Again from there, because what is beside that line can be cut instead.
    for (let from = NaN; pane.scrollTop > 0 && end !== from;) {
      from = end;
      end = endOfCut(node, from);
    }
    hide(end - edge, edge);
    const moves = node
      .getAnimations({ subtree: true })
      .filter((move) => move.playState === "running");
    if (moves.length)
      void Promise.allSettled(moves.map((move) => move.finished)).then(
        latest.current,
      );
  };
  const latest = useRef(look);
  latest.current = look;

  useLayoutEffect(() => {
    const node = root.current!;
    const pane = paneOf(node)!;
    const on = () => (hands.current = true);
    // It was a tap, and what scrolls now is the answer to that.
    const off = () => (hands.current = false);
    const scrolled = () => {
      if (!hands.current) return latest.current();
      resting.current = false;
      hide(0);
    };
    const passive = { capture: true, passive: true };
    const types = ["pointerdown", "wheel", "keydown"];
    for (const type of types) pane.addEventListener(type, on, passive);
    pane.addEventListener("click", off, true);
    pane.addEventListener("scroll", scrolled, { passive: true });
    const sizes = new ResizeObserver(() => latest.current());
    sizes.observe(node);
    return () => {
      for (const type of types) pane.removeEventListener(type, on, true);
      pane.removeEventListener("click", off, true);
      pane.removeEventListener("scroll", scrolled);
      sizes.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, cover]);

  return () => {
    resting.current = true;
    hands.current = false;
    look();
  };
}
