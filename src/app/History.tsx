import { memo, useEffect, useMemo } from "react";
import { exercise } from "../model";
import type { Session } from "../model";
import { SegmentLinks } from "../ui/Segmented";
import { useApp } from "./context";
import {
  allTrends,
  at,
  change,
  comparisonRuns,
  dateText,
  plural,
  sessionStats,
  setText,
} from "./data";
import { go } from "./route";
import { Page, Section } from "./ui";

/** Same 18px Lucide ChevronRight vector without per-row IconContext overhead. */
const RowChevron = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m9 18 6-6-6-6" />
  </svg>
);

interface BlockGroup {
  blockId: string;
  firstStartedAt: number;
  sessions: {
    session: Session;
    date: string;
    detail: string;
  }[];
}

interface ExerciseRow {
  id: string;
  name: string;
  top: string;
  delta: string | null;
  up: boolean;
}

const sessionCache = new WeakMap<Session[], BlockGroup[]>();
const exerciseCache = new WeakMap<Session[], ExerciseRow[]>();

export function sessionRowDetail(session: Session): string {
  const { logged, planned, minutes } = sessionStats(session);
  const parts = [
    session.deload ? "Deload" : `Week ${session.pass}`,
    logged >= planned && planned > 0
      ? plural(logged, "set")
      : `${logged} of ${plural(planned, "set")}`,
  ];
  if (minutes !== null) parts.push(`${minutes} min`);
  return parts.join(" · ");
}

function getSessionGroups(history: Session[]): BlockGroup[] {
  const cached = sessionCache.get(history);
  if (cached) return cached;
  const byBlock = new Map<string, Session[]>();
  const order: string[] = [];
  for (let i = 0; i < history.length; i++) {
    const s = history[i]!;
    let list = byBlock.get(s.blockId);
    if (!list) {
      byBlock.set(s.blockId, (list = []));
      order.push(s.blockId);
    }
    list.push(s);
  }
  order.reverse();
  const result = order.map((blockId) => {
    const list = byBlock.get(blockId)!;
    const sessions = list.slice().reverse();
    return {
      blockId,
      firstStartedAt: sessions.at(-1)!.startedAt,
      sessions: sessions.map((session) => ({
        session,
        date: dateText(at(session)),
        detail: sessionRowDetail(session),
      })),
    };
  });
  sessionCache.set(history, result);
  return result;
}

function getExerciseRows(history: Session[]): ExerciseRow[] {
  const cached = exerciseCache.get(history);
  if (cached) return cached;
  const result = allTrends(history).map(({ id, points }) => {
    const shown = comparisonRuns(points, id).at(-1) ?? points.slice(-1);
    const latest = shown.at(-1)!;
    const raw = shown.length > 1 ? change(shown[0]!.top, latest.top) : null;
    const delta =
      raw === null ? null : raw === "Same top set" ? "Unchanged" : raw;
    return {
      id,
      name: exercise(id).name,
      top: setText(latest.top, id),
      delta,
      up: raw !== null && raw.startsWith("+"),
    };
  });
  exerciseCache.set(history, result);
  return result;
}

export function History({ tab }: { tab: "sessions" | "exercises" }) {
  const { state } = useApp();
  const { history } = state;

  // Pre-warm the inactive view cache while idle so tapping Workouts/Exercises
  // does zero data computation on the click frame.
  useEffect(() => {
    if (!history.length) return;
    const warm = () => {
      if (tab === "sessions") getExerciseRows(history);
      else getSessionGroups(history);
    };
    const idle = (
      window as Window & {
        requestIdleCallback?: (cb: () => void) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    if (idle) {
      const id = idle(warm);
      return () =>
        (
          window as Window & { cancelIdleCallback?: (id: number) => void }
        ).cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warm, 60);
    return () => window.clearTimeout(timer);
  }, [history, tab]);

  return (
    <Page
      title="History"
      pinned={
        history.length > 0 && (
          <div className="fl-segment">
            <SegmentLinks
              label="History view"
              current={tab === "sessions" ? "#/history" : "#/exercises"}
              links={[
                { href: "#/history", label: "Workouts" },
                { href: "#/exercises", label: "Exercises" },
              ]}
            />
          </div>
        )
      }
    >
      {history.length === 0 ? (
        <div className="fl-empty">
          <h2>No workouts yet</h2>
          <p>Your finished workouts will appear here.</p>
          <button className="fl-secondary" onClick={() => go("today")}>
            Go to Today
          </button>
        </div>
      ) : tab === "sessions" ? (
        <Sessions
          history={history}
          blockId={state.blockId}
          blockComplete={state.blockComplete}
        />
      ) : (
        <Exercises history={history} />
      )}
    </Page>
  );
}

const Sessions = memo(function Sessions({
  history,
  blockId: activeBlockId,
  blockComplete,
}: {
  history: Session[];
  blockId: string;
  blockComplete: boolean;
}) {
  const grouped = useMemo(() => getSessionGroups(history), [history]);

  return grouped.map(({ blockId, firstStartedAt, sessions }) => {
    const current = blockId === activeBlockId && !blockComplete;
    return (
      <Section
        key={blockId}
        title={
          current ? "This block" : `Block from ${dateText(firstStartedAt)}`
        }
        hint={plural(sessions.length, "workout")}
      >
        <ul className="fl-card fl-list">
          {sessions.map(({ session, date, detail }) => (
            <li key={session.id} data-item={session.id}>
              <button
                className="fl-row"
                onClick={() => go("session", session.id)}
              >
                <span className="fl-row-date fl-num">{date}</span>
                <span className="fl-row-text">
                  <strong>{session.name}</strong>
                  <span className="fl-num">{detail}</span>
                </span>
                <RowChevron />
              </button>
            </li>
          ))}
        </ul>
      </Section>
    );
  });
});

const Exercises = memo(function Exercises({ history }: { history: Session[] }) {
  const rows = useMemo(() => getExerciseRows(history), [history]);
  if (!rows.length)
    return (
      <div className="fl-empty">
        <h2>No complete sets yet</h2>
        <p>Your exercise trends start after your first complete set.</p>
        <button className="fl-secondary" onClick={() => go("today")}>
          Go to Today
        </button>
      </div>
    );
  return (
    <Section title="Most recent first" hint={plural(rows.length, "exercise")}>
      <ul className="fl-card fl-list">
        {rows.map(({ id, name, top, delta, up }) => (
          <li key={id} data-item={id}>
            <button className="fl-row" onClick={() => go("exercise", id)}>
              <span className="fl-row-text">
                <strong>{name}</strong>
                <span className="fl-num fl-ex-summary">
                  <span>{top}</span>
                  {delta && (
                    <>
                      <span aria-hidden> · </span>
                      <span className={up ? "fl-delta-up" : undefined}>
                        {delta}
                      </span>
                    </>
                  )}
                </span>
              </span>
              <RowChevron />
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
});
