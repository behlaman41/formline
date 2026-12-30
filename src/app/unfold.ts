import type { MouseEvent } from "react";
import { atFrame } from "../ui/frame";
import { play, still } from "../ui/motion";

/** Further than this, the rows below start part of the way there. */
const REACH = 64;

/** Everything on screen below a fold, up to the edge of its scroller. */
function below(fold: Element): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (
    let node: Element | null = fold;
    node && !node.matches("[data-pane], .ui-panel-body");
    node = node.parentElement
  )
    for (let next = node.nextElementSibling; next;) {
      if (next instanceof HTMLElement) found.push(next);
      next = next.nextElementSibling;
    }
  return found;
}

/**
 * Opens or closes a fold. The layout changes once. The rows below then travel to
 * their new place and uncover, or close over, what is between them, so each
 * needs a background of its own.
 */
function turn(fold: HTMLDetailsElement, open: boolean) {
  const rows = still() ? [] : below(fold);
  // Where they are now, also halfway through the last change.
  const from = rows.map((row) => row.getBoundingClientRect().top);
  fold.open = open;
  for (const row of rows) for (const move of row.getAnimations()) move.cancel();
  const to = rows.map((row) => row.getBoundingClientRect().top);
  rows.forEach((row, i) => {
    if (Math.min(from[i], to[i]) > innerHeight) return;
    const by = Math.max(-REACH, Math.min(REACH, from[i] - to[i]));
    if (Math.abs(by) < 0.5) return;
    play(
      row,
      [{ transform: `translateY(${by}px)` }, { transform: "none" }],
      160,
      "--e-move",
    );
  });
}

const foldOf = ({ currentTarget }: MouseEvent<HTMLElement>) =>
  currentTarget.parentElement as HTMLDetailsElement;

/** For the summary of a fold that React opens in the same commit. */
export function unfold(event: MouseEvent<HTMLElement>): boolean {
  event.preventDefault();
  const fold = foldOf(event);
  turn(fold, !fold.open);
  return fold.open;
}

let last = () => {};
/**
 * The same for any other fold, at the start of the frame that shows it. It lays
 * out the screen, which would make a frame late that falls due with the tap.
 */
export function unfoldSoon(event: MouseEvent<HTMLElement>): boolean {
  event.preventDefault();
  last();
  const fold = foldOf(event);
  const open = !fold.open;
  last = atFrame(() => turn(fold, open));
  return open;
}
