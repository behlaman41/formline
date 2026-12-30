import type { State } from "../model";
import type { Answer, SessionInfo } from "../sync/answers";
import { readFetch } from "../sync/answers";
import { readDocument } from "../sync/document";
import { SyncEngine, type SyncHost, type SyncView } from "../sync/engine";
import type { Account, Kept } from "../sync/link";
import { idbStore } from "../sync/store";
import { askSite, send, type SignUps, syncApi } from "./api";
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
  /** Null if the server cannot tell, as for the first account. */
  joinedBy: "sign_up" | "invite" | null;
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

/** `id` finds it in the list of invites. The link is only known now. */
export interface NewInvite extends SecretLink {
  id: string;
}

export interface SignUpSettings {
  enabled: boolean;
  accounts: number;
  maxAccounts: number;
}

/**
 * Whether the app may be shown to whoever holds this device.
 * - `open`: someone is signed in, the server ended their session, or this site
 *   has no accounts.
 * - `locked`: nobody is, and what is here belongs to an account, or someone just
 *   signed out. Only signing in opens it, also without a connection and in the
 *   middle of a workout.
 * - `shut`: nobody is, what is here was never in an account, and the server is there to change that.
 * - `barred`: nobody is, and this browser cannot make an account here, because
 *   sign-ups are closed or full, or it has no passkeys. Whoever has a log here
 *   keeps it open, and is told why it is not backed up.
 * - `unreached`: nobody is, but the server does not answer. Whoever has a log
 *   here must be able to train.
 * - `unknown`: whether this site has accounts could not be found out in time.
 *   Whoever has a log here has it open. A new device hears that nobody answered.
 * - `wait`: not known yet. It never lasts longer than PATIENCE.
 */
export type Gate =
  "open" | "locked" | "shut" | "barred" | "unreached" | "unknown" | "wait";

export interface AccountsView {
  /**
   * Whether this site has accounts. Null until that is known. Everything
   * about accounts stays hidden unless it is true.
   */
  available: boolean | null;
  /** Whether it is known who is signed in on this device. */
  ready: boolean;
  passkeys: boolean;
  /** Whether that was looked into, as far as anyone waits for it. */
  asked: boolean;
  /** Whether the server could sign someone in when it was last asked. */
  answered: boolean;
  /** What it said about new accounts then. */
  signUp: SignUps | null;
  /** An account is being made. Its screen stays until that is over. */
  entering: boolean;
  /** Someone signed out here in this visit, or deleted their account. */
  left: false | "out" | "deleted";
  sync: SyncView;
  /** From the server in this visit. Null while offline. */
  me: SessionInfo | null;
}

const SEEN = "formline-accounts";
const DAY = 24 * 60 * 60_000;
/** Proving a passkey counts for five minutes. This leaves time to use it. */
const FRESH_MARGIN = 2 * 60_000;
/** How long a launch waits to find out whether to ask for an account. */
const PATIENCE = 3_000;
/** Phones say they are offline for a moment while they change networks. */
const OFFLINE_FOR = 3_000;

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
  /** This device's sync record did not open, so nobody knows who is here. */
  #unreadable = false;

  /** The app is reading the log that sync stored last. */
  #showing: void | Promise<void> = undefined;

  constructor(host: SyncHost, build: string) {
    this.engine = new SyncEngine({
      store: idbStore,
      api: syncApi,
      host: {
        busy: () => host.busy(),
        refresh: () => {
          this.#showing = host.refresh();
        },
      },
      build,
      changed: () => this.#set({ sync: this.engine.view }),
    });
    this.view = {
      available: remembered(),
      ready: false,
      passkeys: canUsePasskeys(),
      asked: false,
      answered: false,
      signUp: null,
      entering: false,
      left: false,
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
  getGate = (): Gate => {
    const { available, ready, asked, answered, entering, sync } = this.view;
    const { passkeys, signUp, left } = this.view;
    const linked = !!left || sync.link.accountId !== null;
    if (entering) return linked ? "locked" : "shut";
    // Asking someone who may be signed in to make an account would be wrong.
    if (available === false || this.#unreadable) return "open";
    if (sync.link.signedIn || sync.link.endedByServer) return "open";
    if (linked) return "locked";
    if (!ready || available === null) return asked ? "unknown" : "wait";
    if (answered)
      return passkeys && signUp !== "closed" && signUp !== "full"
        ? "shut"
        : "barred";
    return asked ? "unreached" : "wait";
  };

  #set(change: Partial<AccountsView>) {
    const before = this.view.sync.link.signedIn;
    this.view = { ...this.view, ...change };
    const { signedIn, endedByServer } = this.view.sync.link;
    // Someone signed out here or in another window, which takes the server.
    if (before && !signedIn && !endedByServer) {
      this.view.answered = true;
      this.view.signUp = null;
      this.view.left = this.#deleting ? "deleted" : "out";
      void this.find();
    }
    if (signedIn) this.view.left = false;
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
    addEventListener("offline", this.#offline);
    document.addEventListener("visibilitychange", this.#visible);
    const timer = setTimeout(() => this.#set({ asked: true }), PATIENCE);
    try {
      await this.engine.start();
    } catch {
      // Without its record there is no sync, and the app goes on without.
      clearTimeout(timer);
      this.#unreadable = true;
      this.#set({ ready: true, asked: true, available: null });
      return;
    }
    if (this.engine.active) this.#set({ ready: true, available: true });
    else {
      // Whoever has an account here has it on a site with accounts.
      const linked = this.view.sync.link.accountId !== null;
      this.#set({ ready: true, ...(linked && { available: true }) });
      await this.find();
    }
    clearTimeout(timer);
    this.#set({ asked: true });
  }

  stop(): void {
    this.#started = false;
    removeEventListener("online", this.#online);
    removeEventListener("offline", this.#offline);
    clearTimeout(this.#offlineTimer);
    document.removeEventListener("visibilitychange", this.#visible);
    this.engine.stop();
  }

  #deleting = false;
  #asking = 0;
  #offlineTimer: ReturnType<typeof setTimeout> | undefined;
  #online = () => {
    clearTimeout(this.#offlineTimer);
    this.#findAgain();
    this.engine.ask("now");
  };
  /** Nobody can sign in without a connection, so a log here opens again. */
  #offline = () => {
    clearTimeout(this.#offlineTimer);
    this.#offlineTimer = setTimeout(() => {
      if (!navigator.onLine) this.#set({ answered: false });
    }, OFFLINE_FOR);
  };
  #visible = () => {
    if (document.visibilityState !== "visible") return;
    this.#findAgain();
    this.engine.ask("visible");
  };
  /**
   * Whenever nobody is signed in, because what this found out last does not
   * last: the server goes away or comes back, or an admin closes sign-ups.
   */
  #findAgain() {
    const { sync, entering, available } = this.view;
    if (sync.link.signedIn || entering || this.#unreadable) return;
    if (available !== false) void this.find();
  }

  /**
   * Finds out whether this site has accounts and takes new ones. A remembered
   * no is not asked about again, unless `again` is set.
   */
  find(again = false): Promise<void> {
    return (this.finding = this.#find(again));
  }
  /** Over once the latest question is, for whoever only waits for it. */
  finding: Promise<void> = Promise.resolve();
  async #find(again: boolean): Promise<void> {
    // Only the latest question may answer. An earlier one that fails late,
    // such as a request that hung, would otherwise undo what is known since.
    const mine = ++this.#asking;
    const known = this.view.sync.link.accountId !== null || remembered();
    if (known === false && !again) {
      this.#set({ available: false });
      return;
    }
    if (known) this.#set({ available: true });
    const site = navigator.onLine ? await askSite() : null;
    if (mine !== this.#asking) return;
    // A site does not lose its accounts. Something else has answered, such as
    // the login page of a hotel.
    if (!site || (known && !site.accounts)) {
      this.#set({ answered: false });
      return;
    }
    remember(site.accounts);
    this.#set({
      available: site.accounts,
      signUp: site.signUp,
      answered: site.signUp !== null,
    });
  }

  // -------------------------------------------------------------------------
  // Requests
  // -------------------------------------------------------------------------

  get #me(): string | undefined {
    return this.view.sync.link.signedIn?.id;
  }

  /** Signed-in requests say whose they are, so an old window cannot err. */
  async #send(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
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
    const begun = await this.#send("POST", `${path}/options`, start, signedIn);
    const refusal = begun.status === 200 ? null : errorFrom(begun);
    // Nobody can have an account or a passkey from a step that never began.
    if (refusal?.code === "unreachable")
      throw new AccountError("not_begun", refusal.message);
    const { options } = accept(begun);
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
    method: "POST" | "PUT" | "PATCH" | "DELETE",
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

  /** Keeps the screen that asks for an account until `work` is done. */
  async hold(work: () => Promise<void>): Promise<void> {
    this.#set({ entering: true });
    try {
      await work();
    } finally {
      this.#set({ entering: false });
    }
  }

  async signUp(displayName: string): Promise<void> {
    try {
      await this.#enter("/api/sign-up", { displayName }, createPasskey);
    } catch (error) {
      // Closed since the device asked. The screen then says so.
      const code = error instanceof AccountError ? error.code : "";
      if (code === "sign_up_full") this.#set({ signUp: "full" });
      if (code === "sign_up_closed" || code === "no_admin_yet")
        this.#set({ signUp: "closed" });
      throw error;
    }
  }
  /** Who sent this invite. Null for the link that makes the first account. */
  async invitedBy(code: string): Promise<string | null> {
    const { invitedBy } = accept(
      await this.#send("POST", "/api/join/invite", { code }, false),
    );
    return typeof invitedBy === "string" ? invitedBy : null;
  }
  async join(code: string, displayName: string): Promise<void> {
    await this.#enter("/api/join", { code, displayName }, createPasskey);
  }
  async signIn(): Promise<void> {
    await this.#enter("/api/sign-in", {}, provePasskey);
  }
  /** Whose account a recovery link opens. It uses nothing up. */
  async recovers(code: string): Promise<string | null> {
    const { options } = accept(
      await this.#send("POST", "/api/recover/options", { code }, false),
    );
    const { user } = options as { user?: { displayName?: unknown } };
    return typeof user?.displayName === "string" ? user.displayName : null;
  }
  async recover(code: string): Promise<void> {
    await this.#enter("/api/recover", { code }, createPasskey);
  }

  async #enter(
    path: string,
    start: object,
    passkey: (options: unknown) => Promise<unknown>,
  ): Promise<void> {
    const { account } = await this.#ceremony(path, start, passkey).catch(
      (error: unknown) => {
        // Then a log that is on this device opens, as at a launch without it.
        if (
          error instanceof AccountError &&
          ["unreachable", "not_begun"].includes(error.code)
        )
          this.#set({ answered: false });
        throw error;
      },
    );
    remember(true);
    this.#set({ available: true, me: null });
    await this.engine.signedIn(account as Account);
    await this.refresh().catch(() => {});
  }

  /**
   * Waits for the first run after signing in, but not for ever, and then until
   * its log is on screen. Without that, someone who has a plan would see Setup
   * for a moment on the way to it.
   */
  async settled(timeout = 15_000): Promise<void> {
    await this.#ran(timeout);
    // Reading the log back must not keep anyone on the entry screen either.
    await Promise.race([
      Promise.resolve(this.#showing).catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 3_000)),
    ]);
  }
  async #ran(timeout: number): Promise<void> {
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
    this.#deleting = true;
    try {
      await this.engine.signedOut();
    } finally {
      this.#deleting = false;
    }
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
  async invite(): Promise<NewInvite> {
    return (await this.#proven(() =>
      this.#change("POST", "/api/invites", {}),
    )) as unknown as NewInvite;
  }
  async revokeInvite(id: string): Promise<void> {
    await this.#change("DELETE", `/api/invites/${encodeURIComponent(id)}`);
  }
  signUpSettings(): Promise<SignUpSettings> {
    return this.#get("/api/sign-up/settings");
  }
  async allowSignUps(enabled: boolean): Promise<SignUpSettings> {
    return (await this.#proven(() =>
      this.#change("PUT", "/api/sign-up/settings", { enabled }),
    )) as unknown as SignUpSettings;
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
