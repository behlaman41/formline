import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAccounts } from "../account/context";
import { here, leave } from "../app/route";
import type { State } from "../model";
import { NO_LINK, type Link } from "../sync/link";
import { idbStore } from "../sync/store";
import type { Draft } from "./model";
import {
  awaitsDraft,
  checkLog,
  DEVICE,
  EMPTY,
  shelfOf,
  subscribeDrafts,
  type Shelf,
} from "./storage";

/**
 * Whose log is on this device. A log nobody has claimed yet is only the
 * device's.
 */
export const ownerOf = ({
  accountId,
  unclaimed,
}: Pick<Link, "accountId" | "unclaimed">): string =>
  accountId !== null && !unclaimed ? accountId : DEVICE;

/**
 * Whose splits to show. Someone who signed in beside a log that is not theirs,
 * or that they have not said is theirs, gets their own.
 */
export const readerOf = (
  link: Pick<Link, "accountId" | "unclaimed" | "signedIn">,
): string => link.signedIn?.id ?? ownerOf(link);

/**
 * The same while nobody checks who may see the log, as when it does not open.
 * Then someone who signed out is not here, and what is made is the device's.
 */
export const visitorOf = (
  link: Pick<Link, "accountId" | "unclaimed" | "signedIn" | "endedByServer">,
): string => (link.signedIn || link.endedByServer ? readerOf(link) : DEVICE);

/** Whether the split of `owner` may become the plan of the log that is here. */
export const holds = (
  owner: string,
  link: Pick<Link, "accountId" | "unclaimed" | "signedIn">,
): boolean => owner === ownerOf(link) || owner === readerOf(link);

/**
 * Null until it is known, so one person's split never shows for another, not
 * even for a moment.
 */
export function useOwner(): string | null {
  const { ready, sync } = useAccounts().view;
  const building = here().page === "build";
  // Accounts wait for a log that opens. The sync record opens without one. If
  // it did not open for them, their link is still the first one.
  const read = ready && sync.link !== NO_LINK;
  const [stored, setStored] = useState<Link | null>(null);
  useEffect(() => {
    if (read) return;
    let current = true;
    void idbStore.link().then(
      (link) => current && setStored(link),
      // Nobody knows whose a draft is, so none opens.
      () => current && building && leave("today"),
    );
    return () => {
      current = false;
    };
  }, [read, building]);
  const known = read ? sync.link : stored;
  const shown = useRef<string | null>(null);
  // A split that is open in the builder stays with its log, which nothing
  // replaces meanwhile, when someone signs in in another window.
  const ownerIn = (link: Link) => {
    const log = ownerOf(link);
    if (building && log === shown.current) return log;
    return read ? readerOf(link) : visitorOf(link);
  };
  const seen = known && ownerIn(known);
  // An open draft that leaves the device was used up, or went to an account
  // that sync has yet to show here. What is stored now tells which.
  const none = useSyncExternalStore(
    subscribeDrafts,
    () => shelfOf(DEVICE).kind === "empty",
  );
  const left = building && none && seen === DEVICE;
  const [latest, setLatest] = useState<Link | null>(null);
  useEffect(() => {
    if (!left) return;
    let current = true;
    void idbStore.link().then(
      (link) => current && setLatest(link),
      () => current && setLatest(NO_LINK),
    );
    return () => {
      current = false;
    };
  }, [left]);
  const link = left ? latest : known;
  const owner = link && ownerIn(link);
  useEffect(() => {
    shown.current = owner;
  });
  // This log may just have been claimed, and its draft be on the way.
  const waiting = useSyncExternalStore(
    subscribeDrafts,
    () => link !== null && owner === ownerOf(link) && awaitsDraft(owner),
  );
  // If that cannot be read, they go on without it, and a later look finds it.
  const [looked, setLooked] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    let current = true;
    void checkLog().then(() => current && setLooked(true));
    return () => {
      current = false;
      setLooked(false);
    };
  }, [waiting]);
  return waiting && !looked ? null : owner;
}

/** The log on screen is no evidence of whose a draft is, so it is not used. */
export function useShelf(owner: string | null, _state?: State | null): Shelf {
  return useSyncExternalStore(subscribeDrafts, () =>
    owner === null ? EMPTY : shelfOf(owner),
  );
}

/** "2 of 4 days": the days with something in them. */
export const progress = ({ plan }: Draft): string =>
  `${plan.days.filter((day) => day.slots.length).length} of ${plan.days.length} days`;
