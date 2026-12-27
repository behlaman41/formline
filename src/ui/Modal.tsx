import { ChevronLeft, X } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { openOverlay } from "../app/route";
import { focusQuietly, lastControl } from "./focus";
import { play, presentY, remaining, still } from "./motion";
import { fit } from "./pane";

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

const DROP = { sheet: 24, dialog: 8 };

/** What a closing sheet leaves to whatever comes next. */
interface Leaving {
  kind: Kind;
  title: string;
  nested: boolean;
  opener: HTMLElement | null;
  /** Holds the panel and the scrim for as long as they take to go. */
  shell: HTMLElement | null;
  y: number;
  shade: number;
}
/** Set only within the commit that closes a sheet. */
let handover: Leaving | null = null;
/** On its way out. It takes no part in anything any more. */
let ghost: HTMLElement | null = null;
/** Where the views behind the one on top were scrolled to. */
const parents = new Map<string, number>();

const partOf = (node: Element, name: string) =>
  node.querySelector<HTMLElement>(`:scope > .ui-${name}`)!;

export function dropGhost() {
  ghost?.remove();
  ghost = null;
}

/** Plays the way out from wherever the sheet was. Nothing waits for it. */
function depart({ shell, kind, y, shade }: Leaving) {
  if (!shell) return;
  dropGhost();
  ghost = shell;
  shell.setAttribute("popover", "manual");
  // The top layer keeps it above a sheet that stays open underneath.
  if (shell.showPopover) shell.showPopover();
  const drop = DROP[kind];
  const time = remaining(kind === "sheet" ? "--t-exit" : 120, 1 - y / drop);
  const done = () => {
    if (ghost === shell) ghost = null;
    shell.remove();
  };
  const panel = partOf(shell, "panel");
  play(
    panel,
    [
      { transform: `translateY(${y}px)` },
      { transform: `translateY(${drop}px)` },
    ],
    time,
    "--e-exit",
    { hold: true, then: done },
  );
  play(
    panel,
    kind === "sheet"
      ? [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }]
      : [{ opacity: 1 }, { opacity: 0 }],
    time,
    "linear",
    { hold: true },
  );
  play(
    partOf(shell, "scrim"),
    [{ opacity: shade }, { opacity: 0 }],
    remaining(140, shade),
    "--e-out",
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
  const shown = useRef({ view, nested: !!onBack });
  const pressedOutside = useRef(false);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const panel = partOf(node, "panel");
    const scrim = partOf(node, "scrim");
    const from = handover;
    handover = null;
    const opener = from ? from.opener : lastControl();
    const shade = ghost
      ? Number(getComputedStyle(partOf(ghost, "scrim")).opacity)
      : 0;
    dropGhost();
    from?.shell?.remove();

    const step = () => {
      const { onClose, onBack } = latest.current;
      (onBack ?? onClose)();
    };
    overlay.current = openOverlay(step, onBack ? 2 : 1);
    node.showModal();
    // Not the Close button, which WebKit would draw a ring around.
    heading.current!.focus({ preventScroll: true });
    document.documentElement.setAttribute("data-modal", "");

    let entering: Animation | undefined;
    let shading: Animation | undefined;
    const rise = (y: number, time: number) =>
      play(
        panel,
        [{ transform: `translateY(${y}px)` }, { transform: "none" }],
        time,
        "--e-enter",
      );
    if (from) {
      // One panel with other content: only the content moves.
      if (from.y > 0.5)
        entering = rise(from.y, remaining("--t-enter", from.y / DROP[kind]));
      if (from.shade < 1)
        shading = play(
          scrim,
          [{ opacity: from.shade }, { opacity: 1 }],
          remaining(140, 1 - from.shade),
          "--e-out",
        );
      const back = from.nested && !onBack;
      if (back) body.current!.scrollTop = parents.get(title) ?? 0;
      slide(body.current!, back);
    } else {
      parents.clear();
      entering = rise(
        DROP[kind],
        remaining(kind === "sheet" ? "--t-enter" : 160, 1),
      );
      shading = play(
        scrim,
        [{ opacity: shade }, { opacity: 1 }],
        remaining(140, 1 - shade),
        "--e-out",
      );
    }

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

    const view = window.visualViewport;
    const keyboard = () => {
      const covered = view
        ? Math.max(0, innerHeight - view.height - view.offsetTop)
        : 0;
      node.style.setProperty(
        "--keyboard",
        // Pinching in also makes the visible part smaller.
        `${view && view.scale > 1.01 ? 0 : Math.round(covered)}px`,
      );
    };
    keyboard();
    view?.addEventListener("resize", keyboard);
    view?.addEventListener("scroll", keyboard);

    return () => {
      node.removeEventListener("cancel", cancel);
      node.removeEventListener("close", closed);
      view?.removeEventListener("resize", keyboard);
      view?.removeEventListener("scroll", keyboard);
      overlay.current?.close();
      const left: Leaving = {
        kind,
        title: latest.current.title,
        nested: !!latest.current.onBack,
        opener,
        shell: null,
        y: entering?.playState === "running" ? presentY(panel) : 0,
        shade:
          shading?.playState === "running"
            ? Number(getComputedStyle(scrim).opacity)
            : 1,
      };
      entering?.cancel();
      shading?.cancel();
      const { scrollTop } = body.current ?? partBody(panel);
      if (!left.nested) parents.set(left.title, scrollTop);
      if (!still()) {
        // React is done with these nodes and only removes the dialog around
        // them, so the real ones can leave. Copying them would cost a layout
        // and lose what was typed. They stay beside the dialog for its styles.
        const shell = document.createElement("div");
        shell.className = `${node.className} is-leaving`;
        shell.setAttribute("aria-hidden", "true");
        shell.style.setProperty(
          "--keyboard",
          node.style.getPropertyValue("--keyboard"),
        );
        panel.inert = true;
        shell.append(scrim, panel);
        node.before(shell);
        partBody(panel).scrollTop = scrollTop;
        left.shell = shell;
      }
      node.close();
      handover = left;
      queueMicrotask(() => {
        // Another sheet took over within the same commit.
        if (handover !== left) return;
        handover = null;
        document.documentElement.removeAttribute("data-modal");
        returnFocus(opener);
        if (left.shell?.isConnected) depart(left);
      });
    };
    // Mounting is opening. Everything it calls is read from `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => overlay.current?.setLayers(onBack ? 2 : 1), [onBack]);

  useLayoutEffect(() => {
    const was = shown.current;
    if (was.view === view) return;
    const nested = !!onBack;
    shown.current = { view, nested };
    const back = was.nested && !nested;
    body.current!.scrollTop = back ? (parents.get(view) ?? 0) : 0;
    heading.current!.focus({ preventScroll: true });
    slide(body.current!, back);
  }, [view, onBack]);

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
            if (!latest.current.onBack)
              parents.set(latest.current.view, currentTarget.scrollTop);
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

const slide = (node: HTMLElement, back: boolean) =>
  play(
    node.firstElementChild,
    [{ transform: `translateX(${back ? -16 : 16}px)` }, { transform: "none" }],
    160,
    "--e-move",
  );
