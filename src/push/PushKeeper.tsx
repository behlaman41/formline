import { Component, useEffect, useMemo, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useAccounts } from "../account/context";
import { go, here, parseRoute } from "../app/route";
import type { State } from "../model";
import { push } from "./client";
import { Outbox, RestWatch } from "./outbox";
import { reminders } from "./words";

export const usePush = () => useSyncExternalStore(push.subscribe, push.getView);

/** Work that is not saved until its screen is done, and signing in. */
const KEEP = ["new", "edit", "create", "signin", "join", "recover"];

/**
 * Shows nothing. It keeps what the server has to send in line with the log:
 * the end of a rest, and the next few reminders.
 */
export const PushKeeper = ({ state }: { state: State | null }) => (
  <Quiet>
    <Keeper state={state} />
  </Quiet>
);

/** A fault in this must not take the training log off the screen. */
class Quiet extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Keeper({ state }: { state: State | null }) {
  const { link, running, outcome } = useAccounts().view.sync;
  const view = usePush();
  const me = link.signedIn?.id ?? null;
  const active = state?.active ?? null;

  useEffect(() => push.use(me), [me]);

  // New ones after each change, because turning either off empties its list on
  // the server.
  const resting = me !== null && view.rest;
  const rest = useMemo(
    () =>
      resting
        ? new RestWatch(
            (items) => push.put("rest", items),
            () => document.visibilityState === "visible",
          )
        : null,
    [me, resting],
  );
  useEffect(() => () => rest?.stop(), [rest]);
  useEffect(() => rest?.update(active), [rest, active]);

  /** Sent once at every launch, whatever the server has. */
  const list = useMemo(
    () => new Outbox((items) => push.put("reminder", items), null),
    [me, view.reminders],
  );

  // Only from the log that is in the account, once this device has the newest.
  // A laptop with last week's log would otherwise remind of a workout that was
  // done on the phone.
  const current =
    me !== null &&
    link.accountId === me &&
    !link.unclaimed &&
    !link.paused &&
    !running &&
    outcome !== null;
  useEffect(() => {
    if (!current || !state || !view.reminders) return;
    const update = () =>
      list.want(reminders(state, view.reminderAt, Date.now()));
    update();
    // The day or the time zone may have changed.
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [list, current, state, view.reminders, view.reminderAt]);

  useEffect(() => {
    const look = () => {
      rest?.look();
      if (document.visibilityState !== "visible") return;
      void push.refresh();
      // Whoever has the app open has seen what they were about.
      void navigator.serviceWorker
        ?.getRegistration()
        .then((registration) => registration?.getNotifications?.())
        .then((shown) => shown?.forEach((notification) => notification.close()))
        .catch(() => {});
    };
    const online = () => {
      look();
      list.again();
    };
    look();
    document.addEventListener("visibilitychange", look);
    addEventListener("online", online);
    return () => {
      document.removeEventListener("visibilitychange", look);
      removeEventListener("online", online);
    };
  }, [rest, list]);

  // A tap on a notification while the app is open. sw.js sends this.
  useEffect(() => {
    const { serviceWorker } = navigator;
    if (!serviceWorker || !state) return;
    const open = ({ data }: MessageEvent) => {
      if (typeof data?.formlineOpen !== "string") return;
      const { page } = parseRoute(data.formlineOpen);
      if (KEEP.includes(here().page)) return;
      go(page === "workout" && active ? "workout" : "today");
    };
    serviceWorker.addEventListener("message", open);
    return () => serviceWorker.removeEventListener("message", open);
  }, [!state, !active]);

  return null;
}
