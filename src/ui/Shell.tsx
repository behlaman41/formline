import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { followLink, useRoute } from "../app/route";
import type { Move } from "../app/route";
import { dropGhost } from "./Modal";
import {
  accountJustArrived,
  forgetAccountArrived,
  play,
  skipOpening,
} from "./motion";
import { nudge } from "./pane";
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
    // A tab beside the last one, not another kind of screen some time later.
    if (move === "swipe" && was.screen === screen) {
      // It is there already, and no tap led here that could have a second half.
      halt();
      return;
    }
    coverTap();
    let arrived = false;
    if (screen !== "opening" && screen !== "enter") {
      skipOpening();
      arrived = accountJustArrived();
      forgetAccountArrived();
    }
    // The first screen is simply there.
    if (was.screen === "opening") return;
    enter(
      stage.current!,
      was.screen === screen || !["none", "swipe"].includes(move)
        ? move
        : "return",
      page,
      was.screen,
      screen,
      arrived,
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
      if (pane && pane.scrollTop > 0) nudge(pane, next - height);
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

let running: Animation[] = [];
function halt() {
  for (const animation of running) animation.cancel();
  running = [];
}

/** Only the new screen moves, and only as far as it takes to explain it. */
function enter(
  stage: HTMLElement,
  move: Move,
  page: string,
  fromScreen: string,
  toScreen: string,
  arrived: boolean,
) {
  halt();
  const track = (anim: Animation | undefined) => {
    if (anim) running.push(anim);
  };
  const main = stage.querySelector("main");
  const pane = main?.querySelector("[data-pane]") ?? main;
  // Not from its style, which would have to be worked out for all of it.
  const ahead = document.dir === "rtl" ? -1 : 1;
  const from = (transform: string) => [{ transform }, { transform: "none" }];

  // Moving between entry screens (Welcome <-> Sign in): keep the brand mark
  // anchored while the heading copy and action sheet glide in with direction.
  if (
    fromScreen === "enter" &&
    toScreen === "enter" &&
    (move === "push" || move === "back")
  ) {
    const shift = (move === "push" ? 16 : -12) * ahead;
    const targets = main?.querySelectorAll(
      ".ac-enter-title, .ac-enter-text, .ac-enter-detail, .ac-enter-panel > *",
    );
    if (targets?.length) {
      for (const node of targets)
        track(
          play(
            node,
            [
              { transform: `translate3d(${shift}px, 0, 0)` },
              { transform: "translate3d(0, 0, 0)" },
            ],
            "--t-move",
            "--e-move",
          ),
        );
      return;
    }
  }

  // Arriving in Setup or the app with an account that was just made or signed
  // in to. "Not now" and "Open Formline" are ordinary changes of screen.
  if (
    arrived &&
    fromScreen === "enter" &&
    (toScreen === "setup" || toScreen === "app")
  ) {
    track(
      play(
        stage.querySelector(".ui-wash"),
        [{ opacity: 0.05 }, { opacity: 0 }],
        180,
        "--e-out",
      ),
    );
    const arrivalTarget =
      toScreen === "setup"
        ? (main?.querySelector(".fs-step-body") ?? pane)
        : pane;
    track(
      play(
        arrivalTarget,
        [
          { transform: "translate3d(0, 12px, 0)", opacity: 0.15 },
          { transform: "translate3d(0, 0, 0)", opacity: 1 },
        ],
        "--t-enter",
        "--e-enter",
      ),
    );
    return;
  }

  switch (move) {
    case "peer":
    case "return":
      track(
        play(
          stage.querySelector(".ui-wash"),
          [{ opacity: 0.06 }, { opacity: 0 }],
          move === "peer" ? "--t-peer" : 150,
          "--e-out",
        ),
      );
      break;
    case "push":
      track(play(pane, from(`translateX(${20 * ahead}px)`), 200, "--e-enter"));
      break;
    case "back":
      track(play(pane, from(`translateX(${-12 * ahead}px)`), 170, "--e-move"));
      break;
    case "task":
      track(
        play(
          // Its button stays where it is, on the edge where the sheet had one.
          page === "summary" ? pane : main,
          from("translateY(12px)"),
          page === "summary" ? 180 : 200,
          "--e-enter",
        ),
      );
  }
}
