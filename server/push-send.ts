import { request as httpsRequest } from "node:https";
import { encrypt, type Subscription, type Vapid } from "./push-crypto.ts";

/** A push service that takes longer than this is tried again later. */
const TIMEOUT_MS = 10_000;
/** Windows has the longest addresses, at about 600 characters. */
const MAX_ENDPOINT = 1024;

/**
 * The server sends requests to addresses that browsers give it, so a stranger
 * with an account could otherwise point it at anything it can reach. These are
 * the push services of the browsers that Formline runs in, and nobody but
 * their makers can get a name under them:
 * - Google, for Chrome and most others on Android and computers
 * - Apple, for Safari and installed apps on iPhone. Its guide asks to allow
 *   all of *.push.apple.com.
 * - Mozilla, for Firefox
 * - Microsoft, for Edge on Windows
 *
 * A host that is not listed cannot subscribe. Another browser means another
 * line here.
 */
const HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)+push\.apple\.com$/,
  /^([a-z0-9-]+\.)+push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)+notify\.windows\.com$/,
];

export function allowedEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_ENDPOINT) return false;
  const url = URL.canParse(value) ? new URL(value) : null;
  return (
    !!url &&
    url.protocol === "https:" &&
    // The default port is left out of `port`, and any other is refused.
    !url.port &&
    !url.username &&
    !url.password &&
    // Parsing has already undone tricks such as escapes and capitals.
    HOSTS.some((host) => host.test(url.hostname))
  );
}

/**
 * - `sent`: the push service has it. Whether the phone does, nobody says.
 * - `gone`: the browser is not subscribed any more, and never will be again.
 * - `later`: nobody answered, or the service is busy.
 * - `refused`: it will not take this, however often it is tried.
 */
export type Outcome = "sent" | "gone" | "later" | "refused";

export interface Message {
  /** At most one message with the same topic waits for a phone that is off. */
  topic: string;
  text: string;
  /** How long it is worth delivering. */
  ttlSeconds: number;
}

export type Send = (
  to: Subscription,
  message: Message,
  signal: AbortSignal,
) => Promise<{ outcome: Outcome; detail: string }>;

/** `request` is only replaced in tests, which have no certificate. */
export function sender(
  vapid: Vapid,
  now: () => number,
  { request = httpsRequest, timeoutMs = TIMEOUT_MS } = {},
): Send {
  return (to, message, signal) => {
    const body = encrypt(message.text, to);
    return new Promise((resolve) => {
      // The status is all that counts. Node follows no redirects, limits the
      // headers to 16 kB, and the rest of an answer is never read.
      const sending = request(
        to.endpoint,
        {
          method: "POST",
          // A connection of its own, closed afterwards.
          agent: false,
          signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
          headers: {
            Authorization: vapid.authorization(to.endpoint, now()),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "Content-Length": body.length,
            TTL: Math.max(0, Math.round(message.ttlSeconds)),
            Topic: message.topic,
            // Wakes a phone that sleeps. Both kinds are about this minute.
            Urgency: "high",
          },
        },
        (response) => {
          const status = response.statusCode ?? 0;
          response.destroy();
          resolve({ outcome: outcomeOf(status), detail: String(status) });
        },
      );
      sending.on("error", (error) =>
        // The message would name the address, which works like a password.
        resolve({
          outcome: "later",
          detail: (error as { code?: string }).code ?? error.name,
        }),
      );
      sending.end(body);
    });
  };
}

function outcomeOf(status: number): Outcome {
  if (status >= 200 && status < 300) return "sent";
  if (status === 404 || status === 410) return "gone";
  if (status === 429 || status >= 500) return "later";
  return "refused";
}
