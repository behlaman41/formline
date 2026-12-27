/**
 * A passkey provider in software, for tests. It does what a phone does: makes
 * an ES256 key pair, builds the binary structures of the WebAuthn standard and
 * signs them. The server's verification therefore runs for real.
 */
import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
} from "node:crypto";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";

const UP = 0x01;
const UV = 0x04;
const BE = 0x08;
const BS = 0x10;
const AT = 0x40;

/** What a dishonest or broken client could change. */
export interface Tampering {
  origin?: string;
  rpId?: string;
  challenge?: string;
  type?: string;
  userVerified?: boolean;
  userHandle?: string | null;
  signature?: (signature: Buffer) => Buffer;
}

interface Credential {
  id: string;
  rpId: string;
  userHandle: string;
  privateKey: KeyObject;
}

type Cbor = number | string | Buffer | Map<Cbor, Cbor>;

function cbor(value: Cbor): Buffer {
  const head = (major: number, n: number) =>
    n < 24
      ? Buffer.from([(major << 5) | n])
      : n < 256
        ? Buffer.from([(major << 5) | 24, n])
        : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof value === "number")
    return value < 0 ? head(1, -1 - value) : head(0, value);
  if (typeof value === "string")
    return Buffer.concat([
      head(3, Buffer.byteLength(value)),
      Buffer.from(value),
    ]);
  if (Buffer.isBuffer(value))
    return Buffer.concat([head(2, value.length), value]);
  return Buffer.concat([
    head(5, value.size),
    ...[...value].flatMap(([key, item]) => [cbor(key), cbor(item)]),
  ]);
}

const hash = (data: string | Buffer) =>
  createHash("sha256").update(data).digest();

export class SoftwareAuthenticator {
  credentials: Credential[] = [];
  /** Synced passkeys report 0 for ever. Security keys count up. */
  counter = 0;
  /** Whether passkeys sync between devices. */
  synced: boolean;
  origin: string;

  constructor(origin: string, { synced = true } = {}) {
    this.origin = origin;
    this.synced = synced;
  }

  #clientData(type: string, challenge: string, tampering: Tampering): Buffer {
    return Buffer.from(
      JSON.stringify({
        type: tampering.type ?? type,
        challenge: tampering.challenge ?? challenge,
        origin: tampering.origin ?? this.origin,
        crossOrigin: false,
      }),
    );
  }

  #authenticatorData(rpId: string, tampering: Tampering, attested?: Buffer) {
    if (!this.synced) this.counter++;
    const flags =
      UP |
      (tampering.userVerified === false ? 0 : UV) |
      (this.synced ? BE | BS : 0) |
      (attested ? AT : 0);
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    return Buffer.concat([
      hash(tampering.rpId ?? rpId),
      Buffer.from([flags]),
      counter,
      attested ?? Buffer.alloc(0),
    ]);
  }

  /** navigator.credentials.create() */
  create(
    options: PublicKeyCredentialCreationOptionsJSON,
    tampering: Tampering = {},
  ): RegistrationResponseJSON {
    const { privateKey, publicKey } = generateKeyPairSync("ec", {
      namedCurve: "P-256",
    });
    const { x, y } = publicKey.export({ format: "jwk" });
    const id = randomBytes(32);
    const rpId = options.rp.id!;
    this.credentials.push({
      id: id.toString("base64url"),
      rpId,
      userHandle: options.user.id,
      privateKey,
    });
    const length = Buffer.alloc(2);
    length.writeUInt16BE(id.length);
    const attested = Buffer.concat([
      Buffer.alloc(16), // An AAGUID of zeros, as with attestation "none".
      length,
      id,
      cbor(
        new Map<Cbor, Cbor>([
          [1, 2], // Key type: elliptic curve
          [3, -7], // Algorithm: ES256
          [-1, 1], // Curve: P-256
          [-2, Buffer.from(x!, "base64url")],
          [-3, Buffer.from(y!, "base64url")],
        ]),
      ),
    ]);
    const attestation = cbor(
      new Map<Cbor, Cbor>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", this.#authenticatorData(rpId, tampering, attested)],
      ]),
    );
    return {
      id: id.toString("base64url"),
      rawId: id.toString("base64url"),
      type: "public-key",
      clientExtensionResults: {},
      response: {
        clientDataJSON: this.#clientData(
          "webauthn.create",
          options.challenge,
          tampering,
        ).toString("base64url"),
        attestationObject: attestation.toString("base64url"),
        transports: ["internal", "hybrid"],
      },
    };
  }

  /** navigator.credentials.get(), choosing the newest passkey that fits. */
  get(
    options: PublicKeyCredentialRequestOptionsJSON,
    tampering: Tampering = {},
  ): AuthenticationResponseJSON {
    const allowed = options.allowCredentials?.map(({ id }) => id) ?? [];
    const credential = this.credentials.findLast(
      ({ id, rpId }) =>
        rpId === options.rpId && (!allowed.length || allowed.includes(id)),
    );
    if (!credential) throw new Error("No passkey fits this request.");
    const authenticatorData = this.#authenticatorData(
      credential.rpId,
      tampering,
    );
    const clientData = this.#clientData(
      "webauthn.get",
      options.challenge,
      tampering,
    );
    const signature = sign(
      "sha256",
      Buffer.concat([authenticatorData, hash(clientData)]),
      credential.privateKey,
    );
    const userHandle =
      tampering.userHandle === undefined
        ? credential.userHandle
        : tampering.userHandle;
    return {
      id: credential.id,
      rawId: credential.id,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        clientDataJSON: clientData.toString("base64url"),
        authenticatorData: authenticatorData.toString("base64url"),
        signature: (tampering.signature?.(signature) ?? signature).toString(
          "base64url",
        ),
        ...(userHandle === null ? {} : { userHandle }),
      },
    };
  }
}
