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
  /** For the phone that the workout is on. */
  rest: { max: 1, ahead: HOUR, lasts: MINUTE },
  /** For every device of the account that wants them. */
  reminder: { max: 10, ahead: 60 * DAY, lasts: HOUR },
} as const satisfies Record<
  string,
  {
    /** How many can wait at once. */
    max: number;
    /** How far ahead they may be. */
    ahead: number;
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

/**
 * The machine stays up for what is due this soon. It has to be longer than the
 * hour between two ticks, plus one that GitHub drops, plus some delay.
 */
export const LOOK_AHEAD = 150 * MINUTE;
/** Another process can change the database, as a restore does. */
const LOOK_AGAIN = 5 * MINUTE;
/** Push requests under way at once. */
const MAX_SENDING = 8;
const RETRY = [5 * SECOND, 15 * SECOND, MINUTE, 5 * MINUTE, 15 * MINUTE];

/** Each request that keeps the machine up lasts longer than the wait for the next. */
const HOLD_EVERY = 20 * SECOND;
const HOLD_FOR = 25 * SECOND;
const HOLD_PATH = "/api/push/awake";
const HOLD_HEADER = "Formline-Awake";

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
    { tries: number; at: number; done: Set<string>; busy: boolean }
  >();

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

  /** What still has someone to go to, soonest first. */
  #waiting(): { id: string; due_at: number }[] {
    return this.#db
      .prepare(
        `SELECT i.id, i.due_at FROM push_items i
         WHERE EXISTS (SELECT 1 FROM push_devices d WHERE ${TARGETS})
         ORDER BY i.due_at`,
      )
      .all() as unknown as { id: string; due_at: number }[];
  }

  /**
   * Sets the timer for whatever is next. Call it at the start and after every
   * change. Returns how many items the machine now stays up for.
   */
  arm(): number {
    clearTimeout(this.#timer);
    if (this.#stopped) return 0;
    const now = this.#now();
    const waiting = this.#waiting();
    const soon = waiting.filter(({ due_at }) => due_at <= now + LOOK_AHEAD);
    if (!this.#timers) return soon.length;
    this.#stayAwake(soon.length > 0);
    const next = Math.min(
      now + LOOK_AGAIN,
      ...waiting
        .filter(({ id }) => !this.#tried.get(id)?.busy)
        .map(({ id, due_at }) => this.#tried.get(id)?.at ?? due_at),
    );
    this.#timer = setTimeout(
      () => void this.deliver(),
      Math.max(0, next - now),
    );
    return soon.length;
  }

  /** Sends everything that is due, and sets the timer for the rest. */
  async deliver(): Promise<void> {
    if (this.#stopped) return;
    try {
      const now = this.#now();
      this.#forget(now);
      const due = this.#waiting()
        .filter(({ id, due_at }) => {
          const tried = this.#tried.get(id);
          return !tried?.busy && (tried?.at ?? due_at) <= now;
        })
        .slice(0, MAX_SENDING);
      const all = due.map(({ id }) => this.#deliverOne(id));
      this.arm();
      await Promise.all(all);
      this.arm();
    } catch (error) {
      // A lock or a full disk. The timer comes back to it.
      this.#log(`Notifications failed: ${(error as Error).message}`);
      if (this.#timers && !this.#stopped) {
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => void this.deliver(), 10 * SECOND);
      }
    }
  }

  /** A notification about something that is over helps nobody. */
  #forget(now: number): void {
    for (const [kind, { lasts }] of Object.entries(KINDS))
      this.#db
        .prepare("DELETE FROM push_items WHERE kind = ? AND due_at < ?")
        .run(kind, now - lasts);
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
      done: new Set(),
      busy: true,
    };
    tried.busy = true;
    this.#tried.set(id, tried);
    const { kind, title, body, open } = item;
    const late = this.#now() - item.due_at;
    let again = false;
    try {
      await Promise.all(
        devices
          .filter(({ session_id }) => !tried.done.has(session_id))
          .map(async (device) => {
            const { outcome, detail } = await this.#send(
              device,
              {
                topic: kind,
                text: JSON.stringify({ kind, title, body, open }),
                ttlSeconds: (KINDS[kind].lasts - late) / SECOND,
              },
              this.#stopping.signal,
            );
            // Then the database may be closed. The next start sends it again,
            // and the same tag puts it in the place of the first.
            if (this.#stopped) return;
            const { hostname } = new URL(device.endpoint);
            this.#log(
              `Notification (${kind}) to ${hostname}: ${outcome} ${detail}, ${Math.round(late / 100) / 10}s after it was due`,
            );
            if (outcome === "later") again = true;
            else tried.done.add(device.session_id);
            if (outcome === "gone")
              this.#db
                .prepare("DELETE FROM push_devices WHERE endpoint = ?")
                .run(device.endpoint);
          }),
      );
    } finally {
      tried.busy = false;
    }
    if (this.#stopped) return;
    const wait = RETRY[tried.tries++];
    if (again && wait) tried.at = this.#now() + wait;
    else {
      this.#db.prepare("DELETE FROM push_items WHERE id = ?").run(id);
      this.#tried.delete(id);
    }
  }

  // -------------------------------------------------------------------------
  // Staying awake
  // -------------------------------------------------------------------------

  /*
   * Fly's proxy stops the machine when it sees no traffic, and a timer in here
   * is none. An app cannot tell it "I am busy". A request under way does count,
   * so while something is due soon there always is one: from here, out to the
   * site's own address and back in through the proxy. docs/NOTIFICATIONS.md
   * says what this relies on.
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
    } else if (!this.#holding) {
      this.#knock();
      this.#holding = setInterval(() => this.#knock(), HOLD_EVERY);
    }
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
    for (const leave of this.#held) leave();
  }
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

function pushOf({ push }: Context): Push {
  if (!push) throw new ApiError(404, "not_found");
  return push;
}

const isMinute = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < 1440;

/** What this device and account have on. `key` is null if the site has none. */
export function getPush({ db, push, session }: SignedInContext): Reply {
  if (!push) return { status: 200, body: { key: null } };
  const { accountId } = session;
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
  const { endpoint, p256dh, auth, rest, reminder, reminderAt } = context.json();
  if (!allowedEndpoint(endpoint))
    throw new ApiError(400, "push_service_unknown");
  if (
    typeof p256dh !== "string" ||
    typeof auth !== "string" ||
    !validKeys(p256dh, auth) ||
    typeof rest !== "boolean" ||
    typeof reminder !== "boolean" ||
    (!rest && !reminder) ||
    (reminderAt !== undefined && !isMinute(reminderAt))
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
  const { max, ahead, lasts } = KINDS[kind];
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
      if (due >= at - lasts)
        add.run(randomUUID(), accountId, own, kind, due, title, body, open);
  });
  push.arm();
  return { status: 204 };
}

/**
 * Called by the hourly workflow, from outside. That it arrives is what matters:
 * it starts the machine, which then stays up for what is due.
 */
export function tick(context: Context): Reply {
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
  return { status: 200, body: { waiting: push.arm() } };
}

export function stayAwake(context: Context): Promise<Reply> {
  return pushOf(context).hold(
    context.request.headers[HOLD_HEADER.toLowerCase()],
  );
}
