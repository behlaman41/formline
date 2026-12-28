import { useEffect, useRef, useState } from "react";
import { useAccounts, useTask } from "../account/context";
import { Problem } from "../account/parts";
import { useApp } from "../app/context";
import { isIOS, isStandalone } from "../app/install";
import { Section } from "../app/ui";
import type { State } from "../model";
import { dayName } from "../planning/calendar";
import { SwitchRow } from "../ui/marks";
import { push } from "./client";
import "./push.css";
import { usePush } from "./PushKeeper";
import { spacing, weekdays } from "./words";

/** The Notifications part of Settings. Nothing where there are none to get. */
export function Notifications() {
  const { signedIn } = useAccounts().view.sync.link;
  const { offered, support } = usePush();
  if (!signedIn || !offered) return null;
  return (
    <Section title="Notifications">
      <div className="fl-card pu-card">
        {support === "ready" ? (
          <Switches />
        ) : (
          <p className="ac-hint pu-why">{why(support)}</p>
        )}
      </div>
    </Section>
  );
}

/** What stands in the way on this device, and what to do about it. */
function why(support: "install" | "blocked" | "unsupported"): string {
  if (support === "install")
    return "On iPhone and iPad, notifications only work in the installed app. Install Formline, then turn them on there.";
  if (support === "unsupported")
    return isIOS()
      ? "Notifications need iOS 16.4 or later."
      : "This browser can’t show notifications.";
  return `Notifications are blocked. ${
    isIOS()
      ? "To allow them, open Settings → Notifications → Formline."
      : /Android/.test(navigator.userAgent)
        ? isStandalone()
          ? "To allow them, hold the Formline icon and open App info → Notifications."
          : "To allow them, tap the icon beside the address and open Permissions."
        : "To allow them, open this site’s settings in your browser."
  }`;
}

/** "Mon, Wed and Fri", or what stands in for weekdays without any. */
function when(state: State): string {
  const days = weekdays(state)?.map(dayName);
  if (days?.length === 7) return "Every day until you’ve trained";
  if (days)
    return `${
      days.length > 1
        ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}`
        : days[0]
    }, unless you’ve trained`;
  const gap = spacing(state);
  return `${gap === 1 ? "The day" : `${gap} days`} after your last workout`;
}

function Switches() {
  const { state } = useApp();
  const { rest, reminder, reminderAt } = usePush();
  const [changing, setChanging] = useState<"rest" | "reminder" | null>(null);
  const { busy, error, run } = useTask();
  const change = (which: "rest" | "reminder") => (on: boolean) => {
    if (busy) return;
    setChanging(which);
    void run(() => push.change({ [which]: on }));
  };
  return (
    <>
      <SwitchRow
        title="Rest timer"
        note="When rest ends and Formline isn’t on screen"
        checked={rest}
        busy={busy && changing === "rest"}
        onChange={change("rest")}
      />
      <SwitchRow
        title="Workout reminder"
        note={when(state)}
        checked={reminder}
        busy={busy && changing === "reminder"}
        onChange={change("reminder")}
      />
      {reminder && (
        <Time
          value={reminderAt}
          onChange={(minute) => {
            setChanging(null);
            return run(() => push.change({ reminderAt: minute }));
          }}
        />
      )}
      <Problem text={error} />
    </>
  );
}

/** iPhones report every turn of the wheel. Only where it stops is saved. */
const SETTLED = 700;

const clock = (minute: number) =>
  [Math.floor(minute / 60), minute % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");

function Time({
  value,
  onChange,
}: {
  value: number;
  onChange: (minute: number) => Promise<void>;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What is typed and not sent yet. Leaving the screen sends it at once. */
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => () => pending.current?.(), []);

  const change = (text: string) => {
    setTyped(text);
    clearTimeout(timer.current);
    pending.current = null;
    const [hours, minutes] = text.split(":").map(Number);
    const minute = hours * 60 + minutes;
    // Half typed, or cleared.
    if (!/^\d\d:\d\d/.test(text) || minute === value) return;
    pending.current = () => {
      pending.current = null;
      clearTimeout(timer.current);
      // If it was not saved, the field goes back to what is.
      void onChange(minute).finally(() => setTyped(null));
    };
    timer.current = setTimeout(() => pending.current?.(), SETTLED);
  };
  return (
    <label className="pu-time">
      <span>Time</span>
      <input
        className="ui-input"
        type="time"
        required
        value={typed ?? clock(value)}
        onChange={(event) => change(event.target.value)}
        onBlur={() => (pending.current ? pending.current() : setTyped(null))}
      />
    </label>
  );
}
