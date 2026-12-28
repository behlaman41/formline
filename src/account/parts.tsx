import {
  AlertCircle,
  Check,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { here } from "../app/route";
import { Sheet } from "../app/ui";
import { focusQuietly } from "../ui/focus";
import { fit } from "../ui/pane";
import { useTask } from "./context";

/** A notice that stays until it is dealt with, in the shell's own row. */
export function NoticeBar({
  tone,
  label = "Account notice",
  text,
  children,
}: {
  tone: "attention" | "problem" | "update";
  label?: string;
  text: string;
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
      className={`ac-notice is-${tone}`}
      data-tone={tone}
      aria-label={label}
    >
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
      {busy && <i className="ui-spinner" aria-hidden />}
      {busy ? doing : children}
    </button>
  );
}

const Brand = () => (
  <p className="ac-brand">
    <svg viewBox="0 0 512 512" width="28" height="28" aria-hidden>
      <rect width="512" height="512" rx="128" />
      <path d="M178 376V204a68 68 0 0 1 68-68h110M256 256h64" />
    </svg>
    Formline
  </p>
);

/** What the app is for, shown where a tall screen has room to spare. */
const Glimpse = () => (
  <div className="ac-glimpse" aria-hidden>
    <div className="ac-glimpse-card">
      <p>Bench Press</p>
      <ol>
        {[8, 8, 0].map((reps, i) => (
          <li key={i} className={reps ? "is-done" : undefined}>
            <i>{i + 1}</i>
            <span>
              <b>62.5</b> kg <s>×</s> <b>{reps || 8}</b>
            </span>
            {reps > 0 && <Check size={16} strokeWidth={2.5} />}
          </li>
        ))}
      </ol>
    </div>
  </div>
);

/**
 * A screen with nothing else on it, for everything before the app itself.
 * It hangs from the top, so nothing moves when a message comes below.
 */
export function Alone({
  title,
  text,
  glimpse = false,
  children,
}: {
  title: string;
  text?: string;
  glimpse?: boolean;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (here().move !== "none") focusQuietly(heading.current!);
  }, []);
  return (
    <main className="fl-alone ac-enter" ref={fit}>
      <Brand />
      <h1 className="ac-enter-title" ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {text && <p className="ac-enter-text">{text}</p>}
      {children}
      {glimpse && <Glimpse />}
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

/** One thing in a list, with what can be done about it beside it. */
export const Item = ({
  title,
  detail,
  children,
}: {
  title: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
}) => (
  <li className="ac-item">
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
 * How many parts of a screen may show what they fetched. Each waits for those
 * above it, so nothing that is already there moves when an answer comes late.
 */
export function useInOrder(settled: boolean[]): number {
  const [late, setLate] = useState(false);
  const most = useRef(0);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 3000);
    return () => clearTimeout(timer);
  }, []);
  const waiting = settled.indexOf(false);
  most.current = Math.max(most.current, waiting < 0 ? settled.length : waiting);
  return late ? settled.length : most.current;
}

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
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <TaskButton
          submit
          className="ui-primary"
          busy={busy}
          doing="Saving…"
          disabled={!value.trim()}
        >
          Save
        </TaskButton>
        <Problem text={error} />
        {children}
      </form>
    </Sheet>
  );
}
