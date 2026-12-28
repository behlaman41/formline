import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

const TRACK_INSET = 14;
const KNOB_GRAB_RADIUS = 14;
const HORIZONTAL_LEAD = 4;
const VERTICAL_LEAD = 6;
const SETTLE_MS = 90;
const TAP_MS = 120;

export function clampFraction(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0;
  return Math.min(1, Math.max(0, fraction));
}

export function valueToFraction(
  value: number,
  min: number,
  max: number,
): number {
  if (max <= min) return 0;
  return clampFraction((value - min) / (max - min));
}

export function fractionToSnapped(
  fraction: number,
  min: number,
  max: number,
  step: number,
): number {
  const f = clampFraction(fraction);
  if (max <= min) return min;
  const raw = min + f * (max - min);
  const steps = Math.round((raw - min) / step);
  const snapped = min + steps * step;
  return Math.min(max, Math.max(min, Number(snapped.toFixed(6))));
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export interface SliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  label: string;
  valueText?: (value: number) => string;
  ends?: [string, string];
  disabled?: boolean;
  className?: string;
  id?: string;
  /** Called once on release, track tap, keyboard input, or native change. */
  onChange: (value: number) => void;
  /** Called during drag only when the discrete snapped value changes. */
  onPreview?: (value: number) => void;
}

interface GestureState {
  pointerId: number | null;
  mode: "idle" | "pending" | "dragging";
  startX: number;
  startY: number;
  lastX: number;
  laneLeft: number;
  laneWidth: number;
  grabOffset: number;
  nearKnob: boolean;
  completedRelease: boolean;
}

const IDLE_GESTURE: GestureState = {
  pointerId: null,
  mode: "idle",
  startX: 0,
  startY: 0,
  lastX: 0,
  laneLeft: 0,
  laneWidth: 1,
  grabOffset: 0,
  nearKnob: false,
  completedRelease: false,
};

export default function Slider({
  value,
  min,
  max,
  step = 1,
  label,
  valueText,
  ends,
  disabled = false,
  className,
  id,
  onChange,
  onPreview,
}: SliderProps) {
  const [shown, setShown] = useState(value);
  const [engaged, setEngaged] = useState(false);
  const [active, setActive] = useState(false);

  const laneRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbWrapRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const hitRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const gestureRef = useRef<GestureState>({ ...IDLE_GESTURE });
  const activePointersRef = useRef<Set<number>>(new Set());
  const laneWidthRef = useRef(0);
  const visualFractionRef = useRef(valueToFraction(value, min, max));
  const lastShownRef = useRef(value);
  const rafRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const settleGenRef = useRef(0);
  const settlingToRef = useRef<{ value: number; fraction: number } | null>(
    null,
  );
  const committedRef = useRef(value);
  committedRef.current = value;

  const propsRef = useRef({
    min,
    max,
    step,
    disabled,
    valueText,
    onChange,
    onPreview,
  });
  propsRef.current = {
    min,
    max,
    step,
    disabled,
    valueText,
    onChange,
    onPreview,
  };

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const cancelRaf = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const measureLane = useCallback(() => {
    const lane = laneRef.current;
    if (!lane) return { left: 0, width: 0 };
    const rect = lane.getBoundingClientRect();
    laneWidthRef.current = rect.width;
    return { left: rect.left, width: rect.width };
  }, []);

  const applyTransform = useCallback(
    (fraction: number, transition: string, widthOverride?: number) => {
      const f = clampFraction(fraction);
      visualFractionRef.current = f;
      const w = widthOverride ?? laneWidthRef.current;
      const thumbWrap = thumbWrapRef.current;
      const fill = fillRef.current;
      if (thumbWrap) {
        thumbWrap.style.transition = transition;
        thumbWrap.style.transform = `translate3d(${f * w}px, 0, 0)`;
      }
      if (fill) {
        fill.style.transition = transition;
        fill.style.transform = `scaleX(${f})`;
      }
    },
    [],
  );

  const finishSettle = useCallback(
    (fraction: number) => {
      clearSettleTimer();
      settleGenRef.current += 1;
      settlingToRef.current = null;
      applyTransform(fraction, "none");
      if (gestureRef.current.pointerId === null) {
        setActive(false);
      }
    },
    [applyTransform, clearSettleTimer],
  );

  const animateTo = useCallback(
    (
      targetValue: number,
      targetFraction: number,
      durationMs: number,
      easingVar: string,
      widthOverride?: number,
    ) => {
      clearSettleTimer();
      settleGenRef.current += 1;
      const gen = settleGenRef.current;
      const delta = Math.abs(targetFraction - visualFractionRef.current);
      if (prefersReducedMotion() || delta < 1e-4) {
        settlingToRef.current = null;
        applyTransform(targetFraction, "none", widthOverride);
        setActive(false);
        return;
      }
      settlingToRef.current = { value: targetValue, fraction: targetFraction };
      setActive(true);
      const transition = `transform ${durationMs}ms ${easingVar}`;
      applyTransform(targetFraction, transition, widthOverride);
      const thumbWrap = thumbWrapRef.current;
      const complete = () => {
        if (settleGenRef.current !== gen) return;
        clearSettleTimer();
        thumbWrap?.removeEventListener("transitionend", onEnd);
        settlingToRef.current = null;
        applyTransform(targetFraction, "none");
        if (gestureRef.current.pointerId === null) {
          setActive(false);
        }
      };
      const onEnd = (e: TransitionEvent) => {
        if (e.propertyName === "transform") complete();
      };
      thumbWrap?.addEventListener("transitionend", onEnd);
      settleTimerRef.current = window.setTimeout(complete, durationMs + 10);
    },
    [applyTransform, clearSettleTimer],
  );

  /** Updates discrete value on the DOM without re-rendering React during drag. */
  const previewValue = useCallback((next: number) => {
    if (lastShownRef.current === next) return;
    lastShownRef.current = next;
    const input = inputRef.current;
    if (input) {
      input.value = String(next);
      const { valueText: fmt } = propsRef.current;
      if (fmt) input.setAttribute("aria-valuetext", fmt(next));
    }
    propsRef.current.onPreview?.(next);
  }, []);

  const updateShown = useCallback((next: number) => {
    lastShownRef.current = next;
    setShown(next);
    propsRef.current.onPreview?.(next);
  }, []);

  const commitImmediate = useCallback(
    (next: number) => {
      const { min: lo, max: hi, step: st } = propsRef.current;
      const clamped = fractionToSnapped(
        valueToFraction(next, lo, hi),
        lo,
        hi,
        st,
      );
      const f = valueToFraction(clamped, lo, hi);
      finishSettle(f);
      updateShown(clamped);
      if (clamped !== committedRef.current) {
        propsRef.current.onChange(clamped);
      }
    },
    [finishSettle, updateShown],
  );

  const restoreCommitted = useCallback(() => {
    cancelRaf();
    clearSettleTimer();
    settleGenRef.current += 1;
    settlingToRef.current = null;
    const committed = committedRef.current;
    const { min: lo, max: hi } = propsRef.current;
    const f = valueToFraction(committed, lo, hi);
    gestureRef.current = { ...IDLE_GESTURE };
    setEngaged(false);
    setActive(false);
    applyTransform(f, "none");
    updateShown(committed);
  }, [applyTransform, cancelRaf, clearSettleTimer, updateShown]);

  // Measure on mount and resize only; keep thumb aligned before first paint.
  useLayoutEffect(() => {
    const { width } = measureLane();
    const f = valueToFraction(value, min, max);
    if (gestureRef.current.pointerId === null) {
      if (settlingToRef.current && settlingToRef.current.value === value) {
        // Keep the in-flight release/tap settle animation running.
      } else {
        settlingToRef.current = null;
        clearSettleTimer();
        applyTransform(f, "none", width);
        if (lastShownRef.current !== value) {
          lastShownRef.current = value;
          setShown(value);
        }
      }
    }
  }, [value, min, max, measureLane, applyTransform, clearSettleTimer]);

  useEffect(() => {
    const lane = laneRef.current;
    if (!lane || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const { width } = measureLane();
      if (gestureRef.current.pointerId !== null) {
        const rect = lane.getBoundingClientRect();
        gestureRef.current.laneLeft = rect.left;
        gestureRef.current.laneWidth = Math.max(1, rect.width);
      }
      if (settlingToRef.current) {
        finishSettle(settlingToRef.current.fraction);
      } else {
        applyTransform(visualFractionRef.current, "none", width);
      }
    });
    ro.observe(lane);
    return () => ro.disconnect();
  }, [applyTransform, finishSettle, measureLane]);

  // Cancel spatial settle immediately if reduced-motion preference turns on mid-flight.
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    )
      return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChangeMotion = () => {
      if (mq.matches && settlingToRef.current) {
        finishSettle(settlingToRef.current.fraction);
      }
    };
    mq.addEventListener?.("change", onChangeMotion);
    return () => mq.removeEventListener?.("change", onChangeMotion);
  }, [finishSettle]);

  // Track window pointerup/cancel so a second finger lifting outside the slider
  // can never leave a stale pointer ID in activePointersRef.
  useEffect(() => {
    const dropPointer = (e: globalThis.PointerEvent) => {
      activePointersRef.current.delete(e.pointerId);
    };
    window.addEventListener("pointerup", dropPointer, true);
    window.addEventListener("pointercancel", dropPointer, true);
    return () => {
      window.removeEventListener("pointerup", dropPointer, true);
      window.removeEventListener("pointercancel", dropPointer, true);
    };
  }, []);

  // Cleanup on unmount and visibility loss.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && gestureRef.current.pointerId !== null) {
        activePointersRef.current.clear();
        restoreCommitted();
      } else if (document.hidden && settlingToRef.current) {
        finishSettle(settlingToRef.current.fraction);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      cancelRaf();
      clearSettleTimer();
    };
  }, [cancelRaf, clearSettleTimer, finishSettle, restoreCommitted]);

  const flushDragFrame = useCallback(() => {
    rafRef.current = null;
    const g = gestureRef.current;
    if (g.mode !== "dragging" || g.pointerId === null) return;
    const { min: lo, max: hi, step: st } = propsRef.current;
    const f = clampFraction(
      (g.lastX - g.grabOffset - g.laneLeft) / g.laneWidth,
    );
    applyTransform(f, "none", g.laneWidth);
    const snapped = fractionToSnapped(f, lo, hi, st);
    previewValue(snapped);
  }, [applyTransform, previewValue]);

  const scheduleDragFrame = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(flushDragFrame);
  }, [flushDragFrame]);

  const releaseCaptureSafe = (pointerId: number) => {
    const hit = hitRef.current;
    if (!hit) return;
    try {
      if (hit.hasPointerCapture?.(pointerId)) {
        hit.releasePointerCapture(pointerId);
      }
    } catch {
      // Capture may already have been released.
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (propsRef.current.disabled) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    activePointersRef.current.add(e.pointerId);

    // Second finger cancels an in-progress drag (e.g. pinch-zoom).
    if (activePointersRef.current.size > 1) {
      if (gestureRef.current.pointerId !== null) {
        const activeId = gestureRef.current.pointerId;
        restoreCommitted();
        releaseCaptureSafe(activeId);
      }
      return;
    }

    if (!e.isPrimary) return;

    const hit = hitRef.current;
    if (!hit) return;
    const box = hit.getBoundingClientRect();
    const laneLeft = box.left + TRACK_INSET;
    const laneWidth = Math.max(1, box.width - TRACK_INSET * 2);
    laneWidthRef.current = laneWidth;

    // If regrabbing mid-settle, capture the actual interpolated thumb center once.
    let currentF = visualFractionRef.current;
    if (settlingToRef.current && thumbRef.current) {
      const thumbRect = thumbRef.current.getBoundingClientRect();
      const midCenterX = thumbRect.left + thumbRect.width / 2;
      currentF = clampFraction((midCenterX - laneLeft) / laneWidth);
      clearSettleTimer();
      settleGenRef.current += 1;
      settlingToRef.current = null;
      applyTransform(currentF, "none", laneWidth);
    }

    const thumbCenterX = laneLeft + currentF * laneWidth;
    const nearKnob = Math.abs(e.clientX - thumbCenterX) <= KNOB_GRAB_RADIUS;
    const grabOffset = nearKnob ? e.clientX - thumbCenterX : 0;

    gestureRef.current = {
      pointerId: e.pointerId,
      mode: "pending",
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      laneLeft,
      laneWidth,
      grabOffset,
      nearKnob,
      completedRelease: false,
    };

    try {
      hit.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic events in tests may not support pointer capture.
    }

    setEngaged(true);
    setActive(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    if (g.mode === "pending") {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      if (Math.abs(dy) > VERTICAL_LEAD && Math.abs(dy) > Math.abs(dx)) {
        const id = g.pointerId;
        restoreCommitted();
        releaseCaptureSafe(id);
        return;
      }
      if (Math.abs(dx) > HORIZONTAL_LEAD) {
        g.mode = "dragging";
        g.lastX = e.clientX;
        scheduleDragFrame();
      }
      return;
    }

    if (g.mode === "dragging") {
      g.lastX = e.clientX;
      scheduleDragFrame();
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    cancelRaf();
    g.completedRelease = true;
    const { min: lo, max: hi, step: st } = propsRef.current;
    const mode = g.mode;
    const laneLeft = g.laneLeft;
    const laneWidth = g.laneWidth;
    const grabOffset = g.grabOffset;
    const nearKnob = g.nearKnob;

    gestureRef.current = { ...IDLE_GESTURE, completedRelease: true };
    releaseCaptureSafe(e.pointerId);
    setEngaged(false);

    if (mode === "dragging") {
      // Consume the final coordinate even if an animation frame was queued.
      const finalF = clampFraction(
        (e.clientX - grabOffset - laneLeft) / laneWidth,
      );
      const snapped = fractionToSnapped(finalF, lo, hi, st);
      const snappedF = valueToFraction(snapped, lo, hi);
      updateShown(snapped);
      animateTo(snapped, snappedF, SETTLE_MS, "var(--e-enter)", laneWidth);
      if (snapped !== committedRef.current) {
        propsRef.current.onChange(snapped);
      }
      return;
    }

    // Valid tap without horizontal drag.
    if (nearKnob) {
      // Tapping the thumb itself keeps the current value without jiggling.
      const currentVal = committedRef.current;
      const currentF = valueToFraction(currentVal, lo, hi);
      animateTo(currentVal, currentF, SETTLE_MS, "var(--e-enter)", laneWidth);
      return;
    }

    const tapF = clampFraction((e.clientX - laneLeft) / laneWidth);
    const snapped = fractionToSnapped(tapF, lo, hi, st);
    const snappedF = valueToFraction(snapped, lo, hi);
    updateShown(snapped);
    animateTo(snapped, snappedF, TAP_MS, "var(--e-out)", laneWidth);
    if (snapped !== committedRef.current) {
      propsRef.current.onChange(snapped);
    }
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;
    restoreCommitted();
    releaseCaptureSafe(e.pointerId);
  };

  const handleLostPointerCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;
    // Ignore expected capture loss after a completed release.
    if (g.completedRelease) {
      g.completedRelease = false;
      return;
    }
    if (g.pointerId === e.pointerId) {
      restoreCommitted();
    }
  };

  const handleNativeChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (propsRef.current.disabled) return;
    const next = Number(e.currentTarget.value);
    if (!Number.isFinite(next)) return;
    commitImmediate(next);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (propsRef.current.disabled) return;
    const { min: lo, max: hi, step: st } = propsRef.current;
    const pageStep = st * 2;
    let next: number | null = null;
    if (e.key === "PageUp")
      next = Math.min(hi, lastShownRef.current + pageStep);
    else if (e.key === "PageDown")
      next = Math.max(lo, lastShownRef.current - pageStep);
    else if (e.key === "Home") next = lo;
    else if (e.key === "End") next = hi;
    if (next === null) return;
    e.preventDefault();
    commitImmediate(next);
  };

  const classes = [
    "fl-slider",
    engaged && "is-engaged",
    active && "is-active",
    disabled && "is-disabled",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes}>
      <div className="fl-slider-control">
        <input
          ref={inputRef}
          id={id}
          className="fl-slider-input"
          type="range"
          min={min}
          max={max}
          step={step}
          value={shown}
          disabled={disabled}
          aria-label={label}
          aria-valuetext={valueText ? valueText(shown) : undefined}
          onChange={handleNativeChange}
          onKeyDown={handleKeyDown}
        />
        <div className="fl-slider-lane" ref={laneRef} aria-hidden="true">
          <div className="fl-slider-rail">
            <div className="fl-slider-fill" ref={fillRef} />
          </div>
          <div className="fl-slider-thumb-wrap" ref={thumbWrapRef}>
            <span className="fl-slider-halo" />
            <span className="fl-slider-thumb" ref={thumbRef} />
          </div>
        </div>
        <div
          className="fl-slider-hit"
          ref={hitRef}
          aria-hidden="true"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handleLostPointerCapture}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      </div>
      {ends && (
        <div className="fl-slider-ends" aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      )}
    </div>
  );
}
