import { ApiError } from "./http.ts";

const MINUTE = 60_000;
const MB = 1024 * 1024;
/** Counted for every answer, as the headers of a small one are most of it. */
export const ANSWER_BYTES = 1024;

/** At most `max` hits per key in a window that starts at the first hit. */
const RULES = {
  /** Sign-ups started without an invite, per address and all together. */
  signUp: { max: 20, windowMs: 60 * MINUTE },
  signUpAll: { max: 200, windowMs: 60 * MINUTE },
  /**
   * Accounts made that way, per address. A restart forgets it, and the machine
   * stops when it is quiet. The limit that holds is the one per day in all, in
   * sign-ups.ts, which counts in the database.
   */
  signedUp: { max: 5, windowMs: 24 * 60 * MINUTE, error: "sign_up_limit" },
  /** Every request that starts or finishes a passkey ceremony, per address. */
  ceremony: { max: 120, windowMs: 10 * MINUTE },
  /** Wrong, used or expired invite and recovery codes, per address. */
  badCode: { max: 10, windowMs: 15 * MINUTE },
  /** Ceremonies started with the same code. */
  code: { max: 20, windowMs: 15 * MINUTE },
  /** Rejected passkeys, per address and per account. */
  badPasskeyByAddress: { max: 20, windowMs: 15 * MINUTE },
  badPasskeyByAccount: { max: 10, windowMs: 15 * MINUTE },
  /** New names tried by one account. A refusal says that someone has it. */
  rename: { max: 20, windowMs: 60 * MINUTE },
  /** Recovery links made for the same account. */
  recovery: { max: 10, windowMs: 60 * MINUTE },
  /**
   * Uploads per account. docs/ACCOUNTS.md asks each device to leave two
   * minutes between uploads, so two devices in use at once stay below this.
   */
  sync: { max: 60, windowMs: 60 * MINUTE },
  /**
   * Changes to notifications per account. Each rest between sets takes two or
   * three, so an hour of quick sets on two devices stays below this.
   */
  push: { max: 400, windowMs: 60 * MINUTE },
  /**
   * Bytes of the app itself, per address. A first visit takes 1.3 MB with the
   * offline copy, 2.6 MB at the very worst, and an update half of that. So 75
   * new people an hour can share an address, as in an office or behind a mobile
   * network. The next question about an update is a "304" of ANSWER_BYTES.
   */
  files: { max: 200 * MB, windowMs: 60 * MINUTE },
  /**
   * Bytes of training data sent back, per account and per address. A device
   * only gets the log when another one has changed it. 300 MB are 54 times the
   * heaviest log after five years, or 176 times a typical one after two.
   */
  downloadByAccount: { max: 300 * MB, windowMs: 60 * MINUTE },
  downloadByAddress: { max: 600 * MB, windowMs: 60 * MINUTE },
} as const satisfies Record<
  string,
  { max: number; windowMs: number; error?: string }
>;

export type Rule = keyof typeof RULES;

const MAX_KEYS = 20_000;

/**
 * Counts in memory. There is only one machine, and losing the counts when it
 * restarts is acceptable because codes and tokens are far too long to guess.
 */
export class Limits {
  #windows = new Map<string, { count: number; endsAt: number }>();
  #now: () => number;

  constructor(now: () => number) {
    this.#now = now;
  }

  #current(id: string) {
    const window = this.#windows.get(id);
    return window && window.endsAt > this.#now() ? window : undefined;
  }

  /** Throws a 429 if the limit has been reached. Does not count anything. */
  check(rule: Rule, key: string): void {
    const window = this.#current(`${rule} ${key}`);
    const { max, error = "rate_limited" }: { max: number; error?: string } =
      RULES[rule];
    if (window && window.count >= max)
      throw new ApiError(429, error, {
        headers: {
          "Retry-After": String(
            Math.ceil((window.endsAt - this.#now()) / 1000),
          ),
        },
      });
  }

  /** `amount` is for the rules that count bytes. */
  count(rule: Rule, key: string, amount = 1): void {
    const id = `${rule} ${key}`;
    const window = this.#current(id);
    if (window) {
      window.count += amount;
      return;
    }
    if (this.#windows.size >= MAX_KEYS) this.#makeRoom();
    this.#windows.delete(id);
    this.#windows.set(id, {
      count: amount,
      endsAt: this.#now() + RULES[rule].windowMs,
    });
  }

  /** Counts this use, or throws a 429 if there are none left. */
  use(rule: Rule, key: string, amount = 1): void {
    this.check(rule, key);
    this.count(rule, key, amount);
  }

  #makeRoom(): void {
    const now = this.#now();
    for (const [id, { endsAt }] of this.#windows)
      if (endsAt <= now) this.#windows.delete(id);
    // Still full means an attack from many addresses. Forget the oldest.
    for (const id of this.#windows.keys()) {
      if (this.#windows.size < MAX_KEYS) break;
      this.#windows.delete(id);
    }
  }
}

/**
 * Lets at most `max` tasks run at once. A few more may wait for a moment, and
 * the rest are asked to come back, so memory stays bounded.
 */
export class Gate {
  #max: number;
  #free: number;
  #waiting: (() => void)[] = [];
  #maxWaiting: number;
  #waitMs: number;

  constructor(max: number, { maxWaiting = 20, waitMs = 5_000 } = {}) {
    this.#max = max;
    this.#free = max;
    this.#maxWaiting = maxWaiting;
    this.#waitMs = waitMs;
  }

  get idle(): boolean {
    return this.#free === this.#max;
  }

  /** Resolves with a function to call once when done, or throws a 503. */
  async enter(): Promise<() => void> {
    if (this.#free > 0) this.#free--;
    else await this.#wait();
    return () => {
      // The place goes straight to whoever is next.
      const next = this.#waiting.shift();
      if (next) next();
      else this.#free++;
    };
  }

  #wait(): Promise<void> {
    const busy = new ApiError(503, "busy", { headers: { "Retry-After": "5" } });
    if (this.#waiting.length >= this.#maxWaiting) return Promise.reject(busy);
    return new Promise((resolve, reject) => {
      const enter = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.#waiting.splice(this.#waiting.indexOf(enter), 1);
        reject(busy);
      }, this.#waitMs);
      this.#waiting.push(enter);
    });
  }
}

/** One at a time for each key. Whoever opens many only holds up themselves. */
export class Turns {
  #gates = new Map<string, Gate>();

  /** Resolves with a function to call once when done, or throws a 503. */
  async enter(key: string): Promise<() => void> {
    let gate = this.#gates.get(key);
    if (!gate) {
      gate = new Gate(1, { maxWaiting: 8 });
      this.#gates.set(key, gate);
    }
    const leave = await gate.enter();
    return () => {
      leave();
      if (gate.idle) this.#gates.delete(key);
    };
  }
}

/** Someone's share of a `Room`. */
export interface Place {
  /** Aborted when the place is taken away for someone else. */
  signal: AbortSignal;
  /** Gives back what turned out not to be needed. */
  shrink(bytes: number): void;
  /** From now on it is up to the server how long it takes, so it stays. */
  keep(): void;
  /** Call it when done. Again, or after the place was taken away, is fine. */
  leave(): void;
}

interface Held {
  account: string;
  bytes: number;
  entered: number;
  /** Up to when its cost has been added to the account. */
  since: number;
  kept: boolean;
  taken: AbortController;
}

/**
 * Time for others to finish by themselves before anyone has to go, and that
 * everyone has at least. Without the second, many who wait would push each
 * other out in the same moment.
 */
const PATIENCE_MS = 2_000;
const INSIST_EVERY_MS = 250;
const GIVE_UP_MS = 5_000;
/** What an account has used counts half as much after this long. */
const FORGET_MS = 10 * MINUTE;
/** For whoever had to go. At once would be into the same crowd. */
const COME_BACK_SECONDS = 60;

/**
 * Memory for training data on its way in or out. How long someone needs it is
 * up to their connection, and a phone in a basement is as slow as someone who
 * stalls on purpose. So nobody is cut off for being slow, as long as there is
 * room. When there is none, the one who has used the most of it, in bytes times
 * milliseconds, has to go. That counts what the account used before, too:
 * whoever keeps coming back to fill the room loses it to people who do not.
 */
export class Room {
  #size: number;
  #free: number;
  #now: () => number;
  #held = new Set<Held>();
  #waiting = new Set<() => void>();
  /** Per account, as of `at`. Entries that no longer matter are dropped. */
  #used = new Map<string, { cost: number; at: number }>();

  constructor(size: number, now = () => performance.now()) {
    this.#size = size;
    this.#free = size;
    this.#now = now;
  }

  /** Waits if there is no room, and throws a 503 if none can be made. */
  enter(account: string, bytes: number): Promise<Place> {
    const wanted = Math.min(bytes, this.#size);
    if (wanted <= this.#free)
      return Promise.resolve(this.#take(account, wanted));
    return new Promise((resolve, reject) => {
      const enter = () => {
        if (wanted > this.#free) return;
        done();
        resolve(this.#take(account, wanted));
      };
      const done = () => {
        clearInterval(insisting);
        clearTimeout(giveUp);
        this.#waiting.delete(enter);
      };
      const since = this.#now();
      const insisting = setInterval(() => {
        if (this.#now() - since < PATIENCE_MS) return;
        this.#makeRoom(account, wanted);
        enter();
      }, INSIST_EVERY_MS);
      const giveUp = setTimeout(() => {
        done();
        reject(new ApiError(503, "busy", { headers: { "Retry-After": "5" } }));
      }, GIVE_UP_MS);
      this.#waiting.add(enter);
    });
  }

  #take(account: string, bytes: number): Place {
    const held: Held = {
      account,
      bytes,
      entered: this.#now(),
      since: this.#now(),
      kept: false,
      taken: new AbortController(),
    };
    this.#free -= bytes;
    this.#held.add(held);
    return {
      signal: held.taken.signal,
      shrink: (smaller) => {
        if (!this.#held.has(held) || smaller >= held.bytes) return;
        this.#settle(held);
        this.#free += held.bytes - smaller;
        held.bytes = smaller;
        this.#next();
      },
      keep: () => {
        held.kept = true;
      },
      leave: () => {
        this.#release(held);
        this.#next();
      },
    };
  }

  #release(held: Held): void {
    if (!this.#held.delete(held)) return;
    this.#settle(held);
    this.#free += held.bytes;
  }

  /** Whoever has waited longest first, but nobody holds up smaller ones. */
  #next(): void {
    for (const enter of [...this.#waiting]) enter();
  }

  /** Adds what this place has cost so far to its account. */
  #settle(held: Held): void {
    const now = this.#now();
    const cost = this.#cost(held.account) + held.bytes * (now - held.since);
    held.since = now;
    this.#used.set(held.account, { cost, at: now });
    for (const account of this.#used.keys())
      if (this.#cost(account) < 1) this.#used.delete(account);
  }

  #cost(account: string): number {
    const used = this.#used.get(account);
    if (!used) return 0;
    return used.cost * 0.5 ** ((this.#now() - used.at) / FORGET_MS);
  }

  /** Sends away those who have used more than this account, or nobody. */
  #makeRoom(account: string, wanted: number): void {
    const now = this.#now();
    const own = this.#cost(account);
    const costly = [...this.#held]
      .filter(({ kept, entered }) => !kept && now - entered >= PATIENCE_MS)
      .map((held) => ({
        held,
        cost: this.#cost(held.account) + held.bytes * (now - held.since),
      }))
      .filter(({ cost }) => cost > own)
      .sort((a, b) => b.cost - a.cost);
    let free = this.#free;
    const leaving: Held[] = [];
    for (const { held } of costly) {
      if (free >= wanted) break;
      free += held.bytes;
      leaving.push(held);
    }
    if (free < wanted) return;
    for (const held of leaving) {
      this.#release(held);
      held.taken.abort(
        new ApiError(503, "busy", {
          headers: { "Retry-After": String(COME_BACK_SECONDS) },
        }),
      );
    }
  }
}
