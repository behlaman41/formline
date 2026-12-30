import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { Config } from "./config.ts";
import { type Db, transaction } from "./db.ts";
import { ApiError } from "./http.ts";
import { Vapid, validKeys } from "./push-crypto.ts";
import { allowedEndpoint, type Send, sender } from "./push-send.ts";
import type { Context, Reply, SignedInContext } from "./router.ts";
import { randomToken, sameSecret } from "./secrets.ts";

/*
 * Notifications. The app works out what to say and when, and leaves a short
 * list here. This only delivers it on time. docs/NOTIFICATIONS.md describes
 * the whole of it, with how the machine wakes up and stays awake.
 */

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const KINDS = {
  /**
   * For the phone that the workout is on, on the second. The machine stays up
   * for it, so `ahead` also limits what one can cost.
   */
  rest: { max: 1, ahead: 15 * MINUTE, early: 0, lasts: MINUTE },
  /**
   * For every device of the account that wants them. Only a tick sends these,
   * and nothing stays up for them.
   */
  reminder: {
    max: 10,
    ahead: 60 * DAY,
    early: 10 * MINUTE,
    // Two ticks fall into this wherever clocks are, so one can be left out.
    lasts: 90 * MINUTE,
  },
} as const satisfies Record<
  string,
  {
    /** How many can wait at once. */
    max: number;
    /** How far ahead they may be. */
    ahead: number;
    /** How long before its time one may be sent. */
    early: number;
    /** Any later than this they are dropped, here and by the push service. */
    lasts: number;
  }
>;
type Kind = keyof typeof KINDS;

/** Per account. The one that was opened longest ago makes room. */
export const MAX_DEVICES = 10;
const MAX_TITLE = 80;
const MAX_BODY = 160;
/** Clocks that differ by less are taken to agree. */
const MAX_SKEW = 30 * SECOND;

/** Another process can change the database, as a restore does. */
const LOOK_AGAIN = 5 * MINUTE;
/** How old the sign of life of a device can be. See `touch`. */
const TOUCH = HOUR;
/** Push requests under way at once, for everyone together. */
const MAX_SENDING = 8;
const RETRY = [5 * SECOND, 15 * SECOND, MINUTE, 5 * MINUTE, 15 * MINUTE];

/** Each request that keeps the machine up lasts longer than the wait for the next. */
const HOLD_EVERY = 20 * SECOND;
const HOLD_FOR = 25 * SECOND;
const HOLD_PATH = "/api/push/awake";
const HOLD_HEADER = "Formline-Awake";
/**
 * For how long the rests of one account keep the machine up in any one day.
 * Only the time that one is running counts. The longest workouts take two
 * hours, of which most is rest, so this is more than two of them. Past it a
 * rest is still taken, and still sent if the machine is up.
 */
export const HOLD_A_DAY = 4 * HOUR;

interface Item {
  id: string;
  account_id: string;
  session_id: string | null;
  kind: Kind;
  due_at: number;
  title: string;
  body: string;
  open: string;
}

type Pending = Pick<
  Item,
  "id" | "account_id" | "kind" | "due_at" | "session_id"
>;

/** Devices that an item goes to. */
const TARGETS = `d.account_id = i.account_id AND CASE i.kind
  WHEN 'rest' THEN d.rest = 1 AND d.session_id = i.session_id
  ELSE d.reminder = 1 END`;

export interface PushOptions {
  now?: () => number;
  /** Tests watch what would be sent. */
  send?: Send;
  /** Tests run what is due themselves. */
  timers?: boolean;
}

export class Push {
  readonly publicKey: string;
  #config: Config;
  #db: Db;
  #log: (line: string) => void;
  #now: () => number;
  #send: Send;
  #timers: boolean;
  #timer: NodeJS.Timeout | undefined;
  #stopping = new AbortController();
  /** Items being sent, or waiting for another try. */
  #tried = new Map<
    string,
    {
      tries: number;
      /** When it is tried again. Infinity once there is nothing left to do. */
      at: number;
      done: Set<string>;
      busy: boolean;
      /** The phone that a rest is for. */
      session: string | null;
    }
  >();
  /** Accounts that had a rest running at the last look, and when that was. */
  #restingFor = new Set<string>();
  #countedAt = 0;
  /** How long each account's rests ran, in the day that began at `since`. */
  #rested = new Map<string, { since: number; ms: number }>();
  /** Requests under way, and with those that wait for room. */
  #running = 0;
  #claimed = 0;
  #waitingForRoom: (() => void)[] = [];

  /** Throws if the key is no key. */
  constructor(
    config: Config,
    db: Db,
    log: (line: string) => void,
    { now = Date.now, send, timers = true }: PushOptions = {},
  ) {
    // The subject says whom a push service can complain to: this site.
    const vapid = new Vapid(
      config.vapidPrivateKey!,
      config.appOrigin.replace(/^http:/, "https:"),
    );
    this.publicKey = vapid.publicKey;
    this.#config = config;
    this.#db = db;
    this.#log = log;
    this.#now = now;
    this.#send = send ?? sender(vapid, now);
    this.#timers = timers;
  }

  get #stopped() {
    return this.#stopping.signal.aborted;
  }

  /** What still has someone to go to. Rests first: they are over in a minute. */
  #waiting(): Pending[] {
    return this.#db
      .prepare(
        `SELECT i.id, i.account_id, i.kind, i.due_at, i.session_id
         FROM push_items i
         WHERE EXISTS (SELECT 1 FROM push_devices d WHERE ${TARGETS})
         ORDER BY i.kind <> 'rest', i.due_at`,
      )
      .all() as unknown as Pending[];
  }

  /**
   * What can be sent, and from when. Not what is under way, or a rest for a
   * phone that is still being sent the one before: someone who keeps replacing
   * a rest would otherwise start any number at once.
   */
  #sendable(now: number, tick: boolean): { id: string; at: number }[] {
    const sending = new Set<string | null>();
    for (const { busy, session } of this.#tried.values())
      if (busy && session) sending.add(session);
    return this.#waiting().flatMap(({ id, kind, due_at, session_id }) => {
      const tried = this.#tried.get(id);
      if (tried?.busy || sending.has(session_id)) return [];
      // Also when the database would not let it be deleted.
      if (due_at < now - KINDS[kind].lasts) return [];
      if (tried) return [{ id, at: tried.at }];
      if (kind !== "rest" && !tick) return [];
      return [{ id, at: due_at - KINDS[kind].early }];
    });
  }

  get #full() {
    return this.#claimed >= MAX_SENDING;
  }

  /** Until a request is over. */
  #room(): Promise<void> {
    return new Promise((resolve) => this.#waitingForRoom.push(resolve));
  }

  /** Whether the machine has to stay for a rest, or for something being sent. */
  get busy(): boolean {
    const now = this.#now();
    return (
      this.#claimed > 0 ||
      [...this.#tried.values()].some(({ at }) => at !== Infinity) ||
      this.#resting(now)
    );
  }

  /** Whether a rest runs that the machine has to stay up for. */
  #resting(now: number): boolean {
    this.#countRests(now);
    this.#restingFor = new Set(
      this.#waiting()
        .filter(
          ({ id, kind, due_at }) =>
            kind === "rest" &&
            due_at >= now - KINDS.rest.lasts &&
            this.#tried.get(id)?.at !== Infinity,
        )
        .map(({ account_id }) => account_id),
    );
    return [...this.#restingFor].some(
      (account) => (this.#rested.get(account)?.ms ?? 0) < HOLD_A_DAY,
    );
  }

  /**
   * Adds the time since the last look to the accounts that had a rest running
   * then. In memory, as a machine that stops has done what this is for.
   */
  #countRests(now: number): void {
    for (const [account, { since }] of this.#rested)
      if (now - since >= DAY) this.#rested.delete(account);
    for (const account of this.#restingFor) {
      const rested = this.#rested.get(account) ?? { since: now, ms: 0 };
      rested.ms += Math.max(0, now - this.#countedAt);
      this.#rested.set(account, rested);
    }
    this.#countedAt = now;
  }

  /**
   * Sets the timer for the next rest, or the next attempt at anything. Call it
   * at the start and after every change.
   */
  arm(): void {
    clearTimeout(this.#timer);
    if (this.#stopped || !this.#timers) return;
    const now = this.#now();
    this.#stayAwake(this.#resting(now));
    // When there is no room, the end of a request calls this again.
    const times = this.#full
      ? []
      : this.#sendable(now, false).map(({ at }) => at);
    this.#timer = setTimeout(
      () => void this.deliver(),
      Math.max(0, Math.min(now + LOOK_AGAIN, ...times) - now),
    );
  }

  /** Sends every reminder whose time has come. Returns how many there were. */
  async tick(): Promise<number> {
    let all = 0;
    while (!this.#stopped) {
      const some = await this.deliver(true);
      all += some;
      if (some) continue;
      if (!this.#full) break;
      await this.#room();
    }
    return all;
  }

  /**
   * Sends what is due, some at a time, and sets the timer for the rest.
   * Reminders only start with a tick. Returns how many it dealt with.
   */
  async deliver(tick = false): Promise<number> {
    if (this.#stopped) return 0;
    try {
      const now = this.#now();
      this.#forget(now);
      const all: Promise<void>[] = [];
      for (const { id, at } of this.#sendable(now, tick)) {
        if (this.#full) break;
        if (at <= now) all.push(this.#deliverOne(id).then(() => this.arm()));
      }
      this.arm();
      await Promise.all(all);
      return all.length;
    } catch (error) {
      // A lock or a full disk. The timer comes back to it.
      this.#log(`Notifications failed: ${(error as Error).message}`);
      if (this.#timers && !this.#stopped) {
        try {
          // Lets go of the machine if the rest it stayed for is over.
          this.arm();
        } catch {
          this.#stayAwake(false);
        }
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => void this.deliver(), 10 * SECOND);
      }
      return 0;
    }
  }

  /** A notification about something that is over helps nobody. */
  #forget(now: number): void {
    for (const [id, { at }] of this.#tried)
      // It was sent, but the database would not let go of it.
      if (at === Infinity && this.#delete("push_items WHERE id = ?", id))
        this.#tried.delete(id);
    for (const [kind, { lasts }] of Object.entries(KINDS))
      this.#delete(
        "push_items WHERE kind = ? AND due_at < ?",
        kind,
        now - lasts,
      );
    const left = new Set(this.#waiting().map(({ id }) => id));
    for (const [id, { busy }] of this.#tried)
      if (!busy && !left.has(id)) this.#tried.delete(id);
  }

  async #deliverOne(id: string): Promise<void> {
    const item = this.#db
      .prepare("SELECT * FROM push_items WHERE id = ?")
      .get(id) as unknown as Item | undefined;
    if (!item) return;
    const devices = this.#db
      .prepare(
        `SELECT d.session_id, d.endpoint, d.p256dh, d.auth
         FROM push_devices d JOIN push_items i ON ${TARGETS} WHERE i.id = ?`,
      )
      .all(id) as {
      session_id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
    }[];
    const tried = this.#tried.get(id) ?? {
      tries: 0,
      at: 0,
      done: new Set<string>(),
      busy: true,
      session: item.session_id,
    };
    tried.busy = true;
    this.#tried.set(id, tried);
    const { kind, title, body, open } = item;
    const late = this.#now() - item.due_at;
    const when = `${Math.round(Math.abs(late) / 100) / 10}s ${late < 0 ? "before" : "after"} its time`;
    let again = false;
    try {
      await Promise.all(
        devices
          .filter(({ session_id }) => !tried.done.has(session_id))
          .map(async (device) => {
            const { outcome, detail } = await this.#inTurn(() =>
              this.#send(
                device,
                {
                  topic: kind,
                  text: JSON.stringify({ kind, title, body, open }),
                  ttlSeconds: (KINDS[kind].lasts - late) / SECOND,
                },
                this.#stopping.signal,
              ),
            );
            // Then the database may be closed. The next start sends it again,
            // and the same tag puts it in the place of the first.
            if (this.#stopped) return;
            const { hostname } = new URL(device.endpoint);
            this.#log(
              `Notification (${kind}) to ${hostname}: ${outcome} ${detail}, ${when}`,
            );
            if (outcome === "later") again = true;
            else tried.done.add(device.session_id);
            if (outcome === "gone")
              this.#delete("push_devices WHERE endpoint = ?", device.endpoint);
          }),
      );
    } finally {
      tried.busy = false;
    }
    if (this.#stopped) return;
    const wait = RETRY[tried.tries++];
    const next = this.#now() + (wait ?? Infinity);
    if (again && next <= item.due_at + KINDS[kind].lasts) tried.at = next;
    else {
      // First, or it would be sent again and again if it cannot be deleted.
      tried.at = Infinity;
      if (this.#delete("push_items WHERE id = ?", id)) this.#tried.delete(id);
    }
  }

  /**
   * Whether it worked. It must not throw: what could not be deleted would hold
   * up everything else, or make another device get the same thing twice.
   */
  #delete(what: string, ...values: (string | number)[]): boolean {
    try {
      this.#db.prepare(`DELETE FROM ${what}`).run(...values);
      return true;
    } catch (error) {
      this.#log(`Notifications failed: ${(error as Error).message}`);
      return false;
    }
  }

  /** Counts as claimed at once, and starts when there is room. */
  async #inTurn<T>(work: () => Promise<T>): Promise<T> {
    this.#claimed++;
    try {
      while (this.#running >= MAX_SENDING) await this.#room();
      this.#running++;
      try {
        return await work();
      } finally {
        this.#running--;
      }
    } finally {
      this.#claimed--;
      for (const go of this.#waitingForRoom.splice(0)) go();
    }
  }

  // -------------------------------------------------------------------------
  // Staying awake
  // -------------------------------------------------------------------------

  /*
   * Fly's proxy stops the machine when it sees no traffic, and a timer in here
   * is none. An app cannot tell it "I am busy". A request under way does count,
   * so while a rest is running there always is one: from here, out to the
   * site's own address and back in through the proxy. docs/NOTIFICATIONS.md
   * says what this relies on. That ends a minute after the rest at the latest,
   * a rest is 15 minutes at most, and HOLD_A_DAY limits all of them together.
   */
  #holdToken = randomToken(32);
  #holding: NodeJS.Timeout | undefined;
  #held = new Set<() => void>();
  #holdFailed = false;

  #stayAwake(wanted: boolean): void {
    // Elsewhere nothing stops the machine.
    if (!this.#config.trustFlyProxy) return;
    if (!wanted) {
      clearInterval(this.#holding);
      this.#holding = undefined;
      this.#letGo();
    } else if (!this.#holding) {
      this.#knock();
      this.#holding = setInterval(() => this.#knock(), HOLD_EVERY);
    }
  }

  #letGo(): void {
    for (const leave of [...this.#held]) leave();
  }

  #knock(): void {
    const url = new URL(HOLD_PATH, this.#config.appOrigin);
    const request = url.protocol === "https:" ? httpsRequest : httpRequest;
    const report = (problem: string | null) => {
      if (problem && !this.#holdFailed && !this.#stopped)
        this.#log(
          `*** The machine may stop before a notification is due: ${problem} ***`,
        );
      this.#holdFailed = !!problem;
    };
    request(
      url,
      {
        agent: false,
        headers: { [HOLD_HEADER]: this.#holdToken },
        signal: AbortSignal.any([
          this.#stopping.signal,
          AbortSignal.timeout(HOLD_FOR + 15 * SECOND),
        ]),
      },
      (response) => {
        response.destroy();
        report(
          response.statusCode === 204
            ? null
            : `${HOLD_PATH} answered ${response.statusCode}`,
        );
      },
    )
      .on("error", (error) => report(error.message))
      .end();
  }

  /** Answers our own request, late. Nobody else has the token. */
  async hold(token: unknown): Promise<Reply> {
    if (typeof token !== "string" || !sameSecret(token, this.#holdToken))
      throw new ApiError(404, "not_found");
    if (!this.#stopped)
      await new Promise<void>((resolve) => {
        const leave = () => {
          clearTimeout(timer);
          this.#held.delete(leave);
          resolve();
        };
        const timer = setTimeout(leave, HOLD_FOR);
        this.#held.add(leave);
      });
    return { status: 204 };
  }

  /** Call it before the server closes. What is due stays in the database. */
  stop(): void {
    this.#stopping.abort();
    clearTimeout(this.#timer);
    clearInterval(this.#holding);
    this.#letGo();
    // Where only some of the devices got one, the next start would send it to
    // all of them again.
    try {
      for (const [id, { done }] of this.#tried)
        if (done.size)
          this.#db.prepare("DELETE FROM push_items WHERE id = ?").run(id);
    } catch (error) {
      // Open requests still have to be finished.
      this.#log(`Notifications failed: ${(error as Error).message}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

function pushOf({ push }: Context): Push {
  if (!push) throw new ApiError(404, "not_found");
  return push;
}

/** A whole hour, in minutes after midnight. Ticks are no finer than that. */
const isHour = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value < 1440 && value % 60 === 0;

/** What this device and account have on. `key` is null if the site has none. */
export function getPush(context: SignedInContext): Reply {
  const { db, push, session } = context;
  if (!push) return { status: 200, body: { key: null } };
  const { accountId } = session;
  touch(context);
  const device = db
    .prepare("SELECT rest, reminder FROM push_devices WHERE session_id = ?")
    .get(session.id);
  return {
    status: 200,
    body: {
      key: push.publicKey,
      device: device
        ? { rest: device.rest === 1, reminder: device.reminder === 1 }
        : null,
      // The app only works out reminders if someone gets them.
      reminders: wantsReminders(db, accountId),
      reminderAt:
        db
          .prepare(
            "SELECT reminder_minute FROM push_settings WHERE account_id = ?",
          )
          .get(accountId)?.reminder_minute ?? null,
    },
  };
}

/**
 * The app asks each time it is opened. The device that was opened longest ago
 * makes room when there are too many, and that must not be the daily one.
 */
function touch({ db, now, session }: SignedInContext): void {
  try {
    db.prepare(
      "UPDATE push_devices SET updated_at = ? WHERE session_id = ? AND updated_at < ?",
    ).run(now(), session.id, now() - TOUCH);
  } catch {
    // A full disk. The answer matters more.
  }
}

const wantsReminders = (db: Db, accountId: string) =>
  !!db
    .prepare("SELECT 1 FROM push_devices WHERE account_id = ? AND reminder = 1")
    .get(accountId);

/** Turns notifications for this device on, changes them or renews them. */
export function putDevice(context: SignedInContext): Reply {
  const push = pushOf(context);
  const { db, limits, now, session } = context;
  const { accountId } = session;
  limits.use("push", accountId);
  const { p256dh, auth, rest, reminder, reminderAt, ...body } = context.json();
  if (!allowedEndpoint(body.endpoint))
    throw new ApiError(400, "push_service_unknown");
  // One spelling for each address, or one browser could be several devices.
  const url = new URL(body.endpoint);
  url.hash = "";
  const endpoint = url.href;
  if (
    typeof p256dh !== "string" ||
    typeof auth !== "string" ||
    !validKeys(p256dh, auth) ||
    typeof rest !== "boolean" ||
    typeof reminder !== "boolean" ||
    (!rest && !reminder) ||
    (reminderAt !== undefined && !isHour(reminderAt))
  )
    throw new ApiError(400, "invalid_subscription");
  transaction(db, () => {
    // One browser has one address, whoever was signed in there before.
    db.prepare(
      "DELETE FROM push_devices WHERE endpoint = ? AND session_id <> ?",
    ).run(endpoint, session.id);
    db.prepare(
      `INSERT INTO push_devices (session_id, account_id, endpoint, p256dh, auth,
         rest, reminder, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (session_id) DO UPDATE SET endpoint = excluded.endpoint,
         p256dh = excluded.p256dh, auth = excluded.auth, rest = excluded.rest,
         reminder = excluded.reminder, updated_at = excluded.updated_at`,
    ).run(
      session.id,
      accountId,
      endpoint,
      p256dh,
      auth,
      Number(rest),
      Number(reminder),
      now(),
    );
    db.prepare(
      `DELETE FROM push_devices WHERE account_id = ? AND session_id NOT IN (
         SELECT session_id FROM push_devices WHERE account_id = ?
         ORDER BY session_id = ? DESC, updated_at DESC LIMIT ?)`,
    ).run(accountId, accountId, session.id, MAX_DEVICES);
    if (!rest)
      db.prepare("DELETE FROM push_items WHERE session_id = ?").run(session.id);
    if (reminderAt !== undefined)
      db.prepare(
        `INSERT INTO push_settings (account_id, reminder_minute) VALUES (?, ?)
         ON CONFLICT (account_id)
         DO UPDATE SET reminder_minute = excluded.reminder_minute`,
      ).run(accountId, reminderAt as number);
    dropUnwanted(db, accountId);
  });
  push.arm();
  return getPush(context);
}

/** Without a device that wants them, reminders are not kept. */
function dropUnwanted(db: Db, accountId: string): void {
  if (!wantsReminders(db, accountId))
    db.prepare(
      "DELETE FROM push_items WHERE account_id = ? AND kind = 'reminder'",
    ).run(accountId);
}

export function deleteDevice(context: SignedInContext): Reply {
  const push = pushOf(context);
  const { db, session } = context;
  transaction(db, () => {
    db.prepare("DELETE FROM push_devices WHERE session_id = ?").run(session.id);
    dropUnwanted(db, session.accountId);
  });
  push.arm();
  return getPush(context);
}

/** One line, without anything that could be shown as more than text. */
const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= max &&
  !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);

/** Replaces everything of one kind that is still to come. */
export function putItems(context: SignedInContext): Reply {
  const push = pushOf(context);
  const { db, limits, now, params, session } = context;
  const { accountId } = session;
  limits.use("push", accountId);
  if (!Object.hasOwn(KINDS, params.kind)) throw new ApiError(404, "not_found");
  const kind = params.kind as Kind;
  const { max, ahead, early, lasts } = KINDS[kind];
  const { now: theirs, items } = context.json();
  const clock = typeof theirs === "string" ? Date.parse(theirs) : NaN;
  if (Number.isNaN(clock) || !Array.isArray(items) || items.length > max)
    throw new ApiError(400, "invalid_items");
  const at = now();
  // A phone whose clock is wrong still wants its rest to be two minutes.
  // Smaller differences are mostly the time that the request took, for example
  // because the machine had to start.
  const skew = Math.abs(at - clock) > MAX_SKEW ? at - clock : 0;
  const read = items.map((item: unknown) => {
    const { when, title, body, open } = (item ?? {}) as Record<string, unknown>;
    const due = (typeof when === "string" ? Date.parse(when) : NaN) + skew;
    if (
      !(due <= at + ahead) ||
      !isText(title, MAX_TITLE) ||
      !isText(body, MAX_BODY) ||
      // A screen of the app, and nothing that leads out of it.
      typeof open !== "string" ||
      !/^#\/[a-z]{1,20}$/.test(open)
    )
      throw new ApiError(400, "invalid_items");
    return { due: Math.round(due), title, body, open };
  });
  const own = kind === "rest" ? session.id : null;
  // A reminder this close may have been sent already, and whoever has the app
  // open needs none.
  const from = own ? at - lasts : at + early;
  transaction(db, () => {
    if (own) {
      if (
        !db
          .prepare(
            "SELECT 1 FROM push_devices WHERE session_id = ? AND rest = 1",
          )
          .get(own)
      )
        throw new ApiError(404, "not_subscribed");
      db.prepare(
        "DELETE FROM push_items WHERE session_id = ? AND kind = ?",
      ).run(own, kind);
    } else {
      if (!wantsReminders(db, accountId))
        throw new ApiError(404, "not_subscribed");
      db.prepare(
        "DELETE FROM push_items WHERE account_id = ? AND kind = ?",
      ).run(accountId, kind);
    }
    const add = db.prepare(
      `INSERT INTO push_items (id, account_id, session_id, kind, due_at, title,
         body, open) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const { due, title, body, open } of read)
      if (due > from)
        add.run(randomUUID(), accountId, own, kind, due, title, body, open);
  });
  push.arm();
  return { status: 204 };
}

/**
 * Called by the hourly workflow, from outside. It starts the machine and sends
 * the reminders for this hour before it answers.
 */
export async function tick(context: Context): Promise<Reply> {
  const push = pushOf(context);
  const { config, request } = context;
  const [, token] =
    /^Bearer (.{1,200})$/.exec(request.headers.authorization ?? "") ?? [];
  if (
    !config.pushTickToken ||
    !token ||
    !sameSecret(token, config.pushTickToken)
  )
    throw new ApiError(401, "invalid_token");
  return { status: 200, body: { due: await push.tick() } };
}

export function stayAwake(context: Context): Promise<Reply> {
  return pushOf(context).hold(
    context.request.headers[HOLD_HEADER.toLowerCase()],
  );
}
