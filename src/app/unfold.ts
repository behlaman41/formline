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

let last = () => {};

/**
 * Opens or closes the fold around a tapped summary. The layout changes once.
 * The rows below then travel to their new place and uncover, or close over,
 * what is between them, so each needs a background of its own.
 */
export function unfold(event: MouseEvent<HTMLElement>): boolean {
  event.preventDefault();
  last();
  const fold = event.currentTarget.parentElement as HTMLDetailsElement;
  const rows = still() ? [] : below(fold);
  // Where they are now, also halfway through the last change.
  const from = rows.map((row) => row.getBoundingClientRect().top);
  // Together with the change, or the rows would lie over this one until the
  // next frame, on their way to where they were going before. A tap that comes
  // sooner would be theirs.
  for (const row of rows) for (const move of row.getAnimations()) move.cancel();
  fold.open = !fold.open;
  // It is open from here on. Where that takes the rows is asked in the frame
  // that shows it, which lays out the screen anyway. Here it would do so in the
  // middle of a frame, and one that falls due with the tap would come late.
  last = atFrame(() => {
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
  });
  return fold.open;
}
