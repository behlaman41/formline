import { ChevronLeft, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { openOverlay } from "../app/route";
import { focusQuietly, lastControl } from "./focus";
import { atFrame, inPace } from "./frame";
import { play, presentY, remaining, still } from "./motion";
import { fit } from "./pane";
import { coverTap } from "./tap";

export type Kind = "sheet" | "dialog";
export interface ModalProps {
  title: string;
  /** Closes everything. Also used by Escape, the backdrop and system Back. */
  onClose: () => void;
  /** Set for a view that was opened from another one in the same panel. */
  onBack?: () => void;
  /** Names the content, when one sheet shows different content in turn. */
  view?: string;
  footer?: ReactNode;
  children: ReactNode;
}

/** What a closing sheet leaves to whatever comes next. */
interface Leaving {
  kind: Kind;
  layers: Layer[];
  opener: HTMLElement | null;
  /** Holds the panel and the scrim for as long as they take to go. */
  shell: HTMLElement | null;
  /** How far its content was scrolled. */
  top: number;
  height: number;
  y: number;
  shade: number;
}
/** Set only within the commit that closes a sheet. */
let handover: Leaving | null = null;
/** On its way out. It takes no part in anything any more. */
let ghost: { shell: HTMLElement; height: number } | null = null;

/** Whether a sheet is on its way out, from the commit that closes it on. */
export const sheetLeaves = () => !!handover || !!ghost;

/** One view of the stack that is open, the last one on top. */
interface Layer {
  view: string;
  top: number;
  /** The height it was given, so that it has the same top edge as before. */
  held: number | null;
}
/** Whether a view goes back to one that is open below the last one. */
function arrive(
  layers: Layer[],
  view: string,
): { back: boolean; layer: Layer } {
  const at = layers.findIndex((layer) => layer.view === view);
  const back = at >= 0 && at < layers.length - 1;
  if (at >= 0) layers.length = at + 1;
  else layers.push({ view, top: 0, held: null });
  return { back, layer: layers.at(-1)! };
}

const partOf = (node: Element, name: string) =>
  node.querySelector<HTMLElement>(`:scope > .ui-${name}`)!;

/* Kept, because asking for them right after a change lays out the whole page. */
let width = 0;
/** How much of the screen the keyboard covers. */
let keyboard = 0;
const covering = new Set<() => void>();
if (typeof window !== "undefined") {
  const view = window.visualViewport;
  const look = () => {
    width = innerWidth;
    // Pinching in also makes the visible part smaller.
    keyboard =
      view && view.scale <= 1.01
        ? Math.max(0, Math.round(innerHeight - view.height - view.offsetTop))
        : 0;
    for (const tell of covering) tell();
  };
  look();
  addEventListener("resize", look);
  view?.addEventListener("resize", look);
  view?.addEventListener("scroll", look);
}
/** A box in the middle of the screen. Everything else sits on its edge. */
const floats = (kind: Kind) => width >= (kind === "dialog" ? 360 : 840);
/** Entirely below the edge, above a keyboard as well. Needs no layout. */
const AWAY = "translateY(calc(100% + var(--keyboard, 0px)))";
/** A box floats this far. */
const DROP = 8;

export function dropGhost() {
  ghost?.shell.remove();
  ghost = null;
}

/** Plays the way out from wherever the sheet was. Nothing waits for it. */
function depart(
  { shell, kind, top, y, height, shade }: Leaving,
  parent: Node | null,
  next: Node | null,
) {
  if (!shell || !parent?.isConnected) return;
  dropGhost();
  ghost = { shell, height };
  shell.setAttribute("popover", "manual");
  // Where the dialog was, for its styles.
  parent.insertBefore(shell, next?.parentNode === parent ? next : null);
  // The top layer keeps it above a sheet that stays open underneath.
  if (shell.showPopover) shell.showPopover();
  const panel = partOf(shell, "panel");
  if (top) partBody(panel).scrollTop = top;
  const done = () => {
    if (ghost?.shell === shell) ghost = null;
    shell.remove();
  };
  let time: number;
  if (floats(kind)) {
    time = 130;
    // Its words go before its paper does, so they never mix with the screen's.
    for (const part of panel.children)
      play(part, [{ opacity: 1 }, { opacity: 0 }], 50, "linear", {
        hold: true,
      });
    play(
      panel,
      [
        { transform: `translateY(${y}px)`, opacity: 1 },
        { opacity: 1, offset: 0.4 },
        { transform: `translateY(${DROP}px)`, opacity: 0 },
      ],
      time,
      "linear",
      { hold: true, then: done },
    );
  } else {
    // Opaque all the way down. Only the scrim fades.
    time = remaining("--t-sheet-out", height ? 1 - y / height : 1);
    play(
      panel,
      [{ transform: `translateY(${y}px)` }, { transform: AWAY }],
      time,
      "--e-sheet-out",
      { hold: true, then: done },
    );
  }
  play(
    partOf(shell, "scrim"),
    [{ opacity: shade }, { opacity: 0 }],
    time,
    "linear",
    { hold: true },
  );
}

/** After the last sheet closed: back to the control that opened it. */
function returnFocus(opener: HTMLElement | null) {
  if (opener?.isConnected && !opener.closest("dialog:not([open])"))
    focusQuietly(opener);
  if (document.activeElement && document.activeElement !== document.body)
    return;
  // Its row can be gone. The heading of the screen is always there.
  const heading = document.querySelector<HTMLElement>(
    "main [data-heading], main h1[tabindex]",
  );
  if (heading) focusQuietly(heading);
}

/**
 * The one modal shell. The browser's own dialog supplies the focus trap, the
 * top layer and an inert background.
 */
export function Modal({
  kind,
  title,
  view = title,
  onClose,
  onBack,
  footer,
  children,
}: ModalProps & { kind: Kind }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const overlay = useRef<ReturnType<typeof openOverlay>>(null);
  const latest = useRef({ onClose, onBack, title, view });
  latest.current = { onClose, onBack, title, view };
  const shown = useRef(view);
  /** The last height that was drawn. Reading it later would cost a layout. */
  const height = useRef(0);
  const layers = useRef<Layer[]>([]);
  const pressedOutside = useRef(false);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const panel = partOf(node, "panel");
    const scrim = partOf(node, "scrim");
    const from = handover;
    handover = null;
    const opener = from ? from.opener : lastControl();
    // Opened again while it was leaving: it turns around where it is.
    const shade = ghost
      ? Number(getComputedStyle(partOf(ghost.shell, "scrim")).opacity)
      : 0;
    const rest = ghost && ghost.height - presentY(partOf(ghost.shell, "panel"));
    dropGhost();

    const step = () => {
      const { onClose, onBack } = latest.current;
      (onBack ?? onClose)();
    };
    overlay.current = openOverlay(step, onBack ? 2 : 1);
    // Not the Close button, which WebKit would draw a ring around. The browser
    // goes there by itself, so focus moves once and lays the page out once.
    heading.current!.setAttribute("autofocus", "");
    node.showModal();
    if (document.activeElement !== heading.current)
      heading.current!.focus({ preventScroll: true });
    coverTap();

    let entering: Animation | undefined;
    let shading: Animation | undefined;
    const rise = (from: string, part = 1) =>
      play(
        panel,
        [{ transform: from }, { transform: "none" }],
        remaining(floats(kind) ? 160 : "--t-sheet-in", part),
        "--e-enter",
      );
    const same = from?.kind === kind;
    if (same) layers.current = from.layers;
    const { back, layer } = arrive(layers.current, latest.current.view);
    if (same) {
      // One panel with other content: only the content moves.
      if (from.y > 0.5)
        entering = rise(`translateY(${from.y}px)`, from.y / from.height);
      if (from.shade < 1)
        shading = play(
          scrim,
          [{ opacity: from.shade }, { opacity: 1 }],
          remaining(140, 1 - from.shade),
          "--e-out",
        );
      settle(panel, from.height, layer, back, !entering);
      body.current!.scrollTop = layer.top;
      slide(body.current!, back);
    } else {
      if (floats(kind)) entering = rise(`translateY(${DROP}px)`);
      else if (rest && rest > 0) {
        const own = panel.offsetHeight;
        const y = Math.max(0, own - rest);
        if (y > 0.5) entering = rise(`translateY(${y}px)`, y / own);
      } else entering = rise(AWAY);
      shading = play(
        scrim,
        [{ opacity: from?.shade ?? shade }, { opacity: 1 }],
        remaining(floats(kind) ? 140 : 200, 1 - (from?.shade ?? shade)),
        "--e-out",
      );
    }
    const sizes = new ResizeObserver(([{ borderBoxSize }]) => {
      height.current = borderBoxSize[0].blockSize;
    });
    sizes.observe(panel);

    const cancel = (event: Event) => {
      event.preventDefault();
      step();
    };
    // Chrome closes it by itself when Escape is pressed again and again.
    const closed = () => {
      if (!node.open && node.isConnected) latest.current.onClose();
    };
    node.addEventListener("cancel", cancel);
    node.addEventListener("close", closed);

    const covered = () => node.style.setProperty("--keyboard", `${keyboard}px`);
    covered();
    covering.add(covered);

    return () => {
      node.removeEventListener("cancel", cancel);
      node.removeEventListener("close", closed);
      covering.delete(covered);
      sizes.disconnect();
      settling++;
      overlay.current?.close();
      const left: Leaving = {
        kind,
        layers: layers.current,
        opener,
        shell: null,
        // Known from its scroll events. Asking here would cost a layout.
        top: layers.current.at(-1)?.top ?? 0,
        height: height.current || panel.offsetHeight,
        y: entering?.playState === "running" ? presentY(panel) : 0,
        shade:
          shading?.playState === "running"
            ? Number(getComputedStyle(scrim).opacity)
            : 1,
      };
      entering?.cancel();
      shading?.cancel();
      if (!still()) {
        // React is done with these nodes and only removes the dialog around
        // them, so the real ones can leave. Copying them would cost a layout
        // and lose what was typed. They go back in once the commit is over:
        // React would return the focus to a heading that is still there.
        const shell = document.createElement("div");
        shell.className = `${node.className} is-leaving`;
        shell.setAttribute("aria-hidden", "true");
        shell.style.setProperty(
          "--keyboard",
          node.style.getPropertyValue("--keyboard"),
        );
        shell.append(scrim, panel);
        // The paper itself still stops a tap while it is there.
        for (const part of panel.children) (part as HTMLElement).inert = true;
        left.shell = shell;
      }
      // Not closed by hand: it is removed in this commit. Closing it would first
      // focus something on the screen below and lay that screen out for it.
      const { parentNode, nextSibling } = node;
      handover = left;
      const paced = inPace();
      queueMicrotask(() => {
        // Another sheet took over within the same commit.
        if (handover !== left) return;
        handover = null;
        // Focus comes last: it lays the page out, and that has to be once.
        depart(left, parentNode, nextSibling);
        coverTap();
        const back = () => {
          // Meanwhile something else can have opened.
          if (document.activeElement === document.body) returnFocus(opener);
        };
        if (paced) atFrame(back);
        else returnFocus(opener);
      });
    };
    // Mounting is opening. Everything it calls is read from `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Before it is drawn, like the step of the sheet itself.
  const deep = !!onBack;
  useLayoutEffect(() => overlay.current?.setLayers(deep ? 2 : 1), [deep]);

  useLayoutEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    const { back, layer } = arrive(layers.current, view);
    settle(partOf(dialog.current!, "panel"), height.current, layer, back, true);
    body.current!.scrollTop = layer.top;
    heading.current!.focus({ preventScroll: true });
    slide(body.current!, back);
    coverTap();
  }, [view]);

  return (
    <dialog
      ref={dialog}
      className={`ui-modal is-${kind}`}
      aria-labelledby={id}
      onPointerDown={({ target, currentTarget }) => {
        pressedOutside.current =
          target === currentTarget || target === currentTarget.firstChild;
      }}
      onClick={({ target, currentTarget }) => {
        // A drag that only ends outside, or begins there, is not a dismissal.
        if (
          pressedOutside.current &&
          (target === currentTarget || target === currentTarget.firstChild)
        )
          onClose();
      }}
    >
      <div className="ui-scrim" />
      <div className="ui-panel">
        <div className="ui-panel-head">
          {onBack && (
            <button
              type="button"
              className="ui-icon ui-panel-back"
              onClick={onBack}
              aria-label="Back"
            >
              <ChevronLeft size={22} strokeWidth={1.8} aria-hidden />
            </button>
          )}
          <h2 id={id} ref={heading} tabIndex={-1}>
            {title}
          </h2>
          {kind === "sheet" && (
            <button
              type="button"
              className="ui-icon ui-panel-close"
              onClick={onClose}
              aria-label="Close"
            >
              <X size={22} strokeWidth={1.8} aria-hidden />
            </button>
          )}
        </div>
        <div
          className="ui-panel-body"
          ref={body}
          onScroll={({ currentTarget }) => {
            // Read as it happens: by the time a view changes it is too late.
            const top = layers.current.at(-1);
            if (top?.view === shown.current) top.top = currentTarget.scrollTop;
          }}
        >
          <div ref={fitParent}>{children}</div>
        </div>
        {footer && <div className="ui-panel-foot">{footer}</div>}
      </div>
    </dialog>
  );
}

const partBody = (panel: Element) =>
  panel.querySelector<HTMLElement>(":scope > .ui-panel-body")!;
const fitParent = (node: HTMLElement | null) =>
  fit(node?.parentElement ?? null);

/** A view this tall, next to the screen, has room for whatever follows it. */
const ROOMY = 0.5;
/** Counts, so that a move that was overtaken does not change a height. */
let settling = 0;

/**
 * Gives a view of the same stack its height. One that follows a tall view gets
 * the same, so the top edge, Back and Close stay where they are. Where a view
 * needs another height, the edge travels there and the footer does not.
 */
function settle(
  panel: HTMLElement,
  was: number,
  layer: Layer,
  back: boolean,
  moves: boolean,
) {
  const mine = ++settling;
  if (!was || floats("sheet")) return;
  if (!back && layer.held === null && was >= innerHeight * ROOMY)
    layer.held = was;
  panel.style.height = layer.held === null ? "" : `${layer.held}px`;
  const by = panel.offsetHeight - was;
  if (!moves || Math.abs(by) < 1) return;
  const foot = panel.querySelector(":scope > .ui-panel-foot");
  const travel = (node: Element | null, from: number, to: number) =>
    play(
      node,
      [
        { transform: `translateY(${from}px)` },
        { transform: `translateY(${to}px)` },
      ],
      "--t-move",
      "--e-move",
    );
  if (by > 0) {
    travel(panel, by, 0);
    travel(foot, -by, 0);
    return;
  }
  // As tall as before until it has arrived, so nothing shows below it.
  const own = panel.style.height;
  panel.style.height = `${was}px`;
  const motion = travel(panel, 0, -by);
  travel(foot, 0, by);
  const end = () => {
    if (mine === settling) panel.style.height = own;
  };
  if (motion) {
    motion.addEventListener("finish", end);
    motion.addEventListener("cancel", end);
  } else end();
}

const slide = (node: HTMLElement, back: boolean) =>
  play(
    node.firstElementChild,
    [{ transform: `translateX(${back ? -16 : 16}px)` }, { transform: "none" }],
    160,
    "--e-move",
  );
