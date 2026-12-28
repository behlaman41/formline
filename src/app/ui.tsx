import { ChevronLeft } from "lucide-react";
import { useId, useRef } from "react";
import type { ReactNode } from "react";
import { fit, usePane } from "../ui/pane";
import { backName, goBack } from "./route";

export { Sheet } from "../ui/Sheet";

export function Page({
  className = "",
  title,
  beside,
  meta,
  back,
  action,
  footer,
  pinned,
  children,
}: {
  className?: string;
  title: string;
  /** An action on the title itself, level with it. */
  beside?: ReactNode;
  meta?: ReactNode;
  /**
   * The logical parent. Back leads to where the person came from instead. With
   * `go`, it is a step inside the same screen, and its label can change.
   */
  back?: { page: string; label: string } | { go: () => void; label: ReactNode };
  action?: ReactNode;
  footer?: ReactNode;
  /** A selector for the content below it. It stays in view while that scrolls. */
  pinned?: ReactNode;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const edge = useRef<HTMLDivElement>(null);
  usePane(scroller, heading, edge);
  // Fixed while the screen is there, although a visit can lose its origin.
  const label = useRef(
    back && "page" in back && (backName(back.page) ?? back.label),
  );
  const name = (
    <h1 className="fl-title" ref={heading} tabIndex={-1}>
      {title}
    </h1>
  );
  return (
    <main className={`fl-page ${className}`.trim()}>
      {back && (
        <header className="fl-bar">
          <div className="fl-column">
            <button
              type="button"
              className="fl-back"
              onClick={() => ("go" in back ? back.go() : goBack(back.page))}
            >
              <ChevronLeft size={22} strokeWidth={1.8} aria-hidden />
              {"go" in back ? back.label : label.current}
            </button>
            {action}
          </div>
        </header>
      )}
      <div className="fl-scroll" ref={scroller} data-pane>
        <div className="fl-column" ref={fitPane}>
          {beside ? (
            <div className="fl-title-row">
              {name}
              {beside}
            </div>
          ) : (
            name
          )}
          {meta && <p className="fl-meta">{meta}</p>}
          <div ref={edge} />
          {pinned && <div className="fl-pinned">{pinned}</div>}
          {children}
        </div>
      </div>
      {footer && (
        <div className="fl-footer">
          <div className="fl-column">{footer}</div>
        </div>
      )}
    </main>
  );
}

/** For the only child of a scroller. */
export const fitPane = (node: HTMLElement | null) =>
  fit(node?.parentElement ?? null);

export function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="fl-section" aria-labelledby={id}>
      <div className="fl-section-head">
        <h2 id={id}>{title}</h2>
        {hint && <span>{hint}</span>}
      </div>
      {children}
    </section>
  );
}
