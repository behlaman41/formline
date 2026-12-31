import { inviteName, noteSent, referenceOf, sentOf, whoseOf } from "./sent";

const A = "3f9a1111-0000-4000-8000-000000000001";
const B = "3f9a2222-0000-4000-8000-000000000002";
const C = "77aa0000-0000-4000-8000-000000000003";
const all = [A, B, C];

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

it("keeps whom an invite is for when it is sent", () => {
  noteSent(A, "no", "Sam");
  noteSent(A, "copy");
  expect([sentOf(A), whoseOf(A)]).toEqual(["copy", "Sam"]);
  expect([sentOf(B), whoseOf(B)]).toEqual([undefined, ""]);
});

it("reads what an earlier version noted", () => {
  localStorage.setItem("formline-invites-sent", JSON.stringify([[A, "share"]]));
  expect([sentOf(A), whoseOf(A)]).toEqual(["share", ""]);
});

it("never gives two invites the same name", () => {
  expect(referenceOf(C, all)).toBe("77AA");
  expect(referenceOf(A, all)).toBe("3F9A1");
  expect(inviteName(C, all)).toBe("Invite 77AA");
  noteSent(A, "no", "Sam");
  expect(inviteName(A, all)).toBe("For Sam");
  noteSent(B, "no", "Sam");
  expect([inviteName(A, all), inviteName(B, all)]).toEqual([
    "For Sam (3F9A1)",
    "For Sam (3F9A2)",
  ]);
});
