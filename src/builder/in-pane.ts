/* Where things are in the scroller of a sheet. Read from the layout, so a row
   that is still on its way to its place counts as there already. */

const PANE = ".ui-panel-body";
/** What has to be in sight stays this far from the lower edge. */
const BELOW = 8;
/** And this far from the upper one, as in a row. InlineStatus asks for 12, and
    would scroll again for less. */
const ABOVE = 16;

export const paneOf = (node: Element | null) =>
  node?.closest<HTMLElement>(PANE) ?? null;

/** From the top of all that scrolls, wherever that is scrolled to. */
function offset(node: HTMLElement, pane: HTMLElement) {
  let top = -pane.offsetTop;
  for (let at = node; at !== pane.offsetParent;) {
    top += at.offsetTop;
    const next = at.offsetParent as HTMLElement | null;
    if (!next) break;
    if (next !== pane.offsetParent) top += next.clientTop;
    at = next;
  }
  return top;
}

/** How far below the top edge of its pane it is. Negative once it is above. */
export function viewOf(node: HTMLElement): number {
  const pane = paneOf(node)!;
  return offset(node, pane) - pane.scrollTop;
}

/**
 * Scrolls until a node is `view` below the top edge, or as near to that as it
 * takes to have all of `see` in sight. Without a view it moves only for that.
 */
export function putAt(
  node: HTMLElement,
  view = viewOf(node),
  see?: HTMLElement | null,
) {
  const pane = paneOf(node)!;
  let top = offset(node, pane) - view;
  if (see) {
    const at = offset(see, pane);
    top = Math.max(top, at + see.offsetHeight + BELOW - pane.clientHeight);
    // What does not fit is read from its start.
    top = Math.min(top, at - ABOVE);
  }
  if (Math.abs(top - pane.scrollTop) < 0.5) return;
  // It is measured again before it is drawn, but until then it cannot scroll.
  pane.removeAttribute("data-fits");
  pane.scrollTop = top;
}
