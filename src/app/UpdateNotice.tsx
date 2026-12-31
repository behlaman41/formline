import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { NoticeBar } from "../account/parts";
import { openNewest, readyVersion } from "../register";
import { play } from "../ui/motion";
import { overlayOpen, watchOverlays } from "./route";
import { decide, putOff } from "./update";
import type { Moment, Presence } from "./update";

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
 * Makes the notice noticed, once. It comes down from the top edge, then a soft
 * light crosses it while its arrows turn, and it is still from there on. It
 * works from the first frame, and nothing below it moves for this.
 */
function useArrival(version: string | null, shown: boolean, offer: boolean) {
  const bar = useRef<HTMLElement>(null);
  /** The version the light has crossed for. Later clears it. */
  const greeted = useRef<string | null>(null);
  const covered = useSyncExternalStore(watchOverlays, overlayOpen);

  useLayoutEffect(() => {
    if (!shown) return;
    const slide = play(
      bar.current,
      [{ transform: "translateY(-100%)" }, { transform: "none" }],
      "--t-sheet-in",
      "--e-enter",
    );
    return () => slide?.cancel();
  }, [shown]);

  useEffect(() => {
    // Behind a sheet nobody would see it, so it waits for that to close.
    if (!shown || !offer || covered || greeted.current === version) return;
    greeted.current = version;
    const cross = (selector: string, from: string, to: string) =>
      play(
        bar.current!.querySelector(selector),
        [
          { transform: from, opacity: 1 },
          // Once the bar has landed.
          {
            transform: from,
            opacity: 1,
            offset: 0.22,
            easing: "cubic-bezier(0.4, 0, 0.3, 1)",
          },
          { transform: to, opacity: 1 },
        ],
        1300,
        "linear",
      );
    const moves = [
      cross(".ac-notice-light", "translateX(-100%)", "translateX(200%)"),
      cross(".ac-notice-copy > svg", "rotate(0deg)", "rotate(360deg)"),
    ];
    return () => moves.forEach((move) => move?.cancel());
  }, [version, shown, offer, covered]);

  return { bar, greeted };
}

/**
 * Opens a version that is ready as soon as that interrupts nothing, once per
 * version. Otherwise it offers it until the person takes it or says Later,
 * which lasts until a workout is finished or the app comes back into view.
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
  /** A workout is open, and whoever is in it wants to know what becomes of it. */
  const [training, setTraining] = useState(false);
  const latest = useRef(look);
  latest.current = look;
  const presence = useRef<Presence>({
    returned: Date.now(),
    touched: 0,
    later: false,
  });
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
      const moment = latest.current();
      const next = decide(
        Date.now(),
        presence.current,
        refused.current || last === undefined || last === version,
        moment,
      );
      setTraining(moment.workout);
      if (next === "ask" && presence.current.later === "pause")
        presence.current.later = "again";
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

  // The other two texts say what to do instead. They look like the same notice,
  // without the light and without a button that stands out: it is not the way.
  const offer = !busy && before !== version;
  const wanted = !!version && asking && !hidden;
  /** It never comes behind a question, where it reads as part of that. One that
      was there before stays, so nothing on the screen moves. */
  const covered = useSyncExternalStore(watchOverlays, overlayOpen);
  const [arrived, setArrived] = useState(false);
  if (arrived !== wanted && !(wanted && covered)) setArrived(wanted);
  const shown = wanted && arrived;
  const { bar, greeted } = useArrival(version, shown, offer);

  if (!shown) return null;
  return (
    <NoticeBar
      ref={bar}
      tone="update"
      label="App update"
      text={
        busy
          ? "Formline is open in another window or tab. Close it to update."
          : before === version
            ? "To update, close all Formline windows and open it again."
            : training
              ? "Fixes ready. Sets kept."
              : "An update with fixes."
      }
    >
      <button
        onClick={() => {
          presence.current.later = putOff(
            presence.current.later,
            latest.current().page,
          );
          greeted.current = null;
          setAsking(false);
        }}
      >
        Later
      </button>
      <button
        className={offer ? "ac-notice-go" : undefined}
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
        {offer ? "Update now" : "Try again"}
      </button>
    </NoticeBar>
  );
}
