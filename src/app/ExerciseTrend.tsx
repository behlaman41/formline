import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { exercise } from "../model";
import type { LoggedSet } from "../model";
import { Segments } from "../ui/Segmented";
import { useKept } from "../ui/pane";
import { useApp } from "./context";
import {
  at,
  comparisonRuns,
  dateText,
  loadText,
  muscleName,
  number,
  plural,
  setText,
  trend,
} from "./data";
import type { Point } from "./data";
import { go } from "./route";
import { Page, Section } from "./ui";

export type Metric = "weight" | "reps" | "work";
const metrics: Record<
  Metric,
  { label: string; unit: string; note: string; of: (p: Point) => number }
> = {
  weight: {
    label: "Weight",
    unit: "kg",
    note: "Heaviest complete set",
    of: (p) => p.top.kg,
  },
  reps: {
    label: "Reps",
    unit: "reps",
    note: "Reps on the heaviest set",
    of: (p) => p.top.reps,
  },
  work: {
    label: "Total work",
    unit: "kg",
    note: "Weight × reps, all sets",
    of: (p) => p.work,
  },
};

/**
 * Group identical, equivalent sets as "4 sets of 60 kg × 6".
 * Never merge partial, unequal, stopped, or changed-effort sets.
 */
export function summarizeSets(
  sets: LoggedSet[],
  id: string,
):
  | { grouped: true; text: string }
  | { grouped: false; items: { text: string; partial: boolean }[] } {
  if (sets.length > 1) {
    const first = sets[0]!;
    const identical =
      !first.partial &&
      !first.sides &&
      !first.stop &&
      sets.every(
        (s) =>
          !s.partial &&
          !s.sides &&
          !s.stop &&
          s.kg === first.kg &&
          s.reps === first.reps &&
          s.rir === first.rir,
      );
    if (identical) {
      return {
        grouped: true,
        text: `${sets.length} sets of ${setText(first, id)}`,
      };
    }
  }
  return {
    grouped: false,
    items: sets.map((s) => ({ text: setText(s, id), partial: !!s.partial })),
  };
}

/**
 * Lead comparison sentence for the selected measure across the latest
 * uninterrupted comparison run. Returns null when no valid pair exists.
 */
export function trendLead(
  runs: Point[][],
  metric: Metric,
  id: string,
): { text: string; up: boolean } | null {
  const normal = runs.at(-1) ?? [];
  if (normal.length < 2) return null;
  const first = normal[0]!;
  const latest = normal.at(-1)!;
  const since = dateText(at(first.session));

  if (metric === "weight") {
    const diff = latest.top.kg - first.top.kg;
    const current = loadText(latest.top.kg, id);
    const delta =
      diff === 0
        ? "unchanged"
        : `${diff > 0 ? "+" : "−"}${number(Math.abs(diff))} kg`;
    return { text: `${current} · ${delta} since ${since}`, up: diff > 0 };
  }
  if (metric === "reps") {
    const diff = latest.top.reps - first.top.reps;
    const current = plural(latest.top.reps, "rep");
    const delta =
      diff === 0
        ? "unchanged"
        : `${diff > 0 ? "+" : "−"}${plural(Math.abs(diff), "rep")}`;
    return { text: `${current} · ${delta} since ${since}`, up: diff > 0 };
  }
  const diff = latest.work - first.work;
  const current = `${number(latest.work)} kg total work`;
  const delta =
    diff === 0
      ? "unchanged"
      : `${diff > 0 ? "+" : "−"}${number(Math.abs(diff))} kg`;
  return { text: `${current} · ${delta} since ${since}`, up: diff > 0 };
}

const EverySetList = memo(function EverySetList({
  points,
  id,
}: {
  points: Point[];
  id: string;
}) {
  const rows = useMemo(
    () =>
      [...points].reverse().map(({ session, sets }) => ({
        session,
        date: dateText(at(session)),
        summary: summarizeSets(sets, id),
      })),
    [points, id],
  );
  return (
    <Section title="Every set" hint={plural(points.length, "workout")}>
      <ul className="fl-card fl-list fl-history-list">
        {rows.map(({ session, date, summary }) => (
          <li key={session.id} data-item={session.id}>
            <button
              className="fl-row fl-history-row"
              onClick={() => go("session", session.id)}
            >
              <span className="fl-row-date fl-num">{date}</span>
              <span className="fl-row-text">
                {summary.grouped ? (
                  <strong className="fl-num">{summary.text}</strong>
                ) : (
                  <strong className="fl-num fl-sets">
                    {summary.items.map((item, i) => (
                      <span key={i}>
                        {item.text}
                        {item.partial && " (partial)"}
                      </span>
                    ))}
                  </strong>
                )}
                <span>
                  {session.name}
                  {session.deload && " · Deload"}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
});

export function ExerciseTrend({ id }: { id: string }) {
  const { state } = useApp();
  const item = exercise(id);
  const points = useMemo(() => trend(state.history, id), [state.history, id]);
  const loaded = useMemo(() => points.some((p) => p.top.kg > 0), [points]);
  const available = useMemo<Metric[]>(
    () => (loaded ? ["weight", "reps", "work"] : ["reps"]),
    [loaded],
  );
  const [keptMetric, setMetric] = useKept<Metric>(
    "metric",
    loaded ? "weight" : "reps",
  );
  const metric: Metric = available.includes(keptMetric)
    ? keptMetric
    : available[0]!;
  const runs = useMemo(() => comparisonRuns(points, id), [points, id]);
  const lead = useMemo(
    () => (points.length > 1 ? trendLead(runs, metric, id) : null),
    [points.length, runs, metric, id],
  );

  return (
    <Page
      title={item.name}
      back={{ page: "exercises", label: "Exercises" }}
      meta={`${muscleName(item.muscleGroup)} · ${item.repLow}–${item.repHigh} reps${item.isUnilateral ? " each side" : ""}`}
    >
      {points.length === 0 && (
        <div className="fl-empty">
          <p>No complete sets yet.</p>
        </div>
      )}
      {points.length > 1 && (
        <>
          {available.length > 1 && (
            <Segments
              className="fl-segment"
              label="Measure"
              value={metric}
              options={available.map((key) => ({
                value: key,
                label: metrics[key].label,
              }))}
              onChange={setMetric}
            />
          )}
          {lead && (
            <p className={`fl-trend-lead fl-num${lead.up ? " is-up" : ""}`}>
              {lead.text}
            </p>
          )}
          <Chart
            points={points}
            metric={metric}
            available={available}
            runs={runs}
          />
          {runs.length > 1 && (
            <p className="fl-hint">
              The line breaks where earlier exercises, planned sets or effort
              changed. Only the latest stretch is compared.
            </p>
          )}
          {item.isUnilateral && metric !== "weight" && (
            <p className="fl-hint">
              {metric === "reps"
                ? "Reps show the lower count when sides differ."
                : "Total work includes both sides."}
            </p>
          )}
        </>
      )}
      {points.length > 0 && <EverySetList points={points} id={id} />}
    </Page>
  );
}

/** Round axis steps that cover the data without starting at a misleading edge. */
export function ticks(low: number, high: number): number[] {
  const span = high - low || Math.max(Math.abs(high) * 0.1, 2);
  const power = 10 ** Math.floor(Math.log10(span / 2));
  const step = [1, 2, 2.5, 5, 10]
    .map((n) => n * power)
    .find((n) => span / n <= 3)!;
  const from = Math.max(
    0,
    Math.floor(low / step) * step - (low === high ? step : 0),
  );
  const out = [from];
  while (out.at(-1)! < high) out.push(+(from + step * out.length).toFixed(6));
  if (low === high && out.at(-1) === high) out.push(+(high + step).toFixed(6));
  return out;
}

const CHART_HEIGHT = 190;
const HORIZONTAL_LEAD = 4;
const VERTICAL_LEAD = 6;

interface DragGesture {
  pointerId: number | null;
  mode: "idle" | "pending" | "dragging";
  startX: number;
  startY: number;
  lastX: number;
  svgLeft: number;
  completedRelease: boolean;
}

const IDLE_DRAG: DragGesture = {
  pointerId: null,
  mode: "idle",
  startX: 0,
  startY: 0,
  lastX: 0,
  svgLeft: 0,
  completedRelease: false,
};

function Chart({
  points,
  metric,
  available,
  runs,
}: {
  points: Point[];
  metric: Metric;
  available: Metric[];
  runs: Point[][];
}) {
  const { of, unit, note, label } = metrics[metric];
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const crossRef = useRef<HTMLDivElement>(null);
  const selectedDotRef = useRef<HTMLSpanElement>(null);
  const valueNumRef = useRef<HTMLSpanElement>(null);
  const dateTextRef = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(320);
  const [grow, setGrow] = useState(1);
  const [picked, setPicked] = useKept("picked", points.length - 1);

  const safePicked = Math.min(Math.max(0, picked), points.length - 1);
  const pickedRef = useRef(safePicked);
  pickedRef.current = safePicked;

  const gestureRef = useRef<DragGesture>({ ...IDLE_DRAG });
  const activePointersRef = useRef<Set<number>>(new Set());
  const dragXRef = useRef<number | null>(null);

  // Measure before first paint and on resize only — never during drag.
  useLayoutEffect(() => {
    const node = boxRef.current;
    if (!node) return;
    const measure = () => {
      const next = Math.round(node.clientWidth);
      // The labels follow the person's text size, so their room does too.
      setGrow(
        parseFloat(getComputedStyle(document.documentElement).fontSize) / 16,
      );
      if (next > 0) setWidth((prev) => (prev === next ? prev : next));
      if (gestureRef.current.pointerId !== null) {
        const rect =
          svgRef.current?.getBoundingClientRect() ??
          node.getBoundingClientRect();
        gestureRef.current.svgLeft = rect.left;
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);

  // Keep Y-axis margin identical across every measure so switching metrics
  // never shifts the plot box horizontally.
  const padLeft = useMemo(() => {
    let maxChars = 2;
    for (const key of available) {
      const vals = points.map(metrics[key].of);
      const sc = ticks(Math.min(...vals), Math.max(...vals));
      for (const v of sc) maxChars = Math.max(maxChars, number(v).length);
    }
    return 14 + maxChars * 8 * grow;
  }, [available, points, grow]);

  const pad = useMemo(
    () => ({
      top: 12 * grow,
      right: 12,
      bottom: 8 + 20 * grow,
      left: padLeft,
    }),
    [padLeft, grow],
  );

  const start = at(points[0]!.session);
  const span = at(points.at(-1)!.session) - start || 1;

  // Precompute x coordinates on data/resize so pointer moves do zero DOM reads.
  const xs = useMemo(() => {
    const inner = Math.max(1, width - pad.left - pad.right - 8);
    return points.map(
      (p) => pad.left + 8 + ((at(p.session) - start) / span) * inner,
    );
  }, [points, width, pad.left, pad.right, start, span]);

  const xsRef = useRef(xs);
  xsRef.current = xs;

  const { scale, ys, pointIndexMap } = useMemo(() => {
    const vals = points.map(of);
    const sc = ticks(Math.min(...vals), Math.max(...vals));
    const lo = sc[0]!;
    const hi = sc.at(-1)!;
    const plotH = CHART_HEIGHT - pad.top - pad.bottom;
    const toY = (v: number) => pad.top + (1 - (v - lo) / (hi - lo)) * plotH;
    const idxMap = new Map<Point, number>();
    points.forEach((p, i) => idxMap.set(p, i));
    return {
      scale: sc,
      ys: vals.map(toY),
      pointIndexMap: idxMap,
    };
  }, [points, of, pad.top, pad.bottom]);

  const ysRef = useRef(ys);
  ysRef.current = ys;

  const lo = scale[0]!;
  const hi = scale.at(-1)!;
  const yOf = (value: number) =>
    pad.top +
    (1 - (value - lo) / (hi - lo)) * (CHART_HEIGHT - pad.top - pad.bottom);

  const setCrossX = useCallback((xPos: number) => {
    const line = crossRef.current;
    if (!line) return;
    const rounded = Math.round(xPos * 10) / 10;
    line.style.transform = `translate3d(${rounded}px, 0, 0)`;
    line.setAttribute("x1", String(rounded));
  }, []);

  const setEngaged = useCallback((on: boolean) => {
    selectedDotRef.current?.classList.toggle("is-engaged", on);
    crossRef.current?.classList.toggle("is-engaged", on);
  }, []);

  const syncPointVisuals = useCallback(
    (index: number) => {
      const p = points[index];
      const cx = xsRef.current[index];
      const cy = ysRef.current[index];
      if (!p || cx === undefined || cy === undefined) return;
      const dot = selectedDotRef.current;
      if (dot) {
        dot.style.transform = `translate3d(${Math.round(cx * 10) / 10}px, ${Math.round(cy * 10) / 10}px, 0)`;
        dot.classList.toggle("is-deload", !!p.session.deload);
      }
      if (valueNumRef.current) {
        valueNumRef.current.textContent = number(of(p));
      }
      if (dateTextRef.current) {
        dateTextRef.current.textContent = `${dateText(at(p.session))}${p.session.deload ? " · Deload" : ""}`;
      }
      const box = boxRef.current;
      if (box) {
        box.setAttribute("aria-valuenow", String(index + 1));
        box.setAttribute(
          "aria-valuetext",
          `${dateText(at(p.session))}, ${number(of(p))} ${unit}${p.session.deload ? ", deload" : ""}`,
        );
      }
    },
    [points, of, unit],
  );

  const nearestIndex = useCallback((localX: number) => {
    const coords = xsRef.current;
    let best = 0;
    let bestDist = Math.abs(coords[0]! - localX);
    for (let i = 1; i < coords.length; i++) {
      const dist = Math.abs(coords[i]! - localX);
      if (dist < bestDist) {
        best = i;
        bestDist = dist;
      }
    }
    return best;
  }, []);

  const releaseCaptureSafe = useCallback((pointerId: number) => {
    const box = boxRef.current;
    if (!box) return;
    try {
      if (box.hasPointerCapture?.(pointerId)) {
        box.releasePointerCapture(pointerId);
      }
    } catch {
      // Capture may already have been released.
    }
  }, []);

  const applyDragAt = useCallback(
    (clientX: number) => {
      const coords = xsRef.current;
      if (!coords.length) return;
      const localX = clientX - gestureRef.current.svgLeft;
      const minX = coords[0]!;
      const maxX = coords[coords.length - 1]!;
      const clampedX = Math.min(maxX, Math.max(minX, localX));
      dragXRef.current = clampedX;
      // Compositor-only transform on the guide layer — zero SVG layout or repaint.
      setCrossX(clampedX);
      // Selected dot & readout snap to nearest real workout without React re-render.
      const best = nearestIndex(clampedX);
      if (best !== pickedRef.current) {
        pickedRef.current = best;
        syncPointVisuals(best);
      }
    },
    [nearestIndex, setCrossX, syncPointVisuals],
  );

  const finishGesture = useCallback(
    (snapToIndex?: number, completedRelease = false) => {
      gestureRef.current = { ...IDLE_DRAG, completedRelease };
      dragXRef.current = null;
      setEngaged(false);
      const target = snapToIndex ?? pickedRef.current;
      const coord = xsRef.current[target];
      if (coord !== undefined) setCrossX(coord);
      syncPointVisuals(target);
    },
    [setCrossX, setEngaged, syncPointVisuals],
  );

  // Sync resting guide line and selected dot whenever picked/width/metric changes outside drag.
  useLayoutEffect(() => {
    if (gestureRef.current.mode === "dragging" && dragXRef.current !== null) {
      const coords = xsRef.current;
      if (coords.length) {
        const clamped = Math.min(
          coords[coords.length - 1]!,
          Math.max(coords[0]!, dragXRef.current),
        );
        setCrossX(clamped);
      }
    } else if (xs[safePicked] !== undefined) {
      setCrossX(xs[safePicked]!);
    }
    syncPointVisuals(pickedRef.current);
  }, [xs, ys, safePicked, setCrossX, syncPointVisuals]);

  useEffect(() => {
    const dropPointer = (e: globalThis.PointerEvent) => {
      activePointersRef.current.delete(e.pointerId);
    };
    const onVisibility = () => {
      if (document.hidden && gestureRef.current.pointerId !== null) {
        const activeId = gestureRef.current.pointerId;
        activePointersRef.current.clear();
        finishGesture(safePicked, true);
        releaseCaptureSafe(activeId);
      }
    };
    window.addEventListener("pointerup", dropPointer, true);
    window.addEventListener("pointercancel", dropPointer, true);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pointerup", dropPointer, true);
      window.removeEventListener("pointercancel", dropPointer, true);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [finishGesture, releaseCaptureSafe, safePicked]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    activePointersRef.current.add(e.pointerId);

    // Second finger cancels an in-progress drag (e.g. pinch-zoom).
    if (activePointersRef.current.size > 1) {
      if (gestureRef.current.pointerId !== null) {
        const activeId = gestureRef.current.pointerId;
        finishGesture(safePicked, true);
        releaseCaptureSafe(activeId);
      }
      return;
    }

    if (!e.isPrimary || gestureRef.current.pointerId !== null) return;
    const rect =
      svgRef.current?.getBoundingClientRect() ??
      boxRef.current!.getBoundingClientRect();
    gestureRef.current = {
      pointerId: e.pointerId,
      mode: "pending",
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      svgLeft: rect.left,
      completedRelease: false,
    };
    try {
      boxRef.current?.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic pointer events in tests may not support capture.
    }
    // Immediate local contact acknowledgement without jumping the selected point.
    setEngaged(true);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;
    g.lastX = e.clientX;
    if (g.mode === "pending") {
      const dx = Math.abs(e.clientX - g.startX);
      const dy = Math.abs(e.clientY - g.startY);
      if (dy > VERTICAL_LEAD && dy > dx) {
        // Yield vertical drag back to page scrolling.
        const id = g.pointerId;
        finishGesture(safePicked, true);
        releaseCaptureSafe(id);
        return;
      }
      if (dx < HORIZONTAL_LEAD) return;
      g.mode = "dragging";
    }
    if (g.mode !== "dragging") return;
    applyDragAt(e.clientX);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;
    const localX = e.clientX - g.svgLeft;
    const best = nearestIndex(localX);
    pickedRef.current = best;
    finishGesture(best, true);
    releaseCaptureSafe(e.pointerId);
    setPicked(best);
  };

  const onPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (gestureRef.current.pointerId !== e.pointerId) return;
    finishGesture(safePicked, true);
    releaseCaptureSafe(e.pointerId);
  };

  const onPointerLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;
    if (boxRef.current?.hasPointerCapture?.(e.pointerId)) return;
    // Uncaptured synthetic mouse pointer left the plot: settle cleanly.
    const target = pickedRef.current;
    finishGesture(target, true);
    setPicked(target);
  };

  const onLostPointerCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (gestureRef.current.completedRelease) return;
    if (gestureRef.current.pointerId !== e.pointerId) return;
    finishGesture(safePicked, false);
  };

  const point = points[safePicked]!;
  const describe = (p: Point) =>
    `${dateText(at(p.session))}, ${number(of(p))} ${unit}${p.session.deload ? ", deload" : ""}`;

  return (
    <figure className="fl-card fl-chart">
      <figcaption className="fl-chart-caption">
        <div className="fl-chart-top">
          <strong className="fl-chart-value fl-num">
            <span ref={valueNumRef}>{number(of(point))}</span>{" "}
            <span className="fl-unit">{unit}</span>
          </strong>
          <span className="fl-chart-cue">Drag to inspect</span>
        </div>
        <span ref={dateTextRef} className="fl-chart-date fl-num">
          {dateText(at(point.session))}
          {point.session.deload && " · Deload"}
        </span>
        <span className="fl-chart-note">{note}</span>
      </figcaption>
      <div
        ref={boxRef}
        className="fl-plot"
        role="slider"
        tabIndex={0}
        aria-label={`${label} by workout`}
        aria-valuemin={1}
        aria-valuemax={points.length}
        aria-valuenow={safePicked + 1}
        aria-valuetext={describe(point)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerLeave}
        onLostPointerCapture={onLostPointerCapture}
        onKeyDown={(e) => {
          const to = {
            ArrowLeft: safePicked - 1,
            ArrowDown: safePicked - 1,
            ArrowRight: safePicked + 1,
            ArrowUp: safePicked + 1,
            Home: 0,
            End: points.length - 1,
          }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          const clamped = Math.min(points.length - 1, Math.max(0, to));
          pickedRef.current = clamped;
          setPicked(clamped);
          const coord = xs[clamped];
          if (coord !== undefined) setCrossX(coord);
          syncPointVisuals(clamped);
        }}
      >
        <svg ref={svgRef} width={width} height={CHART_HEIGHT} aria-hidden>
          <g key={metric} className="fl-plot-series">
            {scale.map((value) => (
              <g key={value}>
                <line
                  className="fl-grid"
                  x1={pad.left}
                  x2={width - pad.right}
                  y1={yOf(value)}
                  y2={yOf(value)}
                />
                <text
                  x={pad.left - 8}
                  y={yOf(value) + 4 * grow}
                  textAnchor="end"
                >
                  {number(value)}
                </text>
              </g>
            ))}
            {runs.map(
              (run) =>
                run.length > 1 && (
                  <polyline
                    key={run[0]!.session.id}
                    points={run
                      .map((p) => {
                        const i = pointIndexMap.get(p)!;
                        return `${xs[i]},${ys[i]}`;
                      })
                      .join(" ")}
                  />
                ),
            )}
          </g>
          <g className="fl-plot-points">
            {points.map((p, i) => (
              <circle
                key={p.session.id}
                className={p.session.deload ? "is-deload" : undefined}
                cx={xs[i]}
                cy={ys[i]}
                r={3}
              />
            ))}
          </g>
          {/* Large text needs the whole width for the two dates. */}
          <text x={grow > 1.25 ? 0 : pad.left} y={CHART_HEIGHT - 6 * grow}>
            {dateText(start)}
          </text>
          <text
            x={width - pad.right}
            y={CHART_HEIGHT - 6 * grow}
            textAnchor="end"
          >
            {dateText(at(points.at(-1)!.session))}
          </text>
        </svg>
        <div
          ref={crossRef}
          className="fl-cross"
          style={{
            top: pad.top,
            height: CHART_HEIGHT - pad.top - pad.bottom,
          }}
          aria-hidden="true"
        />
        <span
          ref={selectedDotRef}
          className={`fl-selected-dot${point.session.deload ? " is-deload" : ""}`}
          aria-hidden="true"
        />
      </div>
      {points.some((p) => p.session.deload) && (
        <p className="fl-chart-legend">
          Open circles are deload workouts, lighter on purpose.
        </p>
      )}
    </figure>
  );
}
