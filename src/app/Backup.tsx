import { useEffect, useState } from "react";
import "../account/account.css";
import type { State } from "../model";
import { damagedData } from "../storage";
import { compare, type Comparison } from "./compare";
import { dateText, message, plural } from "./data";
import { LogContents } from "./LogContents";

export function downloadJson(json: string, prefix = "formline") {
  const url = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  const link = document.createElement("a");
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
  link.href = url;
  link.download = `${prefix}-${day}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

interface Both {
  current: State | null;
  /** What it means that there is no current one. */
  missing?: string;
  backup: State;
  /** What the other one is, such as "Backup file". */
  name: string;
  /** Asked again, because the last answer came after something had changed. */
  late?: boolean;
}

/**
 * Both logs by name, size and age, and what only one of them has, before a
 * backup or an earlier copy replaces the other. A long log takes a moment to go
 * through, so call this when the question is asked, not while it is drawn.
 */
export const replacing = (both: Both) => (
  <Replacing
    {...both}
    apart={both.current && compare(both.current, both.backup)}
  />
);

const Replacing = ({
  current,
  backup,
  name,
  missing = "Couldn’t be opened",
  late,
  apart,
}: Both & { apart: Comparison | null }) => (
  <>
    {late && (
      <p className="ui-panel-text" role="status">
        Something changed on this device while this was open, so nothing was
        replaced. This is how it is now.
      </p>
    )}
    <dl className="ac-logs">
      <LogLine
        label="Current log"
        log={current}
        missing={missing}
        only={apart?.one}
      />
      <LogLine label={name} log={backup} only={apart?.other} />
    </dl>
    {apart?.note && <p className="ui-panel-text">{apart.note}</p>}
    <div className="ac-inside">
      {current && <LogContents label="Look at the current log" log={current} />}
      <LogContents
        label={`Look at the ${name[0].toLowerCase()}${name.slice(1)}`}
        log={backup}
      />
    </div>
  </>
);

function LogLine({
  label,
  log,
  only,
  missing,
}: {
  label: string;
  log: State | null;
  /** What the other one does not have, or has otherwise. */
  only?: string[];
  missing?: string;
}) {
  const last = log?.history.at(-1);
  return (
    <div>
      <dt>{label}</dt>
      {log ? (
        <>
          <dd>{log.plan.name}</dd>
          <dd>
            {last
              ? `${plural(log.history.length, "workout")}, latest ${dateText(last.startedAt)}`
              : "No finished workouts"}
            {log.active && ". One in progress"}
          </dd>
          {only?.map((line, i) => (
            <dd key={i} className="is-only">
              {line}
            </dd>
          ))}
        </>
      ) : (
        <dd>{missing}</dd>
      )}
    </div>
  );
}

/** Keep the download itself on the tap, including in mobile Safari. */
export function DamageDownload({ recovery = false }: { recovery?: boolean }) {
  const [current, setCurrent] = useState<string | null>(null);
  const [previous, setPrevious] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let closed = false;
    const load = async () => {
      try {
        const saved = await damagedData("previous");
        if (!closed) setPrevious(saved);
        if (recovery) {
          const broken = await damagedData("current");
          if (!closed) setCurrent(broken);
        }
      } catch (cause) {
        if (!closed) setError(message(cause));
      }
    };
    void load();
    return () => {
      closed = true;
    };
  }, [recovery]);

  if (!current && !previous && !error) return null;
  return (
    <>
      {error && (
        <p className="ac-hint" role="alert">
          {error}
        </p>
      )}
      {(current || previous) && (
        <p className="ac-hint">
          Damaged data is for manual recovery, not a backup you can restore.
          Keep it private. Only the most recent damaged copy stays on this
          device.
        </p>
      )}
      {current && (
        <button
          className="ui-secondary"
          onClick={() => downloadJson(current, "formline-damaged")}
        >
          Download damaged data
        </button>
      )}
      {previous && (
        <button
          className="ui-secondary"
          onClick={() => downloadJson(previous, "formline-damaged-previous")}
        >
          {recovery ? "Download earlier damaged data" : "Download damaged data"}
        </button>
      )}
    </>
  );
}
