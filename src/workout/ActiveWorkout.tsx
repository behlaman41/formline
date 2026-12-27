import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SwapSheet } from "../app/SwapSheet";
import type { WorkoutProps } from "../model";
import Workout from "../Workout";

export default function ActiveWorkout(props: WorkoutProps) {
  const session = props.state.active!;
  const [picker, setPicker] = useState<string | null>(null);
  const opened = useRef(false);
  const listKey = JSON.stringify(session.entries.map((e) => e.slot.exerciseId));

  useEffect(() => {
    if (picker) opened.current = true;
    else if (opened.current) {
      opened.current = false;
      // The exercise and the control that opened the sheet can both be gone.
      if (document.activeElement === document.body)
        document
          .querySelector<HTMLElement>(".workout [data-heading]")
          ?.focus({ preventScroll: true });
    }
  }, [picker]);

  // Keep workout toasts below the header and reserve room so they never cover
  // the active exercise name or target line on narrow phones.
  useLayoutEffect(() => {
    const sync = () => {
      const root = document.querySelector<HTMLElement>(".workout");
      const nav = root?.querySelector<HTMLElement>(".wk-nav");
      const toast = document.querySelector<HTMLElement>(".fl-toasts .fl-toast");
      if (
        !root ||
        !nav ||
        !toast ||
        window.matchMedia("(min-width: 840px)").matches
      ) {
        document.documentElement.style.removeProperty("--wk-toast-top");
        root?.style.removeProperty("--wk-toast-space");
        return;
      }
      const navBottom = Math.ceil(nav.getBoundingClientRect().bottom);
      const toastHeight = Math.ceil(toast.getBoundingClientRect().height);
      document.documentElement.style.setProperty(
        "--wk-toast-top",
        `${navBottom + 2}px`,
      );
      root.style.setProperty("--wk-toast-space", `${toastHeight + 12}px`);
    };

    const host = document.querySelector(".fl-toasts");
    const resize = new ResizeObserver(sync);
    const observe = () => {
      resize.disconnect();
      const nav = document.querySelector(".workout .wk-nav");
      const toast = document.querySelector(".fl-toasts .fl-toast");
      if (nav) resize.observe(nav);
      if (toast) resize.observe(toast);
      sync();
    };
    const mutations = host ? new MutationObserver(observe) : null;
    if (host && mutations)
      mutations.observe(host, { childList: true, subtree: true });
    window.addEventListener("resize", sync);
    observe();

    return () => {
      mutations?.disconnect();
      resize.disconnect();
      window.removeEventListener("resize", sync);
      document.documentElement.style.removeProperty("--wk-toast-top");
      document
        .querySelector<HTMLElement>(".workout")
        ?.style.removeProperty("--wk-toast-space");
    };
  }, [listKey]);

  // Remount only when the exercise list changes. A previous Undo or editor
  // must never write the old movement's load onto its replacement.
  return (
    <>
      <Workout
        key={listKey}
        {...props}
        onSwap={(index) => setPicker(session.entries[index].slot.id)}
      />
      {picker && (
        <SwapSheet
          slotId={picker}
          onToday={props.onChange}
          onClose={() => setPicker(null)}
        />
      )}
    </>
  );
}
