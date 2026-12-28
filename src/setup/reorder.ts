import { useCallback, useLayoutEffect, useRef } from "react";
import { play } from "../ui/motion";

/**
 * Lets the parts of a list that change place travel there. Mark each with
 * `data-moves` and an id that stays with it. Call `mark` right before the
 * change, with whatever should happen once the new order is there.
 */
export function useReorder<T extends HTMLElement>() {
  const list = useRef<T>(null);
  const pending = useRef<{ from: Map<string, number>; then?: () => void }>(
    null,
  );
  const parts = () => [
    ...(list.current?.querySelectorAll<HTMLElement>("[data-moves]") ?? []),
  ];

  const mark = useCallback((then?: () => void) => {
    // Read where they are now, also halfway through the last move.
    pending.current = {
      from: new Map(
        parts().map((el) => [
          el.dataset.moves!,
          el.getBoundingClientRect().top,
        ]),
      ),
      then,
    };
  }, []);

  useLayoutEffect(() => {
    const was = pending.current;
    if (!was) return;
    pending.current = null;
    const moving = parts();
    for (const el of moving)
      for (const animation of el.getAnimations()) animation.cancel();
    was.then?.();
    const to = moving.map((el) => el.getBoundingClientRect().top);
    moving.forEach((el, i) => {
      const by = (was.from.get(el.dataset.moves!) ?? to[i]) - to[i];
      if (Math.abs(by) > 0.5)
        play(
          el,
          [{ transform: `translateY(${by}px)` }, { transform: "none" }],
          "--t-move",
          "--e-move",
        );
    });
  });

  return { list, mark };
}

/** The same button of a row that moved, or the other one at either end. */
export function focusMover(row: Element | null | undefined, by: number) {
  const same = row?.querySelector<HTMLButtonElement>(`[data-by="${by}"]`);
  const target = same?.disabled
    ? row?.querySelector<HTMLButtonElement>("[data-by]:enabled")
    : same;
  target?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: "nearest" });
}
