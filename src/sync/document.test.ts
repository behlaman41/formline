import { documentOf, readDocument, sameJson, uploadText } from "./document";
import { NEW_PLAN, workouts } from "./testing/world";

it("compares values, not text", () => {
  expect(
    sameJson({ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 }),
  ).toBe(true);
  // What IndexedDB keeps and JSON does not.
  expect(sameJson({ a: 1, b: undefined }, { a: 1 })).toBe(true);
  expect(sameJson({ a: 1 }, { a: 1, b: undefined })).toBe(true);
});

it.each([
  [{ a: 1 }, { a: 2 }],
  [{ a: 1 }, { b: 1 }],
  [{ a: 1 }, { a: 1, b: 1 }],
  [{ a: undefined, b: 1 }, { a: 1 }],
  [
    [1, 2],
    [2, 1],
  ],
  [[1], [1, 2]],
  [[], {}],
  [null, {}],
  [0, "0"],
  [{ a: null }, {}],
  [{}, { toString: 1 }],
  [{ toString: 1 }, {}],
])("tells %j from %j", (a, b) => {
  expect(sameJson(a, b)).toBe(false);
  expect(sameJson(b, a)).toBe(false);
});

it("round-trips a log through an upload", () => {
  const state = workouts(3);
  const document = JSON.parse(uploadText(documentOf(state)));
  expect(readDocument(document)).toEqual(JSON.parse(JSON.stringify(state)));
  expect(sameJson(documentOf(readDocument(document)!), document)).toBe(true);
});

it("reads nothing from a newer or a damaged document", () => {
  const document = documentOf(NEW_PLAN) as { version: number; state: object };
  expect(readDocument({ ...document, version: 2 })).toBeNull();
  expect(
    readDocument({ ...document, state: { ...document.state, added: 1 } }),
  ).toBeNull();
  expect(readDocument(null)).toBeNull();
  expect(readDocument("text")).toBeNull();
});
