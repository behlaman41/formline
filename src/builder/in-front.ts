import { useLayoutEffect, useRef } from "react";
import { useReorder } from "../setup/reorder";

/**
 * `useReorder` for a list where one item can pass others. `markFront` is `mark`
 * for the item with that `data-item`. It has `data-front` for exactly as long
 * as it moves, and the list's own styles put that in front.
 */
export function useReorderInFront<T extends HTMLElement>() {
  const { list, mark } = useReorder<T>();
  const passing = useRef<string>(null);
  const lower = useRef<() => void>(null);
  const markFront = (id: string, then?: () => void) =>
    mark(() => {
      then?.();
      passing.current = id;
    });
  // After the effect of `useReorder`, which has just set the item in motion.
  useLayoutEffect(() => {
    const id = passing.current;
    if (!id) return;
    passing.current = null;
    lower.current?.();
    const item = list.current?.querySelector<HTMLElement>(
      `[data-item="${CSS.escape(id)}"]`,
    );
    const [travel] = item?.getAnimations() ?? [];
    if (!item || !travel) return;
    item.dataset.front = "";
    let over = false;
    const end = () => {
      // The end of an earlier move must not lower the item in a later one.
      if (over) return;
      over = true;
      delete item.dataset.front;
    };
    lower.current = end;
    travel.finished.then(end, end);
  });

  return { list, mark, markFront };
}
