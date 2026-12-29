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

/**
 * Why the log that is here may not lend anything to a split, or be replaced by
 * one. `claim`: nobody has said yet whose it is. `account`: it is someone
 * else's, as earlier versions left it until the next sync.
 */
export type Doubt = "claim" | "account";

const doubtOf = (
  link: Pick<Link, "accountId" | "unclaimed" | "signedIn">,
): Doubt | null =>
  readerOf(link) === ownerOf(link)
    ? null
    : link.unclaimed
      ? "claim"
      : "account";

/**
 * What to say if a split of `owner` may not become the plan here, or null.
 * `stored` is the sync record at the moment of saving. `damaged`: the log does
 * not open, so nobody can be asked whose it is.
 */
export function refusalOf(
  owner: string,
  stored: unknown,
  damaged = false,
): string | null {
  const link: Link = { ...NO_LINK, ...(stored as Partial<Link> | undefined) };
  const doubt = doubtOf(link);
  // As the account gate has it: after signing out, only signing in opens the
  // log. A session that the server ended leaves it open.
  const locked =
    link.accountId !== null && !link.signedIn && !link.endedByServer;
  if (!locked && doubt === null && owner === ownerOf(link)) return null;
  if (damaged)
    return "The data on this device may be someone else’s, so a split can’t replace it. Your draft is kept.";
  if (locked)
    return "Nobody is signed in here. Sign in first. Your split is kept as a draft.";
  if (doubt === "claim")
    return "Someone signed in here. Answer “Is this training yours?” first. Your split is kept as a draft.";
  return "Someone else signed in here. Your split wasn’t saved.";
}

/**
 * Null until it is known, so one person's split never shows for another, not
 * even for a moment. With a `doubt`, their splits are not for the log here.
 */
export function useOwner(): { owner: string | null; doubt: Doubt | null } {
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
  return {
    owner: waiting && !looked ? null : owner,
    // A split that is open beside its own log goes on. Saving it checks again.
    doubt: link && owner !== ownerOf(link) ? doubtOf(link) : null,
  };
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
