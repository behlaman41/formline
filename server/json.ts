import { isUtf8 } from "node:buffer";
import { ApiError } from "./http.ts";

/** Far deeper than any backup, and shallow enough for every JSON reader. */
export const MAX_DEPTH = 1_000;

const code = (character: string) => character.charCodeAt(0);
const [QUOTE, BACKSLASH, COMMA, COLON, MINUS, PLUS, DOT, ZERO, NINE] = [
  ...'"\\,:-+.09',
].map(code);
const [OPEN_OBJECT, CLOSE_OBJECT, OPEN_ARRAY, CLOSE_ARRAY] = [..."{}[]"].map(
  code,
);
const [LOWER_E, UPPER_E, LOWER_U] = [..."eEu"].map(code);
const ESCAPES = new Set([...'"\\/bfnrt'].map(code));
const LITERALS = new Map(
  ["true", "false", "null"].map((word) => [code(word), Buffer.from(word)]),
);
/** The longest way to write "version": quoted, with every letter escaped. */
const LONGEST_VERSION = 2 + 6 * "version".length;

/**
 * Checks that an uploaded document is a JSON object, and finds the whole
 * number at its top-level "version", if there is one.
 *
 * It accepts what JSON.parse accepts, down to MAX_DEPTH, but builds nothing.
 * JSON.parse can need fifty times the size of a document made of tiny arrays,
 * and this machine has 256 MB.
 */
export function checkDocument(bytes: Buffer): { version: number | null } {
  const malformed = () => new ApiError(400, "malformed_json");
  // Replacing broken characters would silently change someone's notes.
  if (!isUtf8(bytes)) throw malformed();

  const end = bytes.length;
  let at = 0;
  let depth = 0;
  /** For each level, whether it is an object. */
  const objects = new Uint8Array(MAX_DEPTH + 1);
  let version: number | null = null;
  let versionNext = false;

  const space = () => {
    while (at < end) {
      const byte = bytes[at];
      if (byte !== 0x20 && byte !== 0x0a && byte !== 0x0d && byte !== 0x09)
        return;
      at++;
    }
  };
  const isDigit = () => bytes[at] >= ZERO && bytes[at] <= NINE;
  const digits = () => {
    if (!isDigit()) throw malformed();
    while (isDigit()) at++;
  };
  const string = () => {
    if (bytes[at++] !== QUOTE) throw malformed();
    for (;;) {
      if (at >= end) throw malformed();
      const byte = bytes[at++];
      if (byte === QUOTE) return;
      if (byte < 0x20) throw malformed();
      if (byte !== BACKSLASH) continue;
      const escaped = bytes[at++];
      if (ESCAPES.has(escaped)) continue;
      if (
        escaped !== LOWER_U ||
        !/^[\da-f]{4}$/i.test(bytes.toString("latin1", at, at + 4))
      )
        throw malformed();
      at += 4;
    }
  };
  const key = () => {
    const from = at;
    string();
    versionNext =
      depth === 1 &&
      at - from <= LONGEST_VERSION &&
      JSON.parse(bytes.toString("utf8", from, at)) === "version";
    // As in JSON.parse, the last of several equal keys counts.
    if (versionNext) version = null;
    space();
    if (bytes[at++] !== COLON) throw malformed();
    space();
  };
  const number = () => {
    const from = at;
    if (bytes[at] === MINUS) at++;
    if (bytes[at] === ZERO) at++;
    else digits();
    if (bytes[at] === DOT) {
      at++;
      digits();
    }
    if (bytes[at] === LOWER_E || bytes[at] === UPPER_E) {
      at++;
      if (bytes[at] === PLUS || bytes[at] === MINUS) at++;
      digits();
    }
    if (!versionNext) return;
    const value = Number(bytes.toString("latin1", from, at));
    if (Number.isSafeInteger(value)) version = value;
  };

  space();
  const isObject = bytes[at] === OPEN_OBJECT;
  value: for (;;) {
    const first = bytes[at];
    if (first === OPEN_OBJECT || first === OPEN_ARRAY) {
      if (++depth > MAX_DEPTH) throw malformed();
      objects[depth] = Number(first === OPEN_OBJECT);
      versionNext = false;
      at++;
      space();
      const close = first === OPEN_OBJECT ? CLOSE_OBJECT : CLOSE_ARRAY;
      if (bytes[at] !== close) {
        if (first === OPEN_OBJECT) key();
        continue;
      }
      at++;
      depth--;
    } else if (first === QUOTE) string();
    else if (first === MINUS || isDigit()) number();
    else {
      const word = LITERALS.get(first);
      if (!word?.equals(bytes.subarray(at, at + word.length)))
        throw malformed();
      at += word.length;
    }
    versionNext = false;
    // A value has ended. So may the lists and objects around it.
    for (;;) {
      space();
      if (depth === 0) break value;
      const next = bytes[at++];
      if (next === COMMA) {
        space();
        if (objects[depth]) key();
        continue value;
      }
      if (next !== (objects[depth] ? CLOSE_OBJECT : CLOSE_ARRAY))
        throw malformed();
      depth--;
    }
  }
  if (at !== end) throw malformed();
  if (!isObject) throw new ApiError(400, "json_object_required");
  return { version };
}
