import type { State } from "../model";
import { nextRevision, type StoredLog, type SyncChanges } from "../storage";
import { sameJson } from "./document";

/*
 * What this device knows about the account its data belongs to, and every way
 * in which that may change. docs/ACCOUNTS.md calls it the persisted state.
 *
 * `applyWrite` is pure. The app runs it inside one IndexedDB transaction, on
 * records read in that transaction. So each rule here holds at the moment of
 * writing, whatever happened since the decision to write was made.
 */

export interface Account {
  id: string;
  displayName: string;
  isAdmin: boolean;
  createdAt: string;
}

/** A version on the server that local data can be made from. */
export interface Base {
  storeId: string;
  revision: string;
  updatedAt: string;
}

export interface Remote extends Base {
  deviceLabel: string;
  /** The document as fetched. It passed `readDocument`. */
  data: unknown;
}

/** What makes the question different, not what may be answered. */
export type AskReason = "both" | "first" | "restored" | "unknown";

export type Pause =
  | { kind: "ask"; reason: AskReason; remote: Remote }
  /**
   * Someone else signed in than the one this data belongs to. Only earlier
   * versions of the app waited here. The next run puts the log away.
   */
  | { kind: "account"; account: Account }
  /** This data was never in any account. Asked before the first upload. */
  | { kind: "claim"; account: Account }
  | { kind: "update_needed"; build: string }
  | { kind: "too_large"; maxBytes: number };

export interface Link {
  version: 1;
  /** Whose data this is. Kept after signing out. */
  accountId: string | null;
  /**
   * The data was here before anyone signed in, and nobody has said yet that it
   * belongs in this account. Nothing is uploaded until then.
   */
  unclaimed: boolean;
  /**
   * The save that was here when they signed in, until someone decides about it.
   * It keeps the owner it had: the device. See `predates`.
   */
  before: string | null;
  storeId: string | null;
  baseRevision: string | null;
  baseUpdatedAt: string | null;
  /** The save that equals the base. Any other save ID means "dirty". */
  cleanSaveId: string | null;
  /** The last upload whose answer never came. */
  sent: unknown;
  /**
   * The revision that the person decided to replace, although this device does
   * not have everything in it. The upload that does so says it to the server.
   */
  replacing: string | null;
  paused: Pause | null;
  /** Who is signed in, as far as this device knows. Null after signing out. */
  signedIn: Account | null;
  /** The session ended without anyone here asking for it. Shown until they sign in. */
  endedByServer: boolean;
  lastSyncAt: number | null;
  lastUploadAt: number | null;
  /**
   * The newest security event the person has seen here, or when they signed in.
   * Always the server's time, because this device's clock can be wrong.
   */
  seenSecurityAt: string | null;
}

export const NO_LINK: Link = {
  version: 1,
  accountId: null,
  unclaimed: false,
  before: null,
  storeId: null,
  baseRevision: null,
  baseUpdatedAt: null,
  cleanSaveId: null,
  sent: null,
  replacing: null,
  paused: null,
  signedIn: null,
  endedByServer: false,
  lastSyncAt: null,
  lastUploadAt: null,
  seenSecurityAt: null,
};

/** What has to be known about a log to go on with it where it was left. */
type Place = Pick<
  Link,
  | "unclaimed"
  | "storeId"
  | "baseRevision"
  | "baseUpdatedAt"
  | "sent"
  | "replacing"
  | "paused"
  | "lastSyncAt"
  | "lastUploadAt"
  | "seenSecurityAt"
>;

/** A copy of a log that was replaced, here or in the account. */
export interface Kept {
  /** When it was set aside. Also names it, so no two are the same. */
  keptAt: number;
  savedAt: number;
  /** It may hold something the account does not. Only the person removes it. */
  unsynced: boolean;
  /**
   * The account had this very log. Only such a copy ever makes room by itself.
   * Absent in copies from before this was noted, so those stay.
   */
  uploaded?: true;
  /** Whether it was this device's log or the account's. Older ones: device. */
  from?: "device" | "account";
  /** Whose it is. Nobody else is shown it. Null or absent: not known. */
  accountId?: string | null;
  /**
   * It is this account's log, put away because someone else signed in. It
   * comes back with its owner, who then goes on as if nothing had happened.
   */
  away?: Place & { clean: boolean; worked: boolean };
  state: State;
}

/** What may be shown on a device that holds the log of `accountId`. */
export const isOwn = (copy: Kept, accountId: string | null) =>
  (copy.accountId ?? null) === null || copy.accountId === accountId;

export interface Records {
  log: StoredLog | null;
  link: Link;
  kept: Kept[];
  nextSaveId: string;
}

export const isDirty = ({ log, link }: Pick<Records, "log" | "link">) =>
  log !== null && log.saveId !== link.cleanSaveId;

/** Nobody trained with it, and it never was in an account. */
const isNew = ({ log, link }: Pick<Records, "log" | "link">) =>
  log !== null &&
  link.baseRevision === null &&
  !log.state.active &&
  log.state.history.length === 0;

/**
 * Nothing, or a plan straight from Setup, which is nobody's work yet. A plan
 * that came from an account is someone's, however new it is on this device.
 */
export const isEmpty = (records: Pick<Records, "log" | "link">) =>
  records.log === null || (records.log.first && isNew(records));

/**
 * Whether the log is still the very one that was here before the sign-in, with
 * nobody having said whose it is. One save under the account ends that: what
 * was made or trained there belongs to it, with whatever it was added to.
 */
export const predates = ({ log, link }: Pick<Records, "log" | "link">) =>
  log !== null && link.before === log.saveId;

/** Whether a log that takes the place of this one replaces the account's too. */
export const goesUp = ({ log, link }: Pick<Records, "log" | "link">) =>
  log !== null && link.baseRevision !== null && link.paused === null;

/**
 * Whether `old` has a finished workout that `next` does not. The ID alone names
 * a place in the plan, which two devices can both have trained.
 */
function lacksWorkout(next: State, old: State): boolean {
  const name = ({ id, startedAt }: State["history"][number]) =>
    `${id}@${startedAt}`;
  const there = new Set(next.history.map(name));
  return old.history.some((session) => !there.has(name(session)));
}

/**
 * The rule for how long copies stay. One that may hold something the account
 * does not, or that is not known to have been in it, is never removed here,
 * whatever their number or age: the person does that. If the device is full, the
 * whole change fails and nothing is replaced. Of the others only the newest
 * stays. Identical copies are kept once. Each
 * account has its own, and a log that was put away is not one of them.
 */
function keep(kept: Kept[], copy: Kept): Kept[] {
  const owner = copy.accountId ?? null;
  const touches = (other: Kept) =>
    !other.away && (owner === null || isOwn(other, owner));
  const same = kept.filter(
    (other) => touches(other) && sameJson(other.state, copy.state),
  );
  let { keptAt } = copy;
  while (kept.some((other) => other.keptAt === keptAt)) keptAt++;
  return [
    ...kept.filter(
      (other) =>
        !touches(other) ||
        ((other.unsynced || !other.uploaded) && !same.includes(other)),
    ),
    {
      ...copy,
      keptAt,
      unsynced: copy.unsynced || same.some((other) => other.unsynced),
    },
  ];
}

/** The records after a write, for whoever has to go on from there. */
export function afterChanges(records: Records, changes: SyncChanges): Records {
  const { log, nextSaveId } = records;
  const { state } = changes;
  const revision = nextRevision(log, changes.worked);
  return {
    ...records,
    link: (changes.link as Link | undefined) ?? records.link,
    kept: (changes.kept as Kept[] | undefined) ?? records.kept,
    log:
      state === undefined
        ? log
        : state && {
            state,
            saveId: nextSaveId,
            savedAt: Date.now(),
            first: revision === 1,
            version: { revision, saveId: nextSaveId },
          },
  };
}

export type Write =
  /** If it is someone else, the log here is put away and theirs comes back. */
  | { type: "signedIn"; account: Account; now: number }
  /** `byServer`: nobody here asked for it, so they have to be told. */
  | { type: "signedOut"; byServer?: boolean }
  /** The server confirmed that it has the base this device has. */
  | {
      type: "checked";
      accountId: string;
      from: string | null;
      storeId: string;
      now: number;
    }
  | { type: "sending"; accountId: string; document: unknown }
  /**
   * `cleanSaveId` is the save that equals the base, or null if none does.
   * `from` is the base revision this was decided on, here and in "checked".
   */
  | {
      type: "base";
      accountId: string;
      from: string | null;
      base: Base;
      cleanSaveId: string | null;
      now: number;
      uploaded: boolean;
    }
  | { type: "pause"; accountId: string; pause: Pause }
  | { type: "resume"; kind: Pause["kind"] }
  /**
   * Replaces the log with the account's. `saveId` is the log it was about.
   * `dropped`: on the way there, someone knowingly replaced what this device
   * has, so the account's log may lack some of it.
   */
  | {
      type: "adopt";
      accountId: string;
      saveId: string | null;
      remote: Remote;
      state: State;
      dropped: boolean;
      now: number;
    }
  /**
   * The answers to a question. `saveId` is the log that was shown, and `state`
   * the account's.
   */
  | {
      type: "keepDevice";
      revision: string;
      saveId: string | null;
      state: State;
      now: number;
    }
  | {
      type: "useAccount";
      revision: string;
      saveId: string | null;
      state: State;
      now: number;
    }
  /** This device's data goes to the account, or makes room for a new log. */
  | { type: "claim"; accountId: string; saveId: string | null }
  | {
      type: "startFresh";
      accountId: string;
      saveId: string | null;
      now: number;
    }
  /** Goes back to an earlier copy, as a change made on this device. */
  | {
      type: "goBack";
      accountId: string;
      saveId: string | null;
      state: State;
      now: number;
    }
  /**
   * A file or a kept copy takes the place of the log. All but `state` and `now`
   * is what the question showed. `uploads`: the account's log goes as well.
   */
  | {
      type: "restore";
      accountId: string | null;
      saveId: string | null;
      uploads: boolean;
      state: State;
      now: number;
    }
  | { type: "sawSecurity"; accountId: string; at: string }
  | { type: "removeKept"; keptAt: number };

/**
 * Why nothing was written. `changed`: what the decision was based on is no
 * longer so. `active`: a workout is in progress.
 */
export type Refusal = "changed" | "active";

export type Verdict =
  | { ok: true; changes: SyncChanges & { link: Link } }
  | { ok: false; why: Refusal };

const no = (why: Refusal): Verdict => ({ ok: false, why });

const baseFields = ({ storeId, revision, updatedAt }: Base) => ({
  storeId,
  baseRevision: revision,
  baseUpdatedAt: updatedAt,
});

/** What is no longer known when the data goes to another account, or to none. */
const NO_BASE = {
  unclaimed: false,
  before: null,
  storeId: null,
  baseRevision: null,
  baseUpdatedAt: null,
  cleanSaveId: null,
  sent: null,
  replacing: null,
  paused: null,
  lastSyncAt: null,
  lastUploadAt: null,
  seenSecurityAt: null,
};

/** Puts the log of the account that was here away, with where it stood. */
function putAway({ log, link, kept }: Records, now: number): Kept[] {
  const { accountId } = link;
  // Copies from before they had an owner were made while it was here.
  const owned = kept.map((copy) => ({
    ...copy,
    accountId: copy.accountId ?? accountId,
  }));
  if (!log) return owned;
  let keptAt = now;
  while (kept.some((copy) => copy.keptAt === keptAt)) keptAt++;
  const { unclaimed, storeId, baseRevision, baseUpdatedAt } = link;
  const { sent, replacing } = link;
  const { lastSyncAt, lastUploadAt, seenSecurityAt } = link;
  return [
    ...owned,
    {
      keptAt,
      savedAt: log.savedAt,
      unsynced: true,
      from: "device",
      accountId,
      away: {
        unclaimed,
        storeId,
        baseRevision,
        baseUpdatedAt,
        sent,
        replacing,
        paused: link.paused?.kind === "account" ? null : link.paused,
        lastSyncAt,
        lastUploadAt,
        seenSecurityAt,
        clean: !isDirty({ log, link }),
        worked: !log.first,
      },
      state: log.state,
    },
  ];
}

/** The records with a log that was put away in place again. */
function bringBack(
  copy: Kept & { away: object },
  kept: Kept[],
  nextSaveId: string,
): { link: Partial<Link>; others: Omit<SyncChanges, "link"> } {
  const { clean, worked, ...place } = copy.away;
  return {
    link: {
      ...NO_BASE,
      ...place,
      cleanSaveId: clean ? nextSaveId : null,
      accountId: copy.accountId ?? null,
    },
    others: {
      state: copy.state,
      worked,
      kept: kept.filter(({ keptAt }) => keptAt !== copy.keptAt),
    },
  };
}
const isAway = (copy: Kept): copy is Kept & { away: object } => !!copy.away;

export function applyWrite(records: Records, write: Write): Verdict {
  const { log, link, nextSaveId } = records;
  const dirty = isDirty(records);
  const yes = (
    change: Partial<Link>,
    others: Omit<SyncChanges, "link"> = {},
  ): Verdict => ({
    ok: true,
    changes: { ...others, link: { ...link, ...change } },
  });
  /** Nobody has said yet whose a log is that was here before the account. */
  const owner = predates(records) ? null : link.accountId;
  /** The log about to be replaced. Only a copy the account has too may go. */
  const setAside = (now: number, unsynced: boolean): { kept?: Kept[] } => {
    if (!log) return {};
    const { state, savedAt } = log;
    return {
      kept: keep(records.kept, {
        keptAt: now,
        savedAt,
        unsynced,
        ...(!unsynced && { uploaded: true }),
        from: "device",
        accountId: owner,
        state,
      }),
    };
  };
  const still = (base: string | null) => link.baseRevision === base;
  const shown = (saveId: string | null) => (log?.saveId ?? null) === saveId;
  /** It has to be the log the decision was about, and not in use. */
  const refuse = (saveId: string | null): Verdict | null => {
    if (!shown(saveId)) return no("changed");
    return log?.state.active && dirty ? no("active") : null;
  };

  switch (write.type) {
    case "signedIn": {
      const { account, now } = write;
      const signedIn = { signedIn: account, endedByServer: false };
      if (link.accountId === account.id)
        return yes({
          ...signedIn,
          paused: link.paused?.kind === "account" ? null : link.paused,
        });
      // The data is nobody's yet, or there is none.
      if (link.accountId === null || predates(records))
        return yes({
          ...NO_BASE,
          ...signedIn,
          accountId: account.id,
          unclaimed: !isEmpty(records),
          // Whatever becomes of the first requests, this keeps its owner.
          before: log?.saveId ?? null,
        });
      // It is someone else's. They must find it as they left it, and nobody
      // else may see it, change it or have it in their account.
      const kept = putAway(records, now);
      const back = kept.find(
        (copy) => isAway(copy) && copy.accountId === account.id,
      ) as (Kept & { away: object }) | undefined;
      if (back) {
        const { link: place, others } = bringBack(back, kept, nextSaveId);
        return yes({ ...place, ...signedIn }, others);
      }
      return yes(
        {
          ...NO_BASE,
          ...signedIn,
          accountId: account.id,
        },
        { kept, ...(log && { state: null }) },
      );
    }

    case "signedOut": {
      const signedOut = {
        signedIn: null,
        // Another window may have signed out on purpose just before.
        endedByServer:
          write.byServer === true &&
          (link.signedIn !== null || link.endedByServer),
      };
      // Whoever signed in did not say that this is theirs, and added nothing.
      if (predates(records))
        return yes({ ...NO_BASE, ...signedOut, accountId: null });
      return yes({
        ...signedOut,
        paused: link.paused?.kind === "account" ? null : link.paused,
      });
    }

    case "checked":
      if (link.accountId !== write.accountId || !still(write.from))
        return no("changed");
      return yes({
        storeId: write.storeId,
        lastSyncAt: write.now,
        sent: link.storeId === write.storeId ? link.sent : null,
      });

    case "sending":
      if (link.accountId !== write.accountId || link.paused || link.unclaimed)
        return no("changed");
      return yes({ sent: write.document });

    case "base": {
      if (link.accountId !== write.accountId || !still(write.from))
        return no("changed");
      const clean = write.cleanSaveId !== null;
      return yes({
        ...baseFields(write.base),
        // If something was saved since, this is not its save ID: still dirty.
        cleanSaveId: clean ? write.cleanSaveId : null,
        sent: null,
        replacing: null,
        unclaimed: false,
        before: null,
        ...(clean && { lastSyncAt: write.now }),
        ...(write.uploaded && { lastUploadAt: write.now }),
      });
    }

    case "pause":
      if (link.accountId !== write.accountId || link.paused)
        return no("changed");
      return yes({
        paused: write.pause,
        // Until the answer a plan from before may be someone else's too.
        ...(write.pause.kind === "ask" &&
          predates(records) && { unclaimed: true }),
      });

    case "resume":
      return link.paused?.kind === write.kind
        ? yes({ paused: null })
        : no("changed");

    case "adopt": {
      const { accountId, saveId, remote, state, dropped, now } = write;
      if (link.accountId !== accountId || link.paused) return no("changed");
      const refusal = refuse(saveId);
      if (refusal) return refusal;
      // Nobody was asked, so the account must have all of it.
      if (dirty) return no("changed");
      const lacking =
        log !== null && (dropped || lacksWorkout(state, log.state));
      return yes(
        {
          ...baseFields(remote),
          cleanSaveId: nextSaveId,
          sent: null,
          replacing: null,
          unclaimed: false,
          before: null,
          lastSyncAt: now,
        },
        { state, ...setAside(now, lacking) },
      );
    }

    case "keepDevice": {
      const { paused } = link;
      if (paused?.kind !== "ask" || paused.remote.revision !== write.revision)
        return no("changed");
      // A workout in progress does not matter: this log stays.
      if (!shown(write.saveId)) return no("changed");
      const { revision, updatedAt } = paused.remote;
      return yes(
        {
          ...baseFields(paused.remote),
          cleanSaveId: null,
          sent: null,
          replacing: revision,
          unclaimed: false,
          before: null,
          paused: null,
        },
        {
          // The server keeps it for a while only.
          kept: keep(records.kept, {
            keptAt: write.now,
            savedAt: Date.parse(updatedAt),
            unsynced: true,
            from: "account",
            accountId: link.accountId,
            state: write.state,
          }),
        },
      );
    }

    case "useAccount": {
      const { paused } = link;
      if (paused?.kind !== "ask" || paused.remote.revision !== write.revision)
        return no("changed");
      const refusal = refuse(write.saveId);
      if (refusal) return refusal;
      return yes(
        {
          ...baseFields(paused.remote),
          cleanSaveId: nextSaveId,
          sent: null,
          replacing: null,
          unclaimed: false,
          before: null,
          paused: null,
          lastSyncAt: write.now,
        },
        { state: write.state, ...setAside(write.now, true) },
      );
    }

    case "claim": {
      const { paused } = link;
      if (paused?.kind !== "claim" || paused.account.id !== write.accountId)
        return no("changed");
      if (!shown(write.saveId)) return no("changed");
      return yes({ unclaimed: false, before: null, paused: null });
    }

    case "startFresh": {
      const { paused } = link;
      if (paused?.kind !== "claim" || paused.account.id !== write.accountId)
        return no("changed");
      const refusal = refuse(write.saveId);
      if (refusal) return refusal;
      return yes(
        { unclaimed: false, before: null, paused: null },
        { state: null, ...setAside(write.now, true) },
      );
    }

    case "goBack": {
      if (link.accountId !== write.accountId || link.paused)
        return no("changed");
      if (!shown(write.saveId)) return no("changed");
      if (log?.state.active) return no("active");
      // The new save ID makes it dirty, and the base stays the current
      // revision, so the next run uploads it as an ordinary change.
      return yes(
        { replacing: link.baseRevision },
        { state: write.state, ...setAside(write.now, true) },
      );
    }

    case "restore": {
      // A workout in progress may go. The question says so.
      if (link.accountId !== write.accountId || !shown(write.saveId))
        return no("changed");
      if (goesUp(records) !== write.uploads) return no("changed");
      return yes(write.uploads ? { replacing: link.baseRevision } : {}, {
        state: write.state,
        ...setAside(write.now, true),
      });
    }

    case "sawSecurity":
      if (link.accountId !== write.accountId) return no("changed");
      return yes({ seenSecurityAt: write.at });

    case "removeKept":
      return yes(
        {},
        { kept: records.kept.filter((copy) => copy.keptAt !== write.keptAt) },
      );
  }
}
