import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NoticeBar } from "../account/parts";
import { openNewest, readyVersion } from "../register";
import { decide } from "./update";
import type { Moment } from "./update";

const TRIED = "formline-update-tried";

/** The version last reloaded for. Undefined if that can't be kept. */
function tried(): string | null | undefined {
  try {
    return localStorage.getItem(TRIED);
  } catch {
    return undefined;
  }
}
function remember(version: string): boolean {
  try {
    localStorage.setItem(TRIED, version);
  } catch {
    // Without a note there is no automatic reload, so there can be no loop.
  }
  return tried() === version;
}
/** If this is still waiting, a reload was not enough to open it. */
const before = tried();

const ACTIVITY = ["pointerdown", "touchmove", "wheel", "keydown"];

function useReadyVersion() {
  return useSyncExternalStore((listener) => {
    addEventListener("formline:update-ready", listener);
    return () => removeEventListener("formline:update-ready", listener);
  }, readyVersion);
}

/**
 * Opens a version that is ready as soon as that interrupts nothing, once per
 * version. Otherwise it offers it until the person takes it or says Later,
 * which lasts until the app comes back into view.
 */
export function UpdateNotice({
  look,
  hidden,
  onUpdate,
}: {
  look: () => Moment;
  /** Something more urgent is on screen. */
  hidden: boolean;
  /** Calls `reload` when the person's work allows it. */
  onUpdate: (reload: () => Promise<void>) => void;
}) {
  const version = useReadyVersion();
  const [asking, setAsking] = useState(false);
  /** Another window was open when this one last tried. */
  const [busy, setBusy] = useState(false);
  const latest = useRef(look);
  latest.current = look;
  const presence = useRef({ returned: Date.now(), touched: 0, later: false });
  /** Could not open it by itself since coming back. */
  const refused = useRef(false);

  useEffect(() => {
    const touch = () => (presence.current.touched = Date.now());
    const back = () => {
      if (document.visibilityState !== "visible") return;
      presence.current = { returned: Date.now(), touched: 0, later: false };
      refused.current = false;
      setBusy(false);
    };
    const options = { capture: true, passive: true };
    for (const type of ACTIVITY) addEventListener(type, touch, options);
    document.addEventListener("visibilitychange", back);
    addEventListener("pageshow", back);
    return () => {
      for (const type of ACTIVITY) removeEventListener(type, touch, options);
      document.removeEventListener("visibilitychange", back);
      removeEventListener("pageshow", back);
    };
  }, []);

  useEffect(() => {
    setAsking(false);
    if (!version) return;
    let leaving = false;
    const consider = () => {
      if (leaving || document.visibilityState !== "visible") return;
      const last = tried();
      const next = decide(
        Date.now(),
        presence.current,
        refused.current || last === undefined || last === version,
        latest.current(),
      );
      if (next !== "open") return setAsking(next === "ask");
      leaving = true;
      void openNewest().then((answer) => {
        setBusy(answer === "busy");
        // Someone can have started something in the meantime.
        if (
          answer === "ready" &&
          decide(Date.now(), presence.current, false, latest.current()) ===
            "open" &&
          remember(version)
        )
          return location.reload();
        leaving = false;
        refused.current = true;
        consider();
      });
    };
    consider();
    const timer = setInterval(consider, 1000);
    // Added after the listeners above, so these see that the app came back.
    document.addEventListener("visibilitychange", consider);
    addEventListener("pageshow", consider);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", consider);
      removeEventListener("pageshow", consider);
    };
  }, [version]);

  if (!version || !asking || hidden) return null;
  return (
    <NoticeBar
      tone="update"
      label="App update"
      text={
        busy
          ? "Formline is open in another window or tab. Close it to update."
          : before === version
            ? "To update, close all Formline windows and open it again."
            : "An update is ready."
      }
    >
      <button
        onClick={() => {
          presence.current.later = true;
          setAsking(false);
        }}
      >
        Later
      </button>
      <button
        onClick={() =>
          onUpdate(async () => {
            const answer = await openNewest();
            setBusy(answer === "busy");
            if (answer === "busy") return;
            remember(version);
            location.reload();
          })
        }
      >
        Update now
      </button>
    </NoticeBar>
  );
}
