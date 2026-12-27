import { memo, useEffect, useMemo, useRef, useState } from "react";
import { exercise } from "../model";
import { Choice } from "../ui/Segmented";
import { useKept } from "../ui/pane";
import { useApp } from "./context";
import {
  at,
  change,
  comparisonRuns,
  dateText,
  muscleName,
  number,
  plural,
  setText,
  trend,
} from "./data";
import type { Point } from "./data";
import { go } from "./route";
import { Page, Section } from "./ui";

type Metric = "weight" | "reps" | "work";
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

const EverySetList = memo(function EverySetList({
  points,
  id,
}: {
  points: Point[];
  id: string;
}) {
  const reversed = useMemo(() => [...points].reverse(), [points]);
  return (
    <Section title="Every set" hint={plural(points.length, "workout")}>
      <ul className="fl-card fl-list">
        {reversed.map(({ session, sets }) => (
          <li key={session.id} data-item={session.id}>
            <button
              className="fl-row"
              onClick={() => go("session", session.id)}
            >
              <span className="fl-row-date fl-num">
                {dateText(at(session))}
              </span>
              <span className="fl-row-text">
                <strong className="fl-num fl-sets">
                  {sets.map((set, i) => (
                    <span key={i}>
                      {setText(set, id)}
                      {set.partial && " (partial)"}
                    </span>
                  ))}
                </strong>
                <span>
                  {session.name}
                  {session.deload && ", deload"}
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
  const [metric, setMetric] = useKept<Metric>(
    "metric",
    loaded ? "weight" : "reps",
  );
  const runs = useMemo(() => comparisonRuns(points, id), [points, id]);
  const normal = runs.at(-1) ?? [];
  const first = normal[0];
  const latest = normal.at(-1);

  return (
    <Page
      title={item.name}
      back={{ page: "exercises", label: "Exercises" }}
      meta={`${muscleName(item.muscleGroup)}, ${item.repLow}–${item.repHigh} reps${item.isUnilateral ? " each side" : ""}`}
    >
      {!points.length && (
        <p className="fl-lead">
          No complete sets logged for this exercise yet.
        </p>
      )}
      {first && latest && first !== latest && (
        <p className="fl-lead fl-num">
          Top set went from {setText(first.top, id)} to{" "}
          {setText(latest.top, id)} since {dateText(at(first.session))}:{" "}
          {change(first.top, latest.top).toLowerCase()}.
        </p>
      )}
      {points.length > 1 && (
        <>
          <Choice
            className="fl-segment"
            label="Measure"
            options={(Object.keys(metrics) as Metric[])
              .filter((key) => loaded || key === "reps")
              .map((key) => [key, metrics[key].label] as const)}
            value={metric}
            onChange={(key) => key && setMetric(key)}
          />
          <Chart points={points} metric={metric} runs={runs} />
          {runs.length > 1 && (
            <p className="fl-hint">
              The line breaks where earlier exercises, planned sets or effort
              changed. Top sets are compared only within the latest stretch.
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
      {points.length === 1 && (
        <p className="fl-lead">
          One workout logged. The trend line starts with the next one.
        </p>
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

function Chart({
  points,
  metric,
  runs,
}: {
  points: Point[];
  metric: Metric;
  runs: Point[][];
}) {
  const { of, unit, note, label } = metrics[metric];
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  const [picked, setPicked] = useKept("picked", points.length - 1);
  useEffect(() => {
    const node = box.current!;
    const watch = new ResizeObserver(() => setWidth(node.clientWidth));
    watch.observe(node);
    return () => watch.disconnect();
  }, []);

  const values = points.map(of);
  const scale = ticks(Math.min(...values), Math.max(...values));
  const [bottom, top] = [scale[0], scale.at(-1)!];
  const height = 190;
  const pad = {
    top: 12,
    right: 12,
    bottom: 28,
    left: 12 + number(top).length * 8,
  };
  const start = at(points[0].session);
  const span = at(points.at(-1)!.session) - start || 1;
  const x = (p: Point) =>
    pad.left +
    8 +
    ((at(p.session) - start) / span) * (width - pad.left - pad.right - 8);
  const y = (value: number) =>
    pad.top +
    (1 - (value - bottom) / (top - bottom)) * (height - pad.top - pad.bottom);
  const point = points[Math.min(picked, points.length - 1)];
  const describe = (p: Point) =>
    `${dateText(at(p.session))}, ${number(of(p))} ${unit}${p.session.deload ? ", deload" : ""}`;
  const pick = (clientX: number) => {
    const left = clientX - box.current!.getBoundingClientRect().left;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p) - left) < Math.abs(x(points[best]) - left)) best = i;
    });
    setPicked(best);
  };

  return (
    <figure className="fl-chart">
      <figcaption>
        <strong className="fl-num">
          {number(of(point))} {unit}
        </strong>
        <span className="fl-num">
          {dateText(at(point.session))}
          {point.session.deload && ", deload"}
        </span>
        <span>{note}</span>
      </figcaption>
      <div
        ref={box}
        className="fl-plot"
        role="slider"
        tabIndex={0}
        aria-label={`${label} by workout`}
        aria-valuemin={1}
        aria-valuemax={points.length}
        aria-valuenow={points.indexOf(point) + 1}
        aria-valuetext={describe(point)}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerMove={(e) => pick(e.clientX)}
        onKeyDown={(e) => {
          const now = points.indexOf(point);
          const to = {
            ArrowLeft: now - 1,
            ArrowDown: now - 1,
            ArrowRight: now + 1,
            ArrowUp: now + 1,
            Home: 0,
            End: points.length - 1,
          }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          setPicked(Math.min(points.length - 1, Math.max(0, to)));
        }}
      >
        <svg width={width} height={height} aria-hidden>
          {scale.map((value) => (
            <g key={value}>
              <line
                className="fl-grid"
                x1={pad.left}
                x2={width - pad.right}
                y1={y(value)}
                y2={y(value)}
              />
              <text x={pad.left - 8} y={y(value) + 4} textAnchor="end">
                {number(value)}
              </text>
            </g>
          ))}
          <line
            className="fl-cross"
            x1={x(point)}
            x2={x(point)}
            y1={pad.top}
            y2={height - pad.bottom}
          />
          {runs.map(
            (run) =>
              run.length > 1 && (
                <polyline
                  key={run[0].session.id}
                  points={run.map((p) => `${x(p)},${y(of(p))}`).join(" ")}
                />
              ),
          )}
          {points.map((p) => (
            <circle
              key={p.session.id}
              className={p.session.deload ? "is-deload" : undefined}
              cx={x(p)}
              cy={y(of(p))}
              r={p === point ? 6 : 4}
            />
          ))}
          <text x={pad.left} y={height - 6}>
            {dateText(start)}
          </text>
          <text x={width - pad.right} y={height - 6} textAnchor="end">
            {dateText(at(points.at(-1)!.session))}
          </text>
        </svg>
      </div>
      {points.some((p) => p.session.deload) && (
        <p className="fl-hint">
          Open circles are deload workouts, lighter on purpose.
        </p>
      )}
    </figure>
  );
}
