import { ChevronLeft } from "lucide-react";
import { useId, useRef } from "react";
import type { ReactNode } from "react";
import { fit, usePane } from "../ui/pane";
import { backName, goBack } from "./route";

export { Sheet } from "../ui/Sheet";

export function Page({
  title,
  meta,
  back,
  action,
  footer,
  pinned,
  children,
}: {
  title: string;
  meta?: ReactNode;
  /** The logical parent. Back leads to where the person came from instead. */
  back?: { page: string; label: string };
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
  const label = useRef(back && (backName(back.page) ?? back.label));
  return (
    <main className="fl-page">
      {back && (
        <header className="fl-bar">
          <div className="fl-column">
            <button className="fl-back" onClick={() => goBack(back.page)}>
              <ChevronLeft size={22} strokeWidth={1.8} aria-hidden />
              {label.current}
            </button>
            {action}
          </div>
        </header>
      )}
      <div className="fl-scroll" ref={scroller} data-pane>
        <div className="fl-column" ref={fitPane}>
          <h1 className="fl-title" ref={heading} tabIndex={-1}>
            {title}
          </h1>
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
