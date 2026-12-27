import { ChevronLeft, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import { go } from "./route";

export function Page({
  title,
  meta,
  back,
  action,
  footer,
  children,
}: {
  title: string;
  meta?: ReactNode;
  back?: { page: string; label: string };
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <main className="fl-page">
      <div className="fl-scroll">
        <div className="fl-column">
          <header className="fl-bar">
            {back ? (
              <button className="fl-back" onClick={() => go(back.page)}>
                <ChevronLeft size={20} aria-hidden />
                {back.label}
              </button>
            ) : (
              <span className="fl-brand">Formline</span>
            )}
            {action}
          </header>
          <h1 className="fl-title" ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {meta && <p className="fl-meta">{meta}</p>}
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

/** Native dialog: focus stays inside, Escape closes, focus returns on close. */
export function Sheet({
  title,
  onClose,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    const opener = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="fl-sheet"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => event.target === dialog.current && onClose()}
    >
      <div className="fl-sheet-body">
        <div className="fl-sheet-head">
          <h2 id={id}>{title}</h2>
          <button className="fl-icon" onClick={onClose} aria-label="Close">
            <X size={18} aria-hidden />
          </button>
        </div>
        <div className="fl-sheet-scroll">{children}</div>
        {footer && <div className="fl-sheet-foot">{footer}</div>}
      </div>
    </dialog>
  );
}
