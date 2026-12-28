import { useEffect, useState, useSyncExternalStore } from "react";
import { useAccounts } from "../account/context";
import type { State } from "../model";
import type { Link } from "../sync/link";
import { idbStore } from "../sync/store";
import type { Draft } from "./model";
import {
  carryDraft,
  DEVICE,
  EMPTY,
  shelfOf,
  subscribeDrafts,
  type Shelf,
} from "./storage";

/**
 * Whose split this is: the account that the log on this device belongs to. A
 * log nobody has claimed yet is only the device's.
 */
export const ownerOf = ({
  accountId,
  unclaimed,
}: Pick<Link, "accountId" | "unclaimed">): string =>
  accountId !== null && !unclaimed ? accountId : DEVICE;

/**
 * Null until it is known, so one person's split never shows for another, not
 * even for a moment.
 */
export function useOwner(): string | null {
  const { ready, sync } = useAccounts().view;
  // Accounts wait for a log that opens. The sync record opens without one.
  const [stored, setStored] = useState<string | null>(null);
  useEffect(() => {
    if (ready) return;
    let here = true;
    void idbStore.link().then(
      (link) => here && setStored(ownerOf(link)),
      () => here && setStored(DEVICE),
    );
    return () => {
      here = false;
    };
  }, [ready]);
  return ready ? ownerOf(sync.link) : stored;
}

export function useShelf(owner: string | null, state: State | null): Shelf {
  useEffect(() => {
    if (owner !== null) carryDraft(owner, state);
  }, [owner, state]);
  return useSyncExternalStore(subscribeDrafts, () =>
    owner === null ? EMPTY : shelfOf(owner),
  );
}

/** "2 of 4 days": the days with something in them. */
export const progress = ({ plan }: Draft): string =>
  `${plan.days.filter((day) => day.slots.length).length} of ${plan.days.length} days`;
