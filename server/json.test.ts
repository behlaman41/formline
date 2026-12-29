import { describe, expect, it } from "vitest";
import { ApiError } from "./http.ts";
import { checkDocument, MAX_DEPTH } from "./json.ts";

const check = (text: string | Buffer) => {
  try {
    return checkDocument(Buffer.from(text as string)).version;
  } catch (error) {
    if (error instanceof ApiError) return error.code;
    throw error;
  }
};
/** What the check has to agree with. */
const reference = (text: string) => {
  try {
    const value = JSON.parse(text);
    if (typeof value !== "object" || !value || Array.isArray(value))
      return "json_object_required";
    return Number.isSafeInteger(value.version) ? value.version : null;
  } catch {
    return "malformed_json";
  }
};

describe("checkDocument", () => {
  it.each([
    "",
    " ",
    "{}",
    " \t\r\n{ } \n",
    "\u00a0{}",
    "\ufeff{}",
    "[]",
    "[1,]",
    "[,1]",
    '{"a":1,}',
    '{"a"}',
    '{"a":}',
    "{a:1}",
    "{1:1}",
    '{"a":[}]',
    '{"a":1]',
    "{}}",
    "{} {}",
    "nul",
    "null",
    "nullx",
    "tru",
    '{"a":undefined}',
    '{"version":1}',
    '{"version":-0}',
    '{"version":1e2}',
    '{"version":1.0}',
    '{"version":1e999}',
    '{"version":9007199254740993}',
    '{"version":"1"}',
    '{"version":[5]}',
    '{"version":[[5],{"version":6}]}',
    '{"version":{"a":5}}',
    '{"a":{"version":5}}',
    '{"a":[{"version":5}]}',
    '{"version":1,"version":2}',
    '{"version":1,"version":null}',
    '{"\\u0076ersio\\u006E":7}',
    '{"version ":7}',
    '{"__proto__":{"version":1}}',
    '{"a":"\\ud800"}',
    '{"a":"\\u12"}',
    '{"a":"\\u12g4"}',
    '{"a":"\\x"}',
    '{"a":"\t"}',
    '{"a":"\u007f\u2028é🏋️"}',
    '{"a":"',
    '{"a":"\\',
    '{"a":01}',
    '{"a":-}',
    '{"a":.5}',
    '{"a":5.}',
    '{"a":5e}',
    '{"a":+5}',
    '{"a":-0.5E+10}',
    '{"a":NaN}',
    '{"a":1 2}',
  ])("agrees with JSON.parse on %j", (text) => {
    expect(check(text)).toEqual(reference(text));
  });

  it("agrees with JSON.parse on damaged documents", () => {
    // A small generator with a fixed seed, so a failure can be repeated.
    let state = 42;
    const random = (n: number) => {
      state = (state * 1103515245 + 12345) % 2 ** 31;
      return Math.floor((state / 2 ** 31) * n);
    };
    const alphabet = '{}[]",:\\ue0123456789.-+Etrufalsn \n\tv';
    const base =
      '{"version": 12, "a": [1, -2.5e3, "x\\n\\u00e9", {}, [], {"b": null}], "c": true, "d": false}';
    let accepted = 0;
    for (let i = 0; i < 50_000; i++) {
      let text = base;
      for (let edits = 1 + random(3); edits > 0; edits--) {
        const at = random(text.length);
        const added = random(3) ? alphabet[random(alphabet.length)] : "";
        text = text.slice(0, at) + added + text.slice(at + random(3));
      }
      const expected = reference(text);
      if (expected !== "malformed_json") accepted++;
      if (!Object.is(check(text), expected))
        expect({ text, result: check(text) }).toEqual({
          text,
          result: expected,
        });
    }
    // Both kinds have to be covered.
    expect(accepted).toBeGreaterThan(5_000);
    expect(accepted).toBeLessThan(45_000);
    // Fifty thousand documents are all computing: under two seconds on a quiet
    // machine, and nearly five on a busy one.
  }, 30_000);

  it("refuses broken UTF-8 and absurd nesting", () => {
    expect(check(Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]))).toBe(
      "malformed_json",
    );
    const nested = (depth: number) =>
      `{"a":${"[".repeat(depth - 1)}${"]".repeat(depth - 1)}}`;
    expect(check(nested(MAX_DEPTH))).toBe(null);
    expect(check(nested(MAX_DEPTH + 1))).toBe("malformed_json");
  });
});
