import { type Answer, readFetch, readSession, readUpload } from "./answers";

const answer = (
  status: number,
  body: Answer["body"] = null,
  extra: Partial<Answer> = {},
): Answer => ({ status, body, retryAfter: null, storeId: null, ...extra });
const error = (
  status: number,
  code: string,
  retryAfter: number | null = null,
) => answer(status, { error: code }, { retryAfter });

describe("the session", () => {
  it.each([
    ["signed out", error(401, "signed_out"), { kind: "signedOut" }],
    ["no accounts", answer(404), { kind: "absent" }],
    ["no such endpoint", error(404, "not_found"), { kind: "absent" }],
    ["the app's own page", answer(200), { kind: "absent" }],
    ["no connection", answer(0), { kind: "unreachable" }],
    ["a sleeping server", answer(502), { kind: "unreachable" }],
    ["busy", error(503, "busy", 5), { kind: "wait", seconds: 5 }],
    [
      "no database",
      error(503, "storage_unavailable", 60),
      { kind: "wait", seconds: 60 },
    ],
  ])("%s", (_, given, expected) =>
    expect(readSession(given)).toEqual(expected),
  );
});

describe("requests about training data", () => {
  it.each([
    [error(401, "signed_out"), { kind: "signedOut" }],
    [error(409, "account_mismatch"), { kind: "mismatch" }],
    [error(429, "rate_limited", 1800), { kind: "wait", seconds: 1800 }],
    [error(503, "busy"), { kind: "wait", seconds: 60 }],
    [error(507, "storage_full"), { kind: "failing" }],
    [error(500, "internal_error"), { kind: "failing" }],
    [error(400, "invalid_precondition"), { kind: "broken" }],
    [error(428, "precondition_required"), { kind: "broken" }],
    [answer(0), { kind: "unreachable" }],
    [answer(504), { kind: "unreachable" }],
    // Not this server's words, so not a reason to sign anyone out.
    [answer(401), { kind: "unreachable" }],
    [answer(200), { kind: "unreachable" }],
  ])("reads %j", (given, expected) => {
    expect(readFetch(given)).toEqual(expected);
    expect(readUpload(given)).toEqual(expected);
  });

  it("only believes 204 and 304 from this endpoint", () => {
    const storeId = "s";
    expect(readFetch(answer(204))).toEqual({ kind: "unreachable" });
    expect(readFetch(answer(304))).toEqual({ kind: "unreachable" });
    expect(readFetch(answer(204, null, { storeId }))).toEqual({
      kind: "nothing",
      storeId,
    });
    expect(readFetch(answer(304, null, { storeId }))).toEqual({
      kind: "same",
      storeId,
    });
  });

  it("does not hand on the revision of a 412", () => {
    expect(
      readUpload(answer(412, { error: "revision_mismatch", revision: "57.x" })),
    ).toEqual({ kind: "conflict" });
  });

  it("reads the size limit", () => {
    expect(
      readUpload(answer(413, { error: "body_too_large", maxBytes: 10 })),
    ).toEqual({ kind: "too_large", maxBytes: 10 });
  });
});
