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
  #options: { maxWaiting: number; waitMs?: number };

  constructor(options: { maxWaiting: number; waitMs?: number }) {
    this.#options = options;
  }

  /** Resolves with a function to call once when done, or throws a 503. */
  async enter(key: string): Promise<() => void> {
    let gate = this.#gates.get(key);
    if (!gate) {
      gate = new Gate(1, this.#options);
      this.#gates.set(key, gate);
    }
    const leave = await gate.enter();
    return () => {
      leave();
      if (gate.idle) this.#gates.delete(key);
    };
  }
}
