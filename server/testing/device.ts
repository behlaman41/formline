import { SoftwareAuthenticator, type Tampering } from "./authenticator.ts";

export interface Answer {
  status: number;
  headers: Headers;
  text: string;
  // Tests assert on the shape, so there is nothing to gain from typing it.
  body: any;
}

/** A browser with a cookie jar and a passkey provider, talking to a server. */
export class Device {
  cookie = "";
  /** The account this browser's data belongs to, sent with every sync. */
  account: string | null = null;
  authenticator: SoftwareAuthenticator;
  url: string;
  origin: string;
  /** Added to every request. */
  headers: Record<string, string> = {};

  /** `url` is where the server listens; `origin` is where it says it lives. */
  constructor(
    url: string,
    origin: string,
    authenticator?: SoftwareAuthenticator,
  ) {
    this.url = url;
    this.origin = origin;
    this.authenticator = authenticator ?? new SoftwareAuthenticator(origin);
  }

  async send(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string | null> = {},
  ): Promise<Answer> {
    const all: Record<string, string | null> = {
      ...(this.cookie ? { Cookie: this.cookie } : {}),
      ...(method === "GET"
        ? {}
        : { Origin: this.origin, "Content-Type": "application/json" }),
      ...(path.startsWith("/api/sync")
        ? { "Formline-Account": this.account }
        : {}),
      ...this.headers,
      ...headers,
    };
    const response = await fetch(this.url + path, {
      method,
      headers: Object.entries(all).filter(
        (entry): entry is [string, string] => entry[1] !== null,
      ),
      body:
        body === undefined || typeof body === "string" || body instanceof Buffer
          ? (body as string)
          : JSON.stringify(body),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      this.cookie = cookie.includes("Max-Age=0") ? "" : pair;
    }
    const text = await response.text();
    const answer = text ? JSON.parse(text) : undefined;
    if (/^\/api\/(sign-up|join|sign-in|recover)$/.test(path) && response.ok)
      this.account = answer.account.id;
    return {
      status: response.status,
      headers: response.headers,
      text,
      body: answer,
    };
  }

  get(path: string, headers?: Record<string, string>) {
    return this.send("GET", path, undefined, headers);
  }

  /** Runs both halves of a ceremony. Stops early if the first is refused. */
  async #ceremony(
    path: string,
    start: object,
    answer: (options: any) => unknown,
    extra: object = {},
  ): Promise<Answer> {
    const begun = await this.send("POST", `${path}/options`, start);
    if (begun.status !== 200) return begun;
    return this.send("POST", path, {
      response: answer(begun.body.options),
      ...extra,
    });
  }

  signUp(displayName: string, tampering?: Tampering) {
    return this.#ceremony("/api/sign-up", { displayName }, (options) =>
      this.authenticator.create(options, tampering),
    );
  }
  join(code: string, displayName: string, tampering?: Tampering) {
    return this.#ceremony("/api/join", { code, displayName }, (options) =>
      this.authenticator.create(options, tampering),
    );
  }
  signIn(tampering?: Tampering) {
    return this.#ceremony("/api/sign-in", {}, (options) =>
      this.authenticator.get(options, tampering),
    );
  }
  verify(tampering?: Tampering) {
    return this.#ceremony("/api/session/verify", {}, (options) =>
      this.authenticator.get(options, tampering),
    );
  }
  recover(code: string, tampering?: Tampering) {
    return this.#ceremony("/api/recover", { code }, (options) =>
      this.authenticator.create(options, tampering),
    );
  }
  addPasskey(
    name?: string,
    authenticator = this.authenticator,
    tampering?: Tampering,
  ) {
    return this.#ceremony(
      "/api/passkeys",
      {},
      (options) => authenticator.create(options, tampering),
      name === undefined ? {} : { name },
    );
  }

  /**
   * `known` is the revision this device last saw, or null for a first write.
   * `replaces`: the person chose this version over that one.
   */
  put(document: unknown, known: string | null, replaces = false) {
    return this.send("PUT", "/api/sync", document, {
      ...(known === null
        ? { "If-None-Match": "*" }
        : { "If-Match": `"${known}"` }),
      ...(replaces && { "Formline-Replaces": `"${known}"` }),
    });
  }
}

/** The code at the end of an invite or recovery link. */
export const codeIn = (link: string) => link.split("/").at(-1)!;
