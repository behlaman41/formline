import { memo, useEffect, useMemo, useState } from "react";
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
  DELOAD,
  finishedText,
  isSkipped,
  plural,
  sessionStats,
  setText,
} from "./data";
import type { Point } from "./data";
import { go } from "./route";
import { Page, Section } from "./ui";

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

export function sessionRowDetail(session: Session, first = false): string {
  const { logged, planned, minutes } = sessionStats(session);
  const finished = finishedText(session);
  const parts = [
    session.deload ? (first ? DELOAD : "Deload") : `Week ${session.pass}`,
    isSkipped(session)
      ? (finished ?? "Skipped")
      : logged >= planned && planned > 0
        ? plural(logged, "set")
        : `${logged} of ${plural(planned, "set")}`,
  ];
  if (minutes !== null) parts.push(`${minutes} min`);
  if (finished && !isSkipped(session)) parts.push(finished);
  return parts.join(" · ");
}

/** Concise comparison with its basis so "Unchanged" always carries its window. */
export function exerciseComparison(
  shown: Point[],
): { text: string; up: boolean } | null {
  if (shown.length < 2) return null;
  const first = shown[0]!;
  const latest = shown.at(-1)!;
  const raw = change(first.top, latest.top);
  const label = raw === "Same top set" ? "Unchanged" : raw;
  const since = dateText(at(first.session));
  const basis =
    since !== dateText(at(latest.session))
      ? `since ${since}`
      : `over ${shown.length} workouts`;
  return {
    text: `${label} ${basis}`,
    up: raw.startsWith("+"),
  };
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
  // Said in full at the first one from the top.
  const deload = history.findLast((session) => session.deload);
  const result = order.map((blockId) => {
    const list = byBlock.get(blockId)!;
    const sessions = list.slice().reverse();
    return {
      blockId,
      firstStartedAt: at(sessions.at(-1)!),
      sessions: sessions.map((session) => ({
        session,
        date: dateText(at(session)),
        detail: sessionRowDetail(session, session === deload),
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
    const compared = exerciseComparison(shown);
    return {
      id,
      name: exercise(id).name,
      top: setText(latest.top, id),
      delta: compared?.text ?? null,
      up: compared?.up ?? false,
    };
  });
  exerciseCache.set(history, result);
  return result;
}

function countBlocks(history: Session[]): number {
  if (!history.length) return 0;
  const seen = new Set<string>();
  for (let i = 0; i < history.length; i++) seen.add(history[i]!.blockId);
  return seen.size;
}

/** Rows are only known to be equally tall while their text has its usual size. */
const usualText = () =>
  parseFloat(getComputedStyle(document.documentElement).fontSize) <= 17;

export function History({ tab }: { tab: "sessions" | "exercises" }) {
  const { state } = useApp();
  const { history } = state;
  const blockCount = useMemo(() => countBlocks(history), [history]);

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

  // Retain the aggregate total only across multiple blocks so single-block logs
  // never repeat their count, while multi-block logs keep total context.
  const meta =
    blockCount > 1
      ? `${plural(history.length, "workout")} · ${plural(blockCount, "block")}`
      : undefined;

  return (
    <Page
      title="History"
      meta={meta}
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
  const [far] = useState(() => (usualText() ? "fl-history-far" : undefined));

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
        <ul className="fl-card fl-list fl-history-list">
          {sessions.map(({ session, date, detail }) => (
            <li key={session.id} className={far} data-item={session.id}>
              <button
                className="fl-row fl-history-row"
                onClick={() => go("session", session.id)}
              >
                <span className="fl-row-date fl-num">{date}</span>
                <span className="fl-row-text">
                  <strong>{session.name}</strong>
                  <span className="fl-num">{detail}</span>
                </span>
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
    <Section title="Latest top set" hint={plural(rows.length, "exercise")}>
      <ul className="fl-card fl-list fl-history-list">
        {rows.map(({ id, name, top, delta, up }) => (
          <li key={id} data-item={id}>
            <button
              className="fl-row fl-history-row"
              onClick={() => go("exercise", id)}
            >
              <span className="fl-row-text">
                <strong>{name}</strong>
                <span className="fl-num fl-ex-summary">
                  <span className="fl-ex-top">{top}</span>
                  {delta && (
                    <span className={`fl-ex-delta${up ? " fl-delta-up" : ""}`}>
                      <span className="fl-ex-sep" aria-hidden>
                        ·{" "}
                      </span>
                      {delta}
                    </span>
                  )}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
});
