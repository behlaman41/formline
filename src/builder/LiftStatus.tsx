import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { InlineStatus } from "../ui/InlineStatus";
import { coverTap } from "../ui/tap";
import type { BuilderProps } from "./model";
import { undoChange, type Change } from "./slot-edits";

/* The last change to a lift. Kept outside the screens, because the sheet that
   makes it goes away, and so can the day it was made on. */

let last: Change | null = null;
const watchers = new Set<() => void>();
const subscribe = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

export function tellChange(change: Change | null) {
  last = change;
  watchers.forEach((watcher) => watcher());
}
export const useLastChange = () => useSyncExternalStore(subscribe, () => last);

const RECENT = 10_000;
/** For a screen that comes back: what it could have said is old by then. */
export function dropOldChange() {
  if (last && Date.now() - last.time > RECENT) tellChange(null);
}

/**
 * Says what changed at one lift, with Undo. Render it all the time below the
 * row, or where the row was. Without `at` it speaks of any lift. Undo goes once
 * a later change to the same day is in its way. A screen that comes back after
 * such a change says nothing: what it would tell of is history by then.
 */
export function LiftStatus({
  draft,
  update,
  at,
  onUndo,
  onExpire,
  ...line
}: Pick<BuilderProps, "draft" | "update"> & {
  at?: string;
  /** Right before the draft goes back. */
  onUndo?: () => void;
  /** Right before its time is up. */
  onExpire?: () => void;
  vacated?: boolean;
  returnTo?: string;
  before?: RefObject<number | null>;
  className?: string;
}) {
  const change = useLastChange();
  const told = change && (at === undefined || change.at === at) ? change : null;
  // Only what it finds when it comes up. A change is told together with its
  // draft, so one that cannot go back by then was overtaken on another screen.
  const [stale] = useState(() =>
    told && !undoChange(draft, told) ? told : null,
  );
  const mine = told === stale ? null : told;
  // Before anything is painted, so a line kept for a lift that went goes too.
  useLayoutEffect(() => {
    if (stale && last === stale) tellChange(null);
  }, [stale]);
  const latest = useRef({ draft, update, onUndo });
  latest.current = { draft, update, onUndo };
  const possible = !!mine && !!undoChange(draft, mine);
  // The same object for as long as it says the same, or its time starts over.
  const message = useMemo(
    () =>
      mine && {
        text: mine.text,
        undo: possible
          ? () => {
              const { draft, update, onUndo } = latest.current;
              const back = undoChange(draft, mine);
              onUndo?.();
              tellChange(null);
              if (back) update(back);
              // A lift comes up where Undo was.
              coverTap();
            }
          : undefined,
      },
    [mine, possible],
  );
  return (
    <InlineStatus
      message={message}
      onDone={() => {
        onExpire?.();
        tellChange(null);
      }}
      {...line}
    />
  );
}
