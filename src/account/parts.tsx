import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode, Ref, RefObject } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { here } from "../app/route";
import { Sheet } from "../app/ui";
import { focusQuietly } from "../ui/focus";
import {
  canMove,
  claimOpening,
  skipOpening,
  watchQuietChange,
} from "../ui/motion";
import { fit } from "../ui/pane";
import { useTask } from "./context";
import type { Sent } from "./sent";

/** A notice that stays until it is dealt with, in the shell's own row. */
export function NoticeBar({
  tone,
  label = "Account notice",
  text,
  hidden = false,
  ref,
  children,
}: {
  tone: "attention" | "problem" | "update";
  label?: string;
  text: string;
  /** Out of sight for a moment, without moving the screen below it. */
  hidden?: boolean;
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}) {
  const Icon =
    tone === "problem"
      ? ShieldAlert
      : tone === "update"
        ? RefreshCw
        : TriangleAlert;
  return (
    <aside
      className={`ac-notice is-${tone} ${hidden ? "is-hidden" : ""}`}
      data-tone={tone}
      aria-label={label}
      ref={ref}
    >
      {tone === "update" && <i className="ac-notice-light" aria-hidden />}
      <div className="ac-notice-inner">
        <div className="ac-notice-copy">
          <Icon size={16} strokeWidth={1.8} aria-hidden />
          <p role={tone === "update" ? "status" : undefined}>{text}</p>
        </div>
        <div className="ac-notice-actions">{children}</div>
      </div>
    </aside>
  );
}

/** What went wrong, with a way to try again where no other control offers it. */
export const Problem = ({
  text,
  quiet = false,
  onRetry,
}: {
  text: string;
  /** Nothing the person did failed, something is just not there. */
  quiet?: boolean;
  onRetry?: () => void;
}) =>
  text ? (
    <div className={`ac-problem ${quiet ? "is-quiet" : ""}`}>
      <p role="alert">
        <AlertCircle size={16} strokeWidth={1.8} aria-hidden />
        <span>{text}</span>
      </p>
      {onRetry && (
        <button type="button" className="ui-quiet" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  ) : null;

/**
 * A button whose work takes a while. It keeps its place, its rank and the
 * focus meanwhile, and says what is going on.
 */
export function TaskButton({
  className,
  busy,
  arrived = false,
  doing,
  disabled,
  submit = false,
  label,
  onClick,
  children,
}: {
  className: string;
  /** This button's own work is under way. */
  busy: boolean;
  /** The account step succeeded and the app is opening. */
  arrived?: boolean;
  doing: string;
  /** It cannot be used now, for a reason of its own. */
  disabled?: boolean;
  submit?: boolean;
  /** Names it where the text alone would not tell it from its neighbours. */
  label?: string;
  onClick?: (trigger: HTMLButtonElement) => void;
  children: ReactNode;
}) {
  return (
    <button
      type={submit ? "submit" : "button"}
      className={`ac-task ${className}`}
      disabled={disabled && !busy}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      aria-label={busy ? undefined : label}
      onClick={(event) => {
        if (busy) event.preventDefault();
        else onClick?.(event.currentTarget);
      }}
    >
      {busy &&
        (arrived ? (
          <Check
            className="ac-arrived-mark"
            size={16}
            strokeWidth={2.5}
            aria-hidden
          />
        ) : (
          <i className="ui-spinner" aria-hidden />
        ))}
      {busy ? doing : children}
    </button>
  );
}

const STEM = "M178 376V204a68 68 0 0 1 68-68h110";
const BAR = "M256 256h64";
/** A little after the last of it, see account.css. */
const OPENING_MS = 600;

function Brand() {
  const gradId = useId();
  return (
    <p className="ac-brand">
      <svg
        className="ac-brand-icon"
        viewBox="0 0 512 512"
        width="28"
        height="28"
        aria-hidden
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#426454" />
            <stop offset="1" stopColor="#2E483C" />
          </linearGradient>
        </defs>
        <rect width="512" height="512" rx="116" fill={`url(#${gradId})`} />
        <path className="ac-brand-stem" d={STEM} />
        <path className="ac-brand-bar" d={BAR} />
      </svg>
      <span className="ac-brand-name">Formline</span>
    </p>
  );
}

/**
 * A screen with nothing else on it, for everything before the app itself.
 * What it is about stands above, what to do on a sheet of paper below. Where
 * the paper starts depends on the kind of screen alone, and messages have a
 * place kept for them, so nothing moves.
 */
export function Alone({
  title,
  text,
  detail,
  form = false,
  announce = false,
  opening = false,
  children,
}: {
  title: string;
  text?: string;
  /** There is something to type, so the paper starts further up. */
  form?: boolean;
  /** A second thing to know before acting. */
  detail?: string;
  /** It took the place of another screen because something went wrong. */
  announce?: boolean;
  /** An entry screen, which plays the logo opening once per fresh launch. */
  opening?: boolean;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const fitCleanup = useRef<(() => void) | undefined>(undefined);
  const setMain = useCallback((node: HTMLElement | null) => {
    fitCleanup.current?.();
    fitCleanup.current = undefined;
    mainRef.current = node;
    if (node) fitCleanup.current = fit(node);
  }, []);
  const [isOpening, setIsOpening] = useState(() => {
    // What stands in the way of an entry screen leaves the opening to it.
    if (!opening) return false;
    if (here().move === "none" && canMove()) return claimOpening();
    skipOpening();
    return false;
  });

  useEffect(() => {
    if (announce || here().move !== "none") focusQuietly(heading.current!);
  }, [announce]);

  // Any touch, key press, tab hide, or reduced-motion flip finishes the
  // opening on the spot so nothing ever delays a person's tap.
  useEffect(() => {
    if (!isOpening) return;
    const finish = () => {
      mainRef.current?.classList.remove("is-opening");
      setIsOpening(false);
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") finish();
    };
    const timer = setTimeout(finish, OPENING_MS);
    const stopQuiet = watchQuietChange(finish);
    addEventListener("pointerdown", finish, { capture: true, passive: true });
    addEventListener("keydown", finish, { capture: true, passive: true });
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      clearTimeout(timer);
      stopQuiet();
      removeEventListener("pointerdown", finish, true);
      removeEventListener("keydown", finish, true);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [isOpening]);

  return (
    <main
      className={`fl-alone ac-enter ${form ? "has-form" : ""} ${isOpening ? "is-opening" : ""}`}
      ref={setMain}
    >
      <div className="ac-enter-head">
        <Brand />
        <svg
          className="ac-enter-mark"
          viewBox="156 114 222 284"
          preserveAspectRatio="xMaxYMid"
          aria-hidden
        >
          <path className="ac-enter-mark-stem" d={STEM} />
          <path className="ac-enter-mark-bar" d={BAR} />
        </svg>
        <h1 className="ac-enter-title" ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {text && (
          <p className="ac-enter-text" role={announce ? "alert" : undefined}>
            {text}
          </p>
        )}
        {detail && <p className="ac-enter-detail">{detail}</p>}
      </div>
      <div className="ac-enter-panel">{children}</div>
    </main>
  );
}

/** The same as the app shows while it opens. */
export const Opening = () => (
  <main className="ui-opening" aria-busy>
    <p className="ui-wordmark">Formline</p>
    <p role="status">
      <span className="ac-late">One moment…</span>
    </p>
  </main>
);

/** Copies, says so, and if it cannot, selects what is there to be copied. */
export function CopyButton({
  className,
  text,
  shown,
  run,
  onCopied,
  children,
}: {
  className: string;
  text: string;
  /** Where the link stands on screen. */
  shown?: RefObject<HTMLElement | null>;
  /** Shows what went wrong beside its other actions. */
  run: ReturnType<typeof useTask>["run"];
  onCopied?: () => void;
  children: string;
}) {
  const [copied, setCopied] = useState("");
  const done = copied === text;
  return (
    <button
      type="button"
      className={className}
      onClick={() =>
        void run(async () => {
          try {
            await navigator.clipboard.writeText(text);
          } catch {
            const node = shown?.current;
            // Ready for the system's own Copy.
            if (node) getSelection()?.selectAllChildren(node);
            throw new Error(
              node
                ? "Copying didn’t work. The link is selected, so copy it from there."
                : "Copying didn’t work. Copy it from the address bar.",
            );
          }
          setCopied(text);
          onCopied?.();
        })
      }
    >
      {done ? (
        <Check size={18} strokeWidth={2.25} aria-hidden />
      ) : (
        <Copy size={18} strokeWidth={1.8} aria-hidden />
      )}
      {done ? "Copied" : children}
    </button>
  );
}

const STATES: Record<Sent, string> = {
  no: "Link created. Nobody has it yet.",
  copy: "Copied. Now paste it in a message to them.",
  share: "Shared.",
  whatsapp: "Opened in WhatsApp. Check there that it was sent.",
};
/** Where a link that is shown once has got to, as far as this device knows. */
export const LinkState = ({ sent }: { sent: Sent }) => (
  <p className="ad-state" role="status" data-tone={sent === "no" ? "" : "good"}>
    {sent === "no" ? (
      <Clock size={16} strokeWidth={1.8} aria-hidden />
    ) : (
      <Check size={16} strokeWidth={2.25} aria-hidden />
    )}
    <span>{STATES[sent]}</span>
  </p>
);

/** One thing in a list, with what can be done about it beside it. */
export const Item = ({
  icon,
  title,
  detail,
  children,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
}) => (
  <li className="ac-item">
    {icon}
    <div className="ac-item-text">
      <p className="ac-item-title">{title}</p>
      {detail && <p className="ac-item-detail">{detail}</p>}
    </div>
    {children}
  </li>
);

/** A list that starts short, because some have dozens of entries. */
export function ShortList<T>({
  label,
  many,
  all,
  empty,
  children,
}: {
  label: string;
  /** What the entries are called, for "Show all 24 copies". */
  many: string;
  all: T[];
  empty: string;
  children: (one: T) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const short = 3;
  // One more is no longer than the button that would show it.
  const cut = all.length > short + 1;
  return (
    <>
      <ul className="fl-list" aria-label={label}>
        {(cut && !open ? all.slice(0, short) : all).map(children)}
        {!all.length && <li className="ac-empty">{empty}</li>}
      </ul>
      {cut && (
        <button
          className="ac-row is-action"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show fewer" : `Show all ${all.length} ${many}`}
        </button>
      )}
    </>
  );
}

/**
 * How many parts of a screen are there, from the top. The next one waits, with
 * its heading, for those above it: a list can be any length, so nothing below
 * one that is still loading would keep its place, and a tap could go astray.
 */
export const inOrder = (settled: boolean[]) => {
  const waiting = settled.indexOf(false);
  return waiting < 0 ? settled.length : waiting;
};

interface Fetched<T> {
  data: T | null;
  error: string;
  code: string;
  reload: () => Promise<void>;
}
export const isSettled = ({ data, error }: Fetched<unknown>) =>
  data !== null || error !== "";

/** Holds one row's place until the answer is there, or offers another try. */
export function Loaded<T>({
  from: { data, error, code, reload },
  show,
  meanwhile,
  children,
}: {
  from: Fetched<T>;
  show: boolean;
  /** What holds the place, if the answer is not about one plain row high. */
  meanwhile?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  const retry = (
    <Problem
      quiet
      text={
        code === "unreachable" ? "Couldn’t load. Check your connection." : error
      }
      onRetry={() => void reload()}
    />
  );
  if (show && data !== null)
    return (
      <div className="ac-loaded">
        {children(data)}
        {retry}
      </div>
    );
  if (show && error) return retry;
  if (meanwhile) return meanwhile;
  return (
    <p className="ac-reserved" role="status">
      <span className="ac-late">Loading…</span>
    </p>
  );
}

export function NameSheet({
  title,
  label,
  name,
  onSave,
  onClose,
  children,
}: {
  title: string;
  label: string;
  name: string;
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [value, setValue] = useState(name);
  const { busy, error, run } = useTask();
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="ac-sheet-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !value.trim()) return;
          void run(async () => {
            await onSave(value.trim());
            onClose();
          });
        }}
      >
        <label className="ac-field">
          {label}
          <input
            value={value}
            maxLength={60}
            required
            readOnly={busy}
            aria-invalid={!!error || undefined}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        {/* Above the button, which keeps its place at the foot of the sheet. */}
        <Problem text={error} />
        <TaskButton
          submit
          className="ui-primary"
          busy={busy}
          doing="Saving…"
          disabled={!value.trim()}
        >
          Save
        </TaskButton>
        {children}
      </form>
    </Sheet>
  );
}
