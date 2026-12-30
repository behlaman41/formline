import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  hkdfSync,
  type KeyObject,
  randomBytes,
  sign,
} from "node:crypto";

/*
 * The two things Web Push needs beyond an HTTPS request, with Node's own
 * crypto: the message is encrypted for one browser (RFC 8291, with the
 * aes128gcm coding of RFC 8188), and the sender signs who it is (VAPID,
 * RFC 8292). push.test.ts checks the first against the example in the RFC.
 */

const CURVE = "prime256v1";
/** The longest text that fits in the one record a push service must accept. */
export const MAX_PLAINTEXT = 3993;
/** Push services refuse more than a day. Apple asks to reuse a token. */
const TOKEN_MS = 12 * 60 * 60_000;
/**
 * Browsers use a handful of push services. Someone who makes names up could
 * otherwise have a token kept for each, as any name under theirs is accepted.
 */
export const MAX_TOKENS = 50;

const utf8 = (text: string) => Buffer.from(text, "utf8");
const derive = (key: Buffer, salt: Buffer, info: Buffer, length: number) =>
  Buffer.from(hkdfSync("sha256", key, salt, info, length));

/** Where a browser's messages go, and the keys that only it can open. */
export interface Subscription {
  endpoint: string;
  /** Its public key: a point on P-256, uncompressed, as base64url. */
  p256dh: string;
  /** 16 bytes that it shares with us, as base64url. */
  auth: string;
}

/** Whether `p256dh` is a point on the curve and `auth` has the right size. */
export function validKeys(p256dh: string, auth: string): boolean {
  if (!/^[\w-]{87}=?$/.test(p256dh) || !/^[\w-]{22}(==)?$/.test(auth))
    return false;
  try {
    const probe = createECDH(CURVE);
    probe.generateKeys();
    // Throws for a point that is not on the curve.
    probe.computeSecret(Buffer.from(p256dh, "base64url"));
    return true;
  } catch {
    return false;
  }
}

/** `fixed` is only for the test vector. Reusing either would be unsafe. */
export function encrypt(
  text: string,
  { p256dh, auth }: Pick<Subscription, "p256dh" | "auth">,
  fixed?: { salt: Buffer; privateKey: Buffer },
): Buffer {
  const plain = utf8(text);
  if (plain.length > MAX_PLAINTEXT) throw new Error("The message is too long.");
  const theirs = Buffer.from(p256dh, "base64url");
  const own = createECDH(CURVE);
  if (fixed) own.setPrivateKey(fixed.privateKey);
  else own.generateKeys();
  const ours = own.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);

  const material = derive(
    own.computeSecret(theirs),
    Buffer.from(auth, "base64url"),
    Buffer.concat([utf8("WebPush: info\0"), theirs, ours]),
    32,
  );
  const key = derive(material, salt, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = derive(material, salt, utf8("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  // Salt, record size (4096), the length of our key, our key.
  const head = Buffer.concat([salt, Buffer.from([0, 0, 16, 0, 65]), ours]);
  return Buffer.concat([
    head,
    cipher.update(plain),
    // Marks the last record.
    cipher.update(Buffer.from([2])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

/** Signs requests to push services with the site's own key. */
export class Vapid {
  /** What a browser needs to subscribe to messages from this site only. */
  readonly publicKey: string;
  #key: KeyObject;
  #subject: string;
  /** The one that was signed longest ago comes first. */
  #tokens = new Map<string, { token: string; until: number }>();

  /**
   * `privateKey` is 32 random bytes as base64url. The public key follows from
   * it, so the two can never be set to different pairs. Throws without quoting
   * it if it is no key.
   */
  constructor(privateKey: string, subject: string) {
    const own = createECDH(CURVE);
    const d = Buffer.from(privateKey, "base64url");
    if (d.length !== 32) throw new Error("not 32 bytes as base64url");
    try {
      own.setPrivateKey(d);
    } catch {
      throw new Error("not a key for P-256");
    }
    const point = own.getPublicKey();
    this.publicKey = point.toString("base64url");
    this.#subject = subject;
    this.#key = createPrivateKey({
      format: "jwk",
      key: {
        kty: "EC",
        crv: "P-256",
        d: d.toString("base64url"),
        x: point.subarray(1, 33).toString("base64url"),
        y: point.subarray(33).toString("base64url"),
      },
    });
  }

  /** How many tokens are kept. */
  get tokens(): number {
    return this.#tokens.size;
  }

  /** The Authorization header for one push service. */
  authorization(endpoint: string, now: number): string {
    const { origin } = new URL(endpoint);
    let known = this.#tokens.get(origin);
    // Used for half its life, so a clock that is off by hours does no harm.
    if (!known || known.until <= now) {
      const encode = (value: object) =>
        utf8(JSON.stringify(value)).toString("base64url");
      const content = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({
        aud: origin,
        exp: Math.floor((now + TOKEN_MS) / 1000),
        sub: this.#subject,
      })}`;
      const signature = sign("sha256", utf8(content), {
        key: this.#key,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url");
      known = {
        token: `${content}.${signature}`,
        until: now + TOKEN_MS / 2,
      };
      this.#tokens.delete(origin);
      for (const oldest of this.#tokens.keys()) {
        if (this.#tokens.size < MAX_TOKENS) break;
        this.#tokens.delete(oldest);
      }
      this.#tokens.set(origin, known);
    }
    return `vapid t=${known.token}, k=${this.publicKey}`;
  }
}
