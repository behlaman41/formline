import { useEffect, useState } from "react";
import "../account/account.css";
import type { State } from "../model";
import { damagedData } from "../storage";
import { at, dateText, message, plural } from "./data";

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

/** Both logs by name, size and age, before a backup replaces the other. */
export const Replacing = ({
  current,
  backup,
  name,
}: {
  /** Null when it could not be opened. */
  current: State | null;
  backup: State;
  /** What the other one is, such as "Backup file". */
  name: string;
}) => (
  <dl className="ac-logs">
    <LogLine label="Current log" log={current} />
    <LogLine label={name} log={backup} />
  </dl>
);

function LogLine({ label, log }: { label: string; log: State | null }) {
  const last = log?.history.at(-1);
  return (
    <div>
      <dt>{label}</dt>
      {log ? (
        <>
          <dd>{log.plan.name}</dd>
          <dd>
            {last
              ? `${plural(log.history.length, "workout")}, latest ${dateText(at(last))}`
              : "No finished workouts"}
          </dd>
        </>
      ) : (
        <dd>Couldn’t be opened</dd>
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
