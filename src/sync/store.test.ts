import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import "fake-indexeddb/auto";
import type { SyncStore } from "./store";
import { NEW_PLAN, person, withWorkout, workouts } from "./testing/world";
import { documentOf } from "./document";
import { isDirty, isEmpty } from "./link";

type Storage = typeof import("../storage");
interface Window {
  storage: Storage;
  store: SyncStore;
}
let main: Window;

/** A second copy of the modules behaves like a second browser window. */
async function openWindow(): Promise<Window> {
  vi.resetModules();
  const storage = await import("../storage");
  const { idbStore } = await import("./store");
  return { storage, store: idbStore };
}

beforeEach(async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  main = await openWindow();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const base = {
  storeId: "s",
  revision: "1.a",
  updatedAt: "2027-01-10T12:00:00Z",
};
const remote = (state = workouts(3)) => ({
  ...base,
  revision: "2.b",
  deviceLabel: "Safari on iPhone",
  data: documentOf(state),
});

/** Signed in, with a workout that is backed up. */
async function synced({ storage, store }: Window) {
  await storage.saveState(NEW_PLAN);
  await storage.saveState(workouts(1));
  await store.write({ type: "signedIn", account: person("ann"), now: 1 });
  const { log } = await store.read();
  await store.write({
    type: "base",
    accountId: "ann",
    from: null,
    base,
    cleanSaveId: log!.saveId,
    now: 1,
    uploaded: true,
  });
}

it("every save makes it dirty, in the same transaction", async () => {
  await synced(main);
  expect(isDirty(await main.store.read())).toBe(false);
  // Nothing about sync is called here. The save alone does it.
  await main.storage.saveState(workouts(2));
  expect(isDirty(await main.store.read())).toBe(true);
  // A window that crashes right after the save finds it as well.
  expect(isDirty(await (await openWindow()).store.read())).toBe(true);
});

it("counts a plan straight from Setup as no data, and an edit as data", async () => {
  await main.storage.saveState(NEW_PLAN);
  expect(isEmpty(await main.store.read())).toBe(true);
  await main.storage.saveState({ ...NEW_PLAN, skipDeload: true });
  expect(isEmpty(await main.store.read())).toBe(false);
});

it("replaces the log, sets it aside and moves the base together or not at all", async () => {
  await synced(main);
  const before = await main.store.read();
  const state = workouts(3);
  const adopt = {
    type: "adopt",
    accountId: "ann",
    saveId: before.log!.saveId,
    remote: remote(state),
    state,
    dropped: false,
    now: 9,
  } as const;

  const put = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
    this: IDBObjectStore,
    value: unknown,
    key?: IDBValidKey,
  ) {
    if (key === "kept") throw new DOMException("Full", "QuotaExceededError");
    return put.call(this, value, key);
  } as never);
  await expect(main.store.write(adopt)).rejects.toThrow(/out of storage/);
  vi.restoreAllMocks();
  const { log, link, kept } = await main.store.read();
  expect({ log, link, kept }).toEqual({
    log: before.log,
    link: before.link,
    kept: [],
  });

  const written = await main.store.write(adopt);
  expect(written.ok).toBe(true);
  const after = await main.store.read();
  expect(after.log!.state).toEqual(state);
  expect(after.link.baseRevision).toBe("2.b");
  expect(isDirty(after)).toBe(false);
  expect(after.kept).toMatchObject([{ state: before.log!.state }]);
  // What it reports is what is stored.
  expect(written.records.link).toEqual(after.link);
  expect(written.records.log!.saveId).toBe(after.log!.saveId);
});

it("refuses to replace a log that was saved since", async () => {
  await synced(main);
  const { log } = await main.store.read();
  const mine = workouts(2);
  await main.storage.saveState(mine);
  const state = workouts(3);
  const written = await main.store.write({
    type: "adopt",
    accountId: "ann",
    saveId: log!.saveId,
    remote: remote(state),
    state,
    dropped: false,
    now: 9,
  });
  expect(written).toMatchObject({ ok: false, why: "changed" });
  expect((await main.store.read()).log!.state).toEqual(mine);
});

it("a window with the old log cannot save over the new one", async () => {
  await synced(main);
  const other = await openWindow();
  await other.storage.loadState();
  const { log } = await main.store.read();
  const state = workouts(3);
  await main.store.write({
    type: "adopt",
    accountId: "ann",
    saveId: log!.saveId,
    remote: remote(state),
    state,
    dropped: false,
    now: 9,
  });
  // Not even the window that replaced it, until it shows the new log.
  for (const { storage } of [main, other])
    await expect(
      storage.saveState(withWorkout(log!.state)),
    ).rejects.toMatchObject({ code: "conflict" });
  const { peekState, acceptVersion, holdsVersion, saveState } = main.storage;
  const stored = await peekState();
  expect(holdsVersion(stored!.version)).toBe(false);
  acceptVersion(stored!.version);
  expect(holdsVersion(stored!.version)).toBe(true);
  await saveState(withWorkout(stored!.state));
  expect(isDirty(await main.store.read())).toBe(true);
});

it("puts the log away for another account, and brings it back", async () => {
  await synced(main);
  const { log, link: before } = await main.store.read();
  const signIn = (id: string) =>
    main.store.write({ type: "signedIn", account: person(id), now: 9 });
  expect((await signIn("bob")).records.log).toBeNull();
  // A window that still shows Ann's log can not save it into Bob's.
  await expect(
    main.storage.saveState(withWorkout(log!.state)),
  ).rejects.toMatchObject({ code: "conflict" });
  main.storage.acceptVersion(null);
  await main.storage.saveState(NEW_PLAN);
  const { kept, link } = await main.store.read();
  expect(kept).toMatchObject([{ accountId: "ann", state: log!.state }]);
  expect(link).toMatchObject({ accountId: "bob", baseRevision: null });

  await signIn("ann");
  const back = await main.store.read();
  expect(back.log!.state).toEqual(log!.state);
  expect(back.link.baseRevision).toBe(before.baseRevision);
  expect(isDirty(back)).toBe(false);
  expect(back.kept).toMatchObject([{ accountId: "bob", state: NEW_PLAN }]);
});

it("what replaces a damaged log does not count as made from the base", async () => {
  await synced(main);
  // Damage it the way a browser fault would.
  const db = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open("formline", 1);
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise<void>((resolve) => {
    const tx = db.transaction("snapshots", "readwrite");
    tx.objectStore("snapshots").put({ version: 1, revision: 5 }, "current");
    tx.oncomplete = () => resolve();
  });
  db.close();
  const { storage, store } = await openWindow();
  await expect(storage.loadState()).rejects.toMatchObject({ code: "corrupt" });
  await expect(store.read()).rejects.toMatchObject({ code: "corrupt" });
  // The link can still be read, so the app knows whose data this was.
  expect(await store.link()).toMatchObject({ accountId: "ann" });
  await storage.replaceState(NEW_PLAN);
  const records = await store.read();
  expect(records.link).toMatchObject({ accountId: "ann", baseRevision: null });
  // So the next run fetches the account's log instead of overwriting it.
  expect(isEmpty(records)).toBe(true);
});

it("does not change the format that earlier versions of the app read", async () => {
  await synced(main);
  const { databases } = indexedDB;
  expect(await databases.call(indexedDB)).toEqual([
    { name: "formline", version: 1 },
  ]);
});

it("gives damaged data only to the account whose log it was", async () => {
  await synced(main);
  const damage = async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("formline", 1);
      request.onsuccess = () => resolve(request.result);
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction("snapshots", "readwrite");
      tx.objectStore("snapshots").put({ version: 1, private: "x" }, "current");
      tx.oncomplete = () => resolve();
    });
    db.close();
  };
  await damage();
  const { store, storage } = await openWindow();
  const who = async (id: string | null, byServer = false) => {
    if (id)
      await store.write({ type: "signedIn", account: person(id), now: 9 });
    else await store.write({ type: "signedOut", byServer });
  };
  await storage.loadState().catch(() => {});
  expect(await storage.damagedData("current")).toContain("private");
  await storage.replaceState(NEW_PLAN);
  expect(await storage.damagedData("previous")).toContain("private");
  await who(null, true);
  expect(await storage.damagedData("previous")).toContain("private");
  await who(null);
  await who("bob");
  expect(await storage.damagedData("previous")).toBeNull();
  await who(null);
  expect(await storage.damagedData("previous")).toBeNull();
  await who("ann");
  expect(await storage.damagedData("previous")).toContain("private");
});

it("does not give a signed-out device's damaged log to anyone", async () => {
  await synced(main);
  await main.store.write({ type: "signedOut" });
  const db = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open("formline", 1);
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise<void>((resolve) => {
    const tx = db.transaction("snapshots", "readwrite");
    tx.objectStore("snapshots").put({ version: 1, private: "x" }, "current");
    tx.oncomplete = () => resolve();
  });
  db.close();
  const { storage } = await openWindow();
  expect(await storage.damagedData("current")).toBeNull();
});

/** Writes straight to the store, as damage or another version would. */
async function put(key: string, change: (value: never) => unknown) {
  const db = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open("formline", 1);
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise<void>((resolve) => {
    const tx = db.transaction("snapshots", "readwrite");
    const store = tx.objectStore("snapshots");
    const reading = store.get(key);
    reading.onsuccess = () => store.put(change(reading.result as never), key);
    tx.oncomplete = () => resolve();
  });
  db.close();
}

it("gives a damaged log from before the sign-in to whoever has the device, and no other", async () => {
  await main.storage.saveState(workouts(1));
  const ann = { type: "signedIn", account: person("ann"), now: 1 } as const;
  const out = { type: "signedOut" } as const;
  await main.store.write(ann);
  await main.store.write(out);
  await put("current", (log: object) => ({ ...log, state: "private" }));
  let { storage } = await openWindow();
  expect(await storage.damagedData("current")).toContain("private");

  // Damaged while they are signed in, and then replaced: still nobody's.
  vi.stubGlobal("indexedDB", new IDBFactory());
  main = await openWindow();
  await main.storage.saveState(workouts(1));
  await main.store.write(ann);
  await put("current", (log: object) => ({ ...log, state: "private" }));
  const after = await openWindow();
  await after.storage.loadState().catch(() => {});
  await after.storage.replaceState(NEW_PLAN);
  await after.store.write(out);
  expect(await after.storage.damagedData("previous")).toContain("private");

  // With one save under the account it is that account's.
  vi.stubGlobal("indexedDB", new IDBFactory());
  main = await openWindow();
  await main.storage.saveState(workouts(1));
  await main.store.write(ann);
  await main.storage.saveState(workouts(2));
  await main.store.write(out);
  await put("current", (log: object) => ({ ...log, state: "private" }));
  ({ storage } = await openWindow());
  expect(await storage.damagedData("current")).toBeNull();
});

it("notes which log was here first for a question an older version left open", async () => {
  await main.storage.saveState(workouts(1));
  await main.store.write({
    type: "signedIn",
    account: person("ann"),
    now: 1,
  });
  await put("sync", ({ before: _, ...link }: { before: string }) => link);
  const updated = await openWindow();
  const { log, link } = await updated.store.read();
  expect(link).toMatchObject({ unclaimed: true, before: log!.saveId });
  // It is stored, so a later save does not count as the first.
  await updated.storage.loadState();
  await updated.storage.saveState(workouts(2));
  const later = await (await openWindow()).store.read();
  expect(later.link.before).toBe(log!.saveId);
  expect(later.log!.saveId).not.toBe(log!.saveId);
  await updated.store.write({ type: "signedOut" });
  expect((await updated.store.read()).link.accountId).toBe("ann");
});
