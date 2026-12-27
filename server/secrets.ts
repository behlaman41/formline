import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Everything hashed here is a long random value, so a plain fast hash is
 * enough: there is nothing to guess. Looking up by hash also means timing
 * reveals nothing about the value itself.
 */
export function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** A URL-safe random string with `bytes` bytes of entropy. */
export function randomToken(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

export function sameSecret(a: string, b: string): boolean {
  // Hashing first gives both sides the length timingSafeEqual needs.
  return timingSafeEqual(sha256(a), sha256(b));
}
