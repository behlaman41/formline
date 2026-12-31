import { changeRecords, readLink, type SyncRecords } from "../storage";
import {
  afterChanges,
  applyWrite,
  type Kept,
  type Link,
  NO_LINK,
  type Records,
  type Refusal,
  type Write,
} from "./link";

export type Written = { records: Records } & (
  { ok: true } | { ok: false; why: Refusal }
);

/** The sync record and the log. Every call is one transaction. */
export interface SyncStore {
  /** The link alone, which works when the log is damaged. */
  link(): Promise<Link>;
  read(): Promise<Records>;
  write(write: Write): Promise<Written>;
}

const linkOf = (stored: unknown): Link => ({
  ...NO_LINK,
  ...(stored as Partial<Link> | undefined),
});

/** Written before `before` was: which save was here first is not known. */
const isOlder = (stored: SyncRecords) =>
  !!(stored.link as Partial<Link> | undefined)?.unclaimed &&
  !("before" in (stored.link as Partial<Link>));

const recordsOf = (stored: SyncRecords): Records => ({
  ...stored,
  link: {
    ...linkOf(stored.link),
    // From now on, then. What comes after is known to be the account's.
    ...(isOlder(stored) && { before: stored.log?.saveId ?? null }),
  },
  kept: (stored.kept as Kept[] | undefined) ?? [],
});

export const idbStore: SyncStore = {
  link: async () => linkOf(await readLink()),
  read: () =>
    changeRecords((stored) => {
      const value = recordsOf(stored);
      return isOlder(stored)
        ? { value, changes: { link: value.link } }
        : { value };
    }),
  write: (write) =>
    changeRecords<Written>((stored) => {
      const records = recordsOf(stored);
      const verdict = applyWrite(records, write);
      if (!verdict.ok)
        return { value: { ok: false, why: verdict.why, records } };
      const { changes } = verdict;
      return {
        changes,
        value: { ok: true, records: afterChanges(records, changes) },
      };
    }),
};
