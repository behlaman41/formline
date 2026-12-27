import type { State } from "../model";
import type { Answer, SessionInfo } from "../sync/answers";
import { readFetch } from "../sync/answers";
import { readDocument } from "../sync/document";
import { SyncEngine, type SyncHost, type SyncView } from "../sync/engine";
import type { Account, Kept } from "../sync/link";
import { idbStore } from "../sync/store";
import { hasAccounts, send, syncApi } from "./api";
import { AccountError, errorFrom } from "./errors";
import { canUsePasskeys, createPasskey, provePasskey } from "./passkeys";

export interface Passkey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  backedUp: boolean;
}
export interface SignedInDevice {
  id: string;
  deviceLabel: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}
export interface Invite {
  id: string;
  status: "open" | "used" | "expired" | "revoked";
  createdAt: string;
  expiresAt: string;
  usedBy: { id: string; displayName: string } | null;
}
export interface Person {
  id: string;
  displayName: string;
  isAdmin: boolean;
  createdAt: string;
  lastSeenAt: string;
}
export interface Revision {
  revision: string;
  updatedAt: string;
  deviceLabel: string;
  current: boolean;
}
export interface SecretLink {
  link: string;
  expiresAt: string;
}

export interface AccountsView {
  /**
   * Whether this site has accounts. Null until that is known. Everything
   * about accounts stays hidden unless it is true.
   */
  available: boolean | null;
  /** Whether it is known who is signed in on this device. */
  ready: boolean;
  passkeys: boolean;
  sync: SyncView;
  /** From the server in this visit. Null while offline. */
  me: SessionInfo | null;
}

const SEEN = "formline-accounts";
const DAY = 24 * 60 * 60_000;
/** Proving a passkey counts for five minutes. This leaves time to use it. */
const FRESH_MARGIN = 2 * 60_000;

/** What was found out last time, so launching does not have to ask. */
function remembered(): boolean | null {
  try {
    const { found, at } = JSON.parse(localStorage.getItem(SEEN) ?? "{}");
    // A site can get accounts later. It does not lose them.
    if (found === true) return true;
    if (found === false && Math.abs(Date.now() - at) < DAY) return false;
  } catch {
    // Storage can be turned off or hold something else.
  }
  return null;
}

function remember(found: boolean) {
  try {
    localStorage.setItem(SEEN, JSON.stringify({ found, at: Date.now() }));
  } catch {
    // It is only found out again next time.
  }
}

/**
 * Everything the screens can do about accounts. Methods reject with an
 * AccountError whose message can be shown as it is.
 */
export class Accounts {
  readonly engine: SyncEngine;
  view: AccountsView;
  #listeners = new Set<() => void>();
  #started = false;

  constructor(host: SyncHost, build: string) {
    this.engine = new SyncEngine({
      store: idbStore,
      api: syncApi,
      host,
      build,
      changed: () => this.#set({ sync: this.engine.view }),
    });
    this.view = {
      available: null,
      ready: false,
      passkeys: canUsePasskeys(),
      sync: this.engine.view,
      me: null,
    };
    this.engine.onSession = (info) => this.#welcome(info);
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  getView = () => this.view;

  #set(change: Partial<AccountsView>) {
    this.view = { ...this.view, ...change };
    const { signedIn } = this.view.sync.link;
    if (this.view.me && this.view.me.account.id !== signedIn?.id)
      this.view.me = null;
    // The feature hides itself if a server that had accounts has none now.
    if (change.sync?.outcome?.kind === "absent" && !change.sync.running)
      this.view.available = false;
    for (const listener of this.#listeners) listener();
  }

  /** Call it once the log is open, so nothing here can delay that. */
  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    addEventListener("online", this.#online);
    document.addEventListener("visibilitychange", this.#visible);
    try {
      await this.engine.start();
    } catch {
      // Without its record there is no sync, and the app goes on without.
      return;
    } finally {
      this.#set({ ready: true });
    }
    if (this.engine.active) this.#set({ available: true });
    else await this.find();
  }

  stop(): void {
    this.#started = false;
    removeEventListener("online", this.#online);
    document.removeEventListener("visibilitychange", this.#visible);
    this.engine.stop();
  }

  #online = () => {
    if (this.view.available === null) void this.find();
    this.engine.ask("now");
  };
  #visible = () => {
    if (document.visibilityState === "visible") this.engine.ask("visible");
  };

  /** Finds out whether this site has accounts. `again` asks in any case. */
  async find(again = false): Promise<boolean | null> {
    const known = again ? null : remembered();
    if (known !== null) {
      this.#set({ available: known });
      return known;
    }
    if (!navigator.onLine) return null;
    const found = await hasAccounts();
    if (found !== null) {
      remember(found);
      this.#set({ available: found });
    }
    return found;
  }

  // -------------------------------------------------------------------------
  // Requests
  // -------------------------------------------------------------------------

  get #me(): string | undefined {
    return this.view.sync.link.signedIn?.id;
  }

  /** Signed-in requests say whose they are, so an old window cannot err. */
  async #send(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
    signedIn = true,
  ): Promise<Answer> {
    // Training data belongs to the account this device is linked to, which is
    // not always the one that is signed in.
    const { accountId } = this.view.sync.link;
    const account = path.startsWith("/api/sync") ? accountId : this.#me;
    const answer = await send(method, path, {
      account: signedIn ? (account ?? undefined) : undefined,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!signedIn) return answer;
    if (answer.status === 401 && answer.body?.error === "signed_out")
      await this.engine.signedOut(true);
    // Whoever it is now, the next run finds out and asks.
    if (answer.status === 409 && answer.body?.error === "account_mismatch")
      this.engine.ask("now");
    return answer;
  }

  /** The body of a good answer. Anything else is an AccountError. */
  async #get<T>(path: string): Promise<T> {
    return accept(await this.#send("GET", path)) as T;
  }

  /** Both halves of a passkey ceremony. */
  async #ceremony(
    path: string,
    start: object,
    passkey: (options: unknown) => Promise<unknown>,
    { extra = {}, signedIn = false } = {},
  ): Promise<Record<string, unknown>> {
    const { options } = accept(
      await this.#send("POST", `${path}/options`, start, signedIn),
    );
    const response = await passkey(options);
    const finish = () =>
      this.#send("POST", path, { response, ...extra }, signedIn);
    let answer = await finish();
    // This refusal does not use the response up.
    if (needsPasskey(answer)) {
      await this.#verify();
      answer = await finish();
    }
    return accept(answer);
  }

  async #verify(): Promise<void> {
    const { verifiedUntil } = await this.#ceremony(
      "/api/session/verify",
      {},
      provePasskey,
      { signedIn: true },
    );
    const { me } = this.view;
    if (me)
      this.#set({
        me: {
          ...me,
          session: { ...me.session, verifiedUntil: String(verifiedUntil) },
        },
      });
  }

  /** For what a stolen session must not be enough for. */
  async #proven<T>(work: () => Promise<T>): Promise<T> {
    const until = this.view.me?.session.verifiedUntil;
    if (this.view.me && !(Date.parse(until ?? "") > Date.now() + FRESH_MARGIN))
      await this.#verify();
    return work();
  }

  async #change(
    method: "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<Record<string, unknown>> {
    let answer = await this.#send(method, path, body);
    if (needsPasskey(answer)) {
      await this.#verify();
      answer = await this.#send(method, path, body);
    }
    return accept(answer);
  }

  // -------------------------------------------------------------------------
  // Joining, signing in and out
  // -------------------------------------------------------------------------

  async join(code: string, displayName: string): Promise<void> {
    await this.#enter("/api/join", { code, displayName }, createPasskey);
  }
  async signIn(): Promise<void> {
    await this.#enter("/api/sign-in", {}, provePasskey);
  }
  async recover(code: string): Promise<void> {
    await this.#enter("/api/recover", { code }, createPasskey);
  }

  async #enter(
    path: string,
    start: object,
    passkey: (options: unknown) => Promise<unknown>,
  ): Promise<void> {
    const { account } = await this.#ceremony(path, start, passkey);
    remember(true);
    this.#set({ available: true, me: null });
    await this.engine.signedIn(account as Account);
    await this.refresh().catch(() => {});
  }

  /** Waits for the first run after signing in, but not for ever. */
  async settled(timeout = 15_000): Promise<void> {
    const done = () => {
      const { running, outcome } = this.view.sync;
      return !running && outcome !== null;
    };
    if (done()) return;
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        unsubscribe();
        resolve();
      };
      const timer = setTimeout(finish, timeout);
      const unsubscribe = this.subscribe(() => done() && finish());
    });
  }

  /** Needs the server, because only it can end the session. */
  async signOut(): Promise<void> {
    accept(await this.#send("DELETE", "/api/session", undefined, false));
    await this.engine.signedOut();
  }
  async signOutEverywhere(): Promise<void> {
    await this.#change("DELETE", "/api/sessions");
    await this.engine.signedOut();
  }

  /** Who is signed in, with everything that is only known to the server. */
  async refresh(): Promise<void> {
    if (!this.#me) return;
    this.#welcome((await this.#get("/api/session")) as SessionInfo);
  }

  #welcome(me: SessionInfo) {
    const { signedIn, accountId, seenSecurityAt } = this.view.sync.link;
    if (me.account.id !== signedIn?.id) return;
    this.#set({ me });
    // What happened before the first sign-in here is no news on this device.
    if (seenSecurityAt === null && accountId === signedIn.id)
      void this.engine
        .sawSecurity(accountId, me.session.createdAt)
        .catch(() => {});
    if (JSON.stringify(me.account) !== JSON.stringify(signedIn))
      void this.engine.renamed(me.account).catch(() => {});
  }

  // -------------------------------------------------------------------------
  // The account
  // -------------------------------------------------------------------------

  async rename(displayName: string): Promise<void> {
    await this.#change("PATCH", "/api/account", { displayName });
    await this.refresh();
  }

  /** Local data stays, here and on every other device. */
  async deleteAccount(): Promise<void> {
    await this.#proven(() => this.#change("DELETE", "/api/account"));
    await this.engine.signedOut();
  }

  async passkeys(): Promise<Passkey[]> {
    return (await this.#get<{ passkeys: Passkey[] }>("/api/passkeys")).passkeys;
  }
  async addPasskey(): Promise<void> {
    await this.#proven(() =>
      this.#ceremony("/api/passkeys", {}, createPasskey, { signedIn: true }),
    );
    await this.#ownEvent("passkey_added");
  }
  async renamePasskey(id: string, name: string): Promise<void> {
    await this.#change("PATCH", `/api/passkeys/${encodeURIComponent(id)}`, {
      name,
    });
  }
  async removePasskey(id: string): Promise<void> {
    await this.#proven(() =>
      this.#change("DELETE", `/api/passkeys/${encodeURIComponent(id)}`),
    );
    await this.#ownEvent("passkey_removed");
  }

  async devices(): Promise<SignedInDevice[]> {
    return (await this.#get<{ sessions: SignedInDevice[] }>("/api/sessions"))
      .sessions;
  }
  async signOutDevice(id: string): Promise<void> {
    await this.#change("DELETE", `/api/sessions/${encodeURIComponent(id)}`);
  }

  /** Events this device has not shown yet, newest first. */
  unseenEvents() {
    const { me } = this.view;
    if (!me) return [];
    // Both are the server's time, whatever this device's clock says.
    const seen = this.view.sync.link.seenSecurityAt ?? me.session.createdAt;
    return me.security.filter(({ at }) => at > seen);
  }
  async sawEvents(): Promise<void> {
    const { me } = this.view;
    const latest = me?.security[0];
    if (me && latest) await this.engine.sawSecurity(me.account.id, latest.at);
  }
  /** Nobody needs a warning about what they just did, unless there is more. */
  async #ownEvent(type: string): Promise<void> {
    await this.refresh().catch(() => {});
    const unseen = this.unseenEvents();
    if (unseen.length === 1 && unseen[0].type === type) await this.sawEvents();
  }

  // -------------------------------------------------------------------------
  // Earlier copies
  // -------------------------------------------------------------------------

  async revisions(): Promise<Revision[]> {
    return (await this.#get<{ revisions: Revision[] }>("/api/sync/revisions"))
      .revisions;
  }
  async revision(name: string): Promise<State> {
    const answer = readFetch(
      await this.#send(
        "GET",
        `/api/sync/revisions/${encodeURIComponent(name)}`,
      ),
    );
    if (answer.kind !== "document")
      throw new AccountError(
        "not_found",
        "This copy couldn’t be fetched. It may have been cleared to save space.",
      );
    const state = readDocument(answer.remote.data);
    if (!state)
      throw new AccountError(
        "unreadable",
        "This copy was made by a different version of Formline and can’t be opened.",
      );
    return state;
  }
  kept(): Promise<Kept[]> {
    return this.engine.kept();
  }

  // -------------------------------------------------------------------------
  // For admins
  // -------------------------------------------------------------------------

  async invites(): Promise<Invite[]> {
    return (await this.#get<{ invites: Invite[] }>("/api/invites")).invites;
  }
  async invite(): Promise<SecretLink> {
    return (await this.#proven(() =>
      this.#change("POST", "/api/invites", {}),
    )) as unknown as SecretLink;
  }
  async revokeInvite(id: string): Promise<void> {
    await this.#change("DELETE", `/api/invites/${encodeURIComponent(id)}`);
  }
  async people(): Promise<Person[]> {
    return (await this.#get<{ accounts: Person[] }>("/api/accounts")).accounts;
  }
  async recoveryLink(id: string): Promise<SecretLink> {
    return (await this.#proven(() =>
      this.#change(
        "POST",
        `/api/accounts/${encodeURIComponent(id)}/recovery`,
        {},
      ),
    )) as unknown as SecretLink;
  }
}

const needsPasskey = ({ status, body }: Answer) =>
  status === 403 && body?.error === "verification_required";

function accept(answer: Answer): Record<string, unknown> {
  if (answer.status < 200 || answer.status >= 300) throw errorFrom(answer);
  if (answer.status !== 204 && !answer.body)
    throw errorFrom({ ...answer, status: 0 });
  return answer.body ?? {};
}
