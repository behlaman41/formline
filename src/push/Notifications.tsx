import { ChevronDown } from "lucide-react";
import { useState } from "react";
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
        <Hour
          value={reminderAt}
          onChange={(minute) => {
            setChanging(null);
            void run(() => push.change({ reminderAt: minute }));
          }}
        />
      )}
      <Problem text={error} />
    </>
  );
}

/** As the person's own clock says it, such as "18:00" or "6:00 PM". */
const clock = (hour: number) =>
  new Date(2027, 0, 1, hour).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

/** The server sends them once an hour, so no finer time would be true. */
const Hour = ({
  value,
  onChange,
}: {
  value: number;
  onChange: (minute: number) => void;
}) => (
  <label className="pu-hour" data-press>
    <span>Around</span>
    <select
      className="ui-input"
      value={value / 60}
      onChange={(event) => onChange(Number(event.target.value) * 60)}
    >
      {Array.from({ length: 24 }, (_, hour) => (
        <option key={hour} value={hour}>
          {clock(hour)}
        </option>
      ))}
    </select>
    <ChevronDown size={16} aria-hidden="true" />
  </label>
);
