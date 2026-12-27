import {
  AlertCircle,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { Sheet } from "../app/ui";
import { useTask } from "./context";

/**
 * In-flow notice bar that shares viewport height with `.fl-app` / `.fs` via a
 * class on `#root` (avoiding WebKit's dynamic `:has()` invalidation bug).
 */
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
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    const parent = node?.parentElement;
    if (!node || !parent) return;
    parent.classList.add("ac-has-notice");
    return () => {
      const other = Array.from(parent.children).some(
        (el) => el !== node && el.classList.contains("ac-notice"),
      );
      if (!other) parent.classList.remove("ac-has-notice");
    };
  }, []);
  return (
    <aside
      ref={ref}
      className={`ac-notice is-${tone}`}
      data-tone={tone}
      aria-label={label}
    >
      <div className="ac-notice-inner">
        <div className="ac-notice-copy">
          {tone === "problem" ? (
            <ShieldAlert size={16} strokeWidth={2.1} aria-hidden />
          ) : tone === "update" ? (
            <RefreshCw size={16} strokeWidth={2.1} aria-hidden />
          ) : (
            <TriangleAlert size={16} strokeWidth={2.1} aria-hidden />
          )}
          <p role={tone === "update" ? "status" : undefined}>{text}</p>
        </div>
        <div className="ac-notice-actions">{children}</div>
      </div>
    </aside>
  );
}

export const Problem = ({ text }: { text: string }) =>
  text ? (
    <p className="ac-error" role="alert">
      <AlertCircle size={17} strokeWidth={2.1} aria-hidden />
      <span>{text}</span>
    </p>
  ) : null;

/** A screen with nothing else on it, for everything before the app itself. */
export const Alone = ({
  icon,
  iconTone = "default",
  title,
  text,
  children,
  footer,
}: {
  icon?: ReactNode;
  iconTone?: "default" | "attention";
  title: string;
  text?: string;
  children?: ReactNode;
  footer?: ReactNode;
}) => (
  <main className="fl-alone ac-enter">
    <div className="ac-enter-head">
      <p className="ac-brand">
        <span className="ac-brand-mark" aria-hidden />
        Formline
      </p>
      {icon && (
        <div
          className={`ac-enter-icon ${iconTone === "attention" ? "is-attention" : ""}`}
          aria-hidden
        >
          {icon}
        </div>
      )}
      <h1 className="fl-title">{title}</h1>
      {text && <p className="fl-lead">{text}</p>}
    </div>
    {children}
    {footer && <div className="ac-enter-foot">{footer}</div>}
  </main>
);

/** One thing in a list, with what can be done about it. */
export const Item = ({
  title,
  detail,
  badge,
  meta,
  numericTitle = false,
  children,
}: {
  title: ReactNode;
  detail?: ReactNode;
  badge?: ReactNode;
  meta?: ReactNode;
  numericTitle?: boolean;
  children?: ReactNode;
}) => (
  <li className="ac-item">
    <div className="ac-item-head">
      <p className={`ac-item-title ${numericTitle ? "is-num" : ""}`}>{title}</p>
      {badge && <span className="ac-pill">{badge}</span>}
    </div>
    {detail && <p className="ac-item-detail">{detail}</p>}
    {meta && <p className="ac-item-meta">{meta}</p>}
    {children && <div className="ac-actions">{children}</div>}
  </li>
);

export function NameSheet({
  title,
  label,
  name,
  onSave,
  onClose,
}: {
  title: string;
  label: string;
  name: string;
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(name);
  const { busy, error, run } = useTask();
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="ac-sheet-form"
        onSubmit={(event) => {
          event.preventDefault();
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
            disabled={busy}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <Problem text={error} />
        <button className="fl-primary" disabled={busy || !value.trim()}>
          Save
        </button>
      </form>
    </Sheet>
  );
}
