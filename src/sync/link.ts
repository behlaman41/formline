import type { State } from "../model";
import type { StoredLog, SyncChanges } from "../storage";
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
  /** Someone else signed in than the one this data belongs to. */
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
  /** The session ended without anyone here asking for it. Shown until seen to. */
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

/** A copy of a log that was replaced, here or in the account. */
export interface Kept {
  /** When it was set aside. Also names it, so no two are the same. */
  keptAt: number;
  savedAt: number;
  /** It may hold something the account does not. Only the person removes it. */
  unsynced: boolean;
  /** Whether it was this device's log or the account's. Older ones: device. */
  from?: "device" | "account";
  state: State;
}

export interface Records {
  log: StoredLog | null;
  link: Link;
  kept: Kept[];
  nextSaveId: string;
}

export const isDirty = ({ log, link }: Pick<Records, "log" | "link">) =>
  log !== null && log.saveId !== link.cleanSaveId;

/**
 * Nothing, or a plan straight from Setup, which is nobody's work yet. A plan
 * that came from an account is someone's, however new it is on this device.
 */
export const isEmpty = ({ log, link }: Pick<Records, "log" | "link">) =>
  log === null ||
  (log.first &&
    link.baseRevision === null &&
    !log.state.active &&
    log.state.history.length === 0);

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
 * does not is never removed here, whatever their number or age: the person does
 * that. If the device is full, the whole change fails and nothing is replaced.
 * Of the others only the newest stays. Identical copies are kept once.
 */
function keep(kept: Kept[], copy: Kept): Kept[] {
  const same = kept.filter((other) => sameJson(other.state, copy.state));
  let { keptAt } = copy;
  while (kept.some((other) => other.keptAt === keptAt)) keptAt++;
  return [
    ...kept.filter((other) => other.unsynced && !same.includes(other)),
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
            first: log === null,
            version: {
              revision: (log?.version.revision ?? 0) + 1,
              saveId: nextSaveId,
            },
          },
  };
}

export type Write =
  | { type: "signedIn"; account: Account }
  /** `byServer`: nobody here asked for it, so they have to be told. */
  | { type: "signedOut"; byServer?: boolean }
  /** The person was told that backups are off, and wants it so. */
  | { type: "staySignedOut" }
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
  | { type: "moveToAccount"; accountId: string; saveId: string | null }
  /** This device's data goes to the account, or makes room for a new log. */
  | { type: "claim"; accountId: string; saveId: string | null }
  | {
      type: "startFresh";
      accountId: string;
      saveId: string | null;
      now: number;
    }
  /** `remote` and `state` are null if the account has nothing. */
  | {
      type: "switchAccount";
      accountId: string;
      saveId: string | null;
      remote: Remote | null;
      state: State | null;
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
  /** A backup file is about to replace the log, and with it the account's. */
  | { type: "replacing" }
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
  /** The log about to be replaced. Only a copy the account has too may go. */
  const setAside = (now: number, unsynced: boolean): { kept?: Kept[] } => {
    if (!log) return {};
    const { state, savedAt } = log;
    const from = "device";
    return {
      kept: keep(records.kept, { keptAt: now, savedAt, unsynced, from, state }),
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
      const { account } = write;
      const signedIn = { signedIn: account, endedByServer: false };
      if (link.accountId === account.id)
        return yes({
          ...signedIn,
          paused: link.paused?.kind === "account" ? null : link.paused,
        });
      // The data is nobody's yet, or there is none.
      if (link.accountId === null || link.unclaimed || log === null)
        return yes({
          ...NO_BASE,
          ...signedIn,
          accountId: account.id,
          unclaimed: !isEmpty(records),
        });
      return yes({ ...signedIn, paused: { kind: "account", account } });
    }

    case "signedOut": {
      const signedOut = {
        signedIn: null,
        // Another window may have signed out on purpose just before.
        endedByServer:
          write.byServer === true &&
          (link.signedIn !== null || link.endedByServer),
      };
      // Whoever signed in did not say that the data here is theirs.
      if (link.unclaimed)
        return yes({ ...NO_BASE, ...signedOut, accountId: null });
      return yes({
        ...signedOut,
        paused: link.paused?.kind === "account" ? null : link.paused,
      });
    }

    case "staySignedOut":
      return yes({ endedByServer: false });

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
        ...(clean && { lastSyncAt: write.now }),
        ...(write.uploaded && { lastUploadAt: write.now }),
      });
    }

    case "pause":
      if (link.accountId !== write.accountId || link.paused)
        return no("changed");
      return yes({ paused: write.pause });

    case "resume":
      return link.paused?.kind === write.kind
        ? yes({ paused: null })
        : no("changed");

    case "adopt": {
      const { accountId, saveId, remote, state, dropped, now } = write;
      if (link.accountId !== accountId || link.paused) return no("changed");
      const refusal = refuse(saveId);
      if (refusal) return refusal;
      // Nobody was asked, so there must be nothing to lose.
      const empty = isEmpty(records);
      if (dirty && !empty) return no("changed");
      const lacking =
        !empty && log !== null && (dropped || lacksWorkout(state, log.state));
      return yes(
        {
          ...baseFields(remote),
          cleanSaveId: nextSaveId,
          sent: null,
          replacing: null,
          unclaimed: false,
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
          paused: null,
        },
        {
          // The server keeps it for a while only.
          kept: keep(records.kept, {
            keptAt: write.now,
            savedAt: Date.parse(updatedAt),
            unsynced: true,
            from: "account",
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
          paused: null,
          lastSyncAt: write.now,
        },
        { state: write.state, ...setAside(write.now, true) },
      );
    }

    case "moveToAccount": {
      const { paused } = link;
      if (paused?.kind !== "account" || paused.account.id !== write.accountId)
        return no("changed");
      if (!shown(write.saveId)) return no("changed");
      return yes({ ...NO_BASE, accountId: paused.account.id });
    }

    case "claim": {
      const { paused } = link;
      if (paused?.kind !== "claim" || paused.account.id !== write.accountId)
        return no("changed");
      if (!shown(write.saveId)) return no("changed");
      return yes({ unclaimed: false, paused: null });
    }

    case "startFresh": {
      const { paused } = link;
      if (paused?.kind !== "claim" || paused.account.id !== write.accountId)
        return no("changed");
      const refusal = refuse(write.saveId);
      if (refusal) return refusal;
      return yes(
        { unclaimed: false, paused: null },
        { state: null, ...setAside(write.now, true) },
      );
    }

    case "switchAccount": {
      const { paused } = link;
      if (paused?.kind !== "account" || paused.account.id !== write.accountId)
        return no("changed");
      const refusal = refuse(write.saveId);
      if (refusal) return refusal;
      return yes(
        {
          ...NO_BASE,
          accountId: paused.account.id,
          ...(write.remote && {
            ...baseFields(write.remote),
            cleanSaveId: nextSaveId,
            lastSyncAt: write.now,
          }),
        },
        { state: write.state, ...setAside(write.now, true) },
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

    case "replacing":
      return yes({ replacing: link.baseRevision });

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
