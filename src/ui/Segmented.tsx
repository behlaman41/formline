import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { play } from "./motion";

/** Where the plate is, and how it got there. */
interface Plate {
  index: number;
  count: number;
  /** The cell it sits at. A cleared plate fades out where it was. */
  at: number;
  how: "still" | "slide" | "place" | "clear";
}

const follow = (was: Plate, index: number, count: number): Plate => ({
  index,
  count,
  at: index < 0 ? was.at : index,
  how:
    count !== was.count
      ? "still"
      : index < 0
        ? "clear"
        : was.index < 0
          ? "place"
          : "slide",
});

/** Position in cells of a plate whose screen was replaced, and when. */
const left = new Map<string, { at: number; time: number }>();
/** Where the plate of the screen before this one was, if it can go on. */
function carried(carry: string | undefined, index: number) {
  const from = carry && left.get(carry);
  return from && from.at !== index && performance.now() - from.time < 250
    ? from.at
    : null;
}

/** About how wide a letter is, in parts of its size. */
const wide = (letter: string) =>
  /[ijlI.,’']/.test(letter)
    ? 0.27
    : /[frt]/.test(letter)
      ? 0.4
      : /[mwMW]/.test(letter)
        ? 0.88
        : /[A-Z]/.test(letter)
          ? 0.68
          : 0.6;
/** The longest word of all answers. CSS never makes a cell narrower. */
const longest = (labels: readonly string[]) =>
  Math.max(
    0,
    ...labels
      .flatMap((label) => label.split(/\s+/))
      .map((word) => [...word].reduce((sum, letter) => sum + wide(letter), 0)),
  );

/**
 * The rail and its one travelling plate. Changing `index` slides the plate from
 * wherever it is now. Below zero, nothing is chosen.
 */
function Rail({
  index,
  labels,
  carry,
  className = "",
  children,
}: {
  index: number;
  labels: readonly string[];
  /** Lets a rail on the next screen pick the plate up from this one. */
  carry?: string;
  className?: string;
  children: ReactNode;
}) {
  const count = labels.length;
  const plateRef = useRef<HTMLElement>(null);
  const [from] = useState(() => carried(carry, index));
  const [plate, setPlate] = useState<Plate>({
    index,
    count,
    at: Math.max(index, 0),
    how: from === null ? "still" : "slide",
  });
  if (plate.index !== index || plate.count !== count)
    setPlate(follow(plate, index, count));

  useLayoutEffect(() => {
    const el = plateRef.current;
    if (!el || !carry) return;
    left.delete(carry);
    if (from !== null)
      play(
        el,
        [from, index].map((at) => ({ transform: `translateX(${at * 100}%)` })),
        "--t-select",
        "--e-out",
      );
    return () => {
      const { transform, width } = getComputedStyle(el);
      if (parseFloat(width))
        left.set(carry, {
          at:
            transform === "none"
              ? 0
              : new DOMMatrixReadOnly(transform).m41 / parseFloat(width),
          time: performance.now(),
        });
    };
    // Only when the rail itself comes and goes. In between, CSS moves the plate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className={`ui-rail ${className}`}
      style={{ "--cells": count, "--word": longest(labels) } as CSSProperties}
    >
      <i
        ref={plateRef}
        className="ui-plate"
        data-how={plate.how}
        data-empty={plate.index < 0 || undefined}
        // Not in percent: WebKit rounds the plate first, and is 2px off by the
        // fifth cell.
        style={{ transform: `translateX(calc(${plate.at} * var(--one)))` }}
        aria-hidden="true"
      />
      {children}
    </div>
  );
}

/** One of a few short answers, always answered. Arrow keys move the choice. */
export function Segments<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; long?: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={className}>
      <Rail
        index={options.findIndex((o) => o.value === value)}
        labels={options.map((o) => o.label)}
      >
        {options.map((o) => (
          <label className="ui-cell" key={o.value}>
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
      </Rail>
    </div>
  );
}

/**
 * One optional answer. Pressing the chosen one again reports undefined, which
 * the caller may ignore when an answer is required.
 */
export function Choice<T extends string | number | boolean | null>({
  label,
  options,
  value,
  onChange,
  apart,
  className = "",
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  /** Sets the last answer apart, as one of a different kind. */
  apart?: boolean;
  className?: string;
}) {
  const rail = (shown: typeof options) => (
    <Rail
      index={shown.findIndex(([option]) => option === value)}
      labels={shown.map(([, text]) => text)}
    >
      {shown.map(([option, text]) => (
        <button
          key={String(option)}
          type="button"
          className="ui-cell"
          aria-pressed={value === option}
          onClick={() => onChange(value === option ? undefined : option)}
        >
          <span>{text}</span>
        </button>
      ))}
    </Rail>
  );
  return (
    <div
      className={`${apart ? "ui-rails" : ""} ${className}`.trim() || undefined}
      role="group"
      aria-label={label}
    >
      {apart ? (
        <>
          {rail(options.slice(0, -1))}
          {rail(options.slice(-1))}
        </>
      ) : (
        rail(options)
      )}
    </div>
  );
}

/** Sibling views of one screen. Real links, so Back and long press still work. */
export function SegmentLinks({
  label,
  current,
  links,
}: {
  label: string;
  current: string;
  links: readonly { href: string; label: string }[];
}) {
  return (
    <nav aria-label={label}>
      <Rail
        index={links.findIndex((link) => link.href === current)}
        labels={links.map((link) => link.label)}
        carry={label}
      >
        {links.map((link) => (
          <a
            key={link.href}
            className="ui-cell"
            href={link.href}
            aria-current={link.href === current ? "page" : undefined}
          >
            <span>{link.label}</span>
          </a>
        ))}
      </Rail>
    </nav>
  );
}
