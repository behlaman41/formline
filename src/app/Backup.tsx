import { useEffect, useState } from "react";
import { damagedData } from "../storage";
import { message } from "./data";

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
      {error && <p role="alert">{error}</p>}
      {(current || previous) && (
        <p className="fl-hint">
          Damaged data is for manual recovery, not a backup you can restore.
          Keep it private. Only the most recent damaged copy stays on this
          device.
        </p>
      )}
      {current && (
        <button
          className="fl-secondary"
          onClick={() => downloadJson(current, "formline-damaged")}
        >
          Download damaged data
        </button>
      )}
      {previous && (
        <button
          className="fl-secondary"
          onClick={() => downloadJson(previous, "formline-damaged-previous")}
        >
          {recovery ? "Download earlier damaged data" : "Download damaged data"}
        </button>
      )}
    </>
  );
}
