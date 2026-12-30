import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { followLink, useRoute } from "../app/route";
import type { Move } from "../app/route";
import { dropGhost } from "./Modal";
import { play } from "./motion";
import { coverTap } from "./tap";

const SCROLLERS = ".fl-scroll, .fs-scroll, .wk-top";

/**
 * The frame: exactly as tall as the screen, and never scrolled. Notices take
 * a row of their own, and the screen gets what is left.
 */
export function Shell({
  notices,
  screen,
  held,
  children,
}: {
  notices: ReactNode;
  /** What kind of screen it is, for changes that the address does not show. */
  screen: string;
  /** The address has changed, but the screen before it is still showing. */
  held: boolean;
  children: ReactNode;
}) {
  const { move, turn, page } = useRoute();
  const stage = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const shown = useRef({ turn, screen });

  // Before the screen is laid out, which it is at the start of the next frame.
  useLayoutEffect(() => {
    if (held) return;
    const was = shown.current;
    if (was.turn === turn && was.screen === screen) return;
    shown.current = { turn, screen };
    dropGhost();
    if (move === "swipe") {
      // It is there already, and no tap led here that could have a second half.
      last?.cancel();
      return;
    }
    coverTap();
    // The first screen is simply there.
    if (was.screen === "opening") return;
    enter(
      stage.current!,
      was.screen === screen ? move : move === "none" ? "return" : move,
      page,
    );
  }, [held, turn, screen, move, page]);

  // Not when a screen first shows a figure, which would lay it all out again.
  useEffect(() => {
    for (const weight of [500, 600])
      void document.fonts
        ?.load(`${weight} 1rem "Barlow Condensed"`, "0")
        .catch(() => {});
  }, []);

  // What someone reads stays where it is when a notice above it comes or goes.
  useLayoutEffect(() => {
    let height = row.current!.offsetHeight;
    const watch = new ResizeObserver(() => {
      const next = row.current!.offsetHeight;
      // Not the one beside it that a swipe is bringing in or taking away.
      const pane = [...stage.current!.querySelectorAll(SCROLLERS)].find(
        (node) => !node.closest("[data-aside]"),
      );
      if (pane && pane.scrollTop > 0) pane.scrollTop += next - height;
      height = next;
    });
    watch.observe(row.current!);
    return () => watch.disconnect();
  }, []);

  return (
    <div className="ui-shell" onClick={followLink}>
      <div className="ui-notices" ref={row}>
        {notices}
      </div>
      <div className="ui-stage" ref={stage}>
        <div className="ui-wash" aria-hidden />
        {children}
      </div>
    </div>
  );
}

let last: Animation | undefined;

/** Only the new screen moves, and only as far as it takes to explain it. */
function enter(stage: HTMLElement, move: Move, page: string) {
  last?.cancel();
  last = undefined;
  const main = stage.querySelector("main");
  const pane = main?.querySelector("[data-pane]") ?? main;
  // Not from its style, which would have to be worked out for all of it.
  const ahead = document.dir === "rtl" ? -1 : 1;
  const from = (transform: string) => [{ transform }, { transform: "none" }];
  switch (move) {
    case "peer":
    case "return":
      last = play(
        stage.querySelector(".ui-wash"),
        [{ opacity: 0.06 }, { opacity: 0 }],
        move === "peer" ? "--t-peer" : 150,
        "--e-out",
      );
      break;
    case "push":
      last = play(pane, from(`translateX(${20 * ahead}px)`), 200, "--e-enter");
      break;
    case "back":
      last = play(pane, from(`translateX(${-12 * ahead}px)`), 170, "--e-move");
      break;
    case "task":
      last = play(
        // Its button stays where it is, on the edge where the sheet had one.
        page === "summary" ? pane : main,
        from("translateY(12px)"),
        page === "summary" ? 180 : 200,
        "--e-enter",
      );
  }
}
