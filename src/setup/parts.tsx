import { ArrowLeft, Minus, Plus, X } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import type { Profile } from "../model";

export function Sheet({
  title,
  view,
  onClose,
  onBack,
  footer,
  children,
}: {
  title: string;
  /** Changes when the sheet shows different content, so focus and scroll restart. */
  view: string;
  onClose: () => void;
  onBack?: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const shown = useRef(view);
  const pressedOutside = useRef(false);
  const id = useId();
  useLayoutEffect(() => {
    const el = dialog.current!;
    if (!el.open) el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    scroll.current?.scrollTo(0, 0);
    heading.current?.focus();
  }, [view]);
  return (
    <dialog
      ref={dialog}
      className="fs-dialog"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        (onBack ?? onClose)();
      }}
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedOutside.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fs-sheet">
        <div className="fs-grabber" aria-hidden="true" />
        <div className="fs-sheet-head">
          {onBack && (
            <button
              type="button"
              className="fs-icon-btn fs-sheet-back"
              onClick={onBack}
              aria-label="Back"
            >
              <ArrowLeft size={19} aria-hidden="true" />
            </button>
          )}
          <h2 id={id} ref={heading} tabIndex={-1} className="fs-sheet-title">
            {title}
          </h2>
          <button
            type="button"
            className="fs-icon-btn fs-sheet-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="fs-sheet-scroll" ref={scroll}>
          {children}
        </div>
        {footer && <div className="fs-sheet-foot">{footer}</div>}
      </div>
    </dialog>
  );
}

export function Segments<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; long?: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  const name = useId();
  return (
    <div
      className={`fs-segments ${className}`}
      role="radiogroup"
      aria-label={label}
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
      }}
    >
      {options.map((o) => (
        <label key={o.value} data-value={o.value}>
          <input
            type="radio"
            name={name}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
            aria-label={o.long}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="fs-stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`Fewer ${label.toLowerCase()}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        <Minus size={17} aria-hidden="true" />
      </button>
      <output aria-live="polite">{value}</output>
      <button
        type="button"
        aria-label={`More ${label.toLowerCase()}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus size={17} aria-hidden="true" />
      </button>
    </div>
  );
}

/* Each goal is drawn as the set distribution it produces. */
const bars: Record<Profile["goal"], number[]> = {
  balanced: [20, 20, 20, 20, 20],
  specialize: [13, 28, 13, 28, 13],
  maintain: [12, 12, 12, 12, 12],
};
export function GoalGlyph({ goal }: { goal: Profile["goal"] }) {
  return (
    <svg
      className="fs-goal-glyph"
      width="44"
      height="36"
      viewBox="0 0 44 36"
      aria-hidden="true"
    >
      {bars[goal].map((h, i) => (
        <rect
          key={i}
          className={h > 24 ? "is-tall" : undefined}
          x={3 + i * 8.25}
          y={32 - h}
          width="5"
          height={h}
          rx="1.6"
        />
      ))}
      {goal === "maintain" && (
        <path d="M2 14.5h40" strokeDasharray="3 3" strokeLinecap="round" />
      )}
    </svg>
  );
}
