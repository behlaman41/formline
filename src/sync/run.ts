import type {
  Failure,
  FetchAnswer,
  SessionAnswer,
  UploadAnswer,
} from "./answers";
import { documentOf, readDocument, sameJson, uploadBytes } from "./document";
import {
  type AskReason,
  isDirty,
  isEmpty,
  type Link,
  type Records,
  type Refusal,
  type Remote,
  type Write,
} from "./link";

/*
 * One run of docs/ACCOUNTS.md, as a pure state machine. `startRun` gives the
 * first action. Whoever drives it does that, and hands what came of it to
 * `nextStep`, until the action is to rest.
 *
 * It knows nothing about IndexedDB, fetch or timers. Everything it decides is
 * checked again by `applyWrite`, inside the transaction that writes it.
 */

/** What is stored on this device at one moment. */
export interface Device extends Pick<Records, "log" | "link"> {
  /** Which build of the app this is. */
  build: string;
  /** An open editor, a workout on screen or an unfinished save. */
  busy: boolean;
}

export type Outcome =
  /** Local data and the account agree, or there is nothing to back up. */
  | { kind: "done" }
  /** Backed up, but something was saved meanwhile. */
  | { kind: "more" }
  /** Not linked or not signed in. */
  | { kind: "off" }
  /** Waits for the person. */
  | { kind: "paused" }
  /** The account has something newer. It is fetched once nothing is in use. */
  | { kind: "busy" }
  /** Another window has been syncing for so long that this one gave up. */
  | { kind: "elsewhere" }
  /** The log on this device cannot be read. */
  | { kind: "unreadable" }
  | Exclude<Failure, { kind: "mismatch" }>;

export type Action =
  | { type: "read" }
  | { type: "session" }
  | { type: "fetch"; accountId: string; base: string | null }
  | {
      type: "upload";
      accountId: string;
      document: unknown;
      base: string | null;
      /** The person decided to replace `base`, whatever is in it. */
      replaces: boolean;
    }
  | { type: "write"; write: Write }
  | { type: "rest"; outcome: Outcome };

export type Event =
  /** Null if the stored log cannot be read. */
  | { type: "read"; device: Device | null; now: number }
  | { type: "session"; answer: SessionAnswer }
  | { type: "fetched"; answer: FetchAnswer; now: number }
  | { type: "uploaded"; answer: UploadAnswer; now: number }
  | {
      type: "wrote";
      result:
        { ok: true; dirty: boolean } | { ok: false; why: Refusal | "busy" };
    };

/** What a write is followed by once it succeeded. */
type Then =
  | { do: "restart" }
  | { do: "rest"; outcome: Outcome }
  | { do: "upload"; base: string | null }
  | { do: "send"; base: string | null; document: unknown };

export interface Run {
  waitingFor: Event["type"];
  device: Device | null;
  /** Whether the session was checked in this run. */
  checked: boolean;
  /** Starts over after a conflict. Bounded, so a run always ends. */
  restarts: number;
  now: number;
  then: Then | null;
}

type Step = [Run, Action];

const MAX_RESTARTS = 5;

export const startRun = (now: number): Step => [
  {
    waitingFor: "read",
    device: null,
    checked: false,
    restarts: 0,
    now,
    then: null,
  },
  { type: "read" },
];

const rest = (run: Run, outcome: Outcome): Step => [
  run,
  { type: "rest", outcome },
];

function write(run: Run, change: Write, then: Then): Step {
  return [
    { ...run, waitingFor: "wrote", then },
    { type: "write", write: change },
  ];
}

/** Reads everything again. Nothing decided before counts. */
function restart(run: Run, checked = run.checked): Step {
  if (run.restarts >= MAX_RESTARTS) return rest(run, { kind: "failing" });
  return [
    {
      ...run,
      waitingFor: "read",
      device: null,
      then: null,
      checked,
      restarts: run.restarts + 1,
    },
    { type: "read" },
  ];
}

function fetchLatest(run: Run, { link, log }: Device): Step {
  return [
    { ...run, waitingFor: "fetched" },
    {
      type: "fetch",
      accountId: link.accountId!,
      base: log ? link.baseRevision : null,
    },
  ];
}

/** Notes the document first, so an upload that gets no answer is recognized. */
function upload(run: Run, base: string | null): Step {
  const { link, log } = run.device!;
  const document = documentOf(log!.state);
  return write(
    run,
    { type: "sending", accountId: link.accountId!, document },
    { do: "send", base, document },
  );
}

function fail(run: Run, failure: Failure): Step {
  if (failure.kind === "signedOut")
    return write(
      run,
      { type: "signedOut", byServer: true },
      { do: "rest", outcome: failure },
    );
  // The session is checked again. If it is someone else's, that is where it
  // becomes a question.
  if (failure.kind === "mismatch") return restart(run, false);
  return rest(run, failure);
}

export function nextStep(run: Run, event: Event): Step {
  if (event.type !== run.waitingFor)
    throw new Error(`Expected ${run.waitingFor}, not ${event.type}`);
  if ("now" in event) run = { ...run, now: event.now };
  switch (event.type) {
    case "read":
      return afterRead(run, event.device);
    case "session":
      return afterSession(run, event.answer);
    case "fetched":
      return afterFetch(run, event.answer);
    case "uploaded":
      return afterUpload(run, event.answer);
    case "wrote":
      return afterWrite(run, event.result);
  }
}

function afterRead(run: Run, device: Device | null): Step {
  if (!device) return rest(run, { kind: "unreadable" });
  run = { ...run, device };
  const { link, log } = device;
  if (!link.accountId || !link.signedIn) return rest(run, { kind: "off" });
  if (link.paused) {
    const { paused } = link;
    // From before the log of someone else was put away without asking.
    if (paused.kind === "account")
      return write(
        run,
        { type: "signedIn", account: paused.account, now: run.now },
        { do: "restart" },
      );
    // Both end by themselves: with another version of the app, or less data.
    const over =
      (paused.kind === "update_needed" && paused.build !== device.build) ||
      (paused.kind === "too_large" &&
        (!log || uploadBytes(documentOf(log.state)) <= paused.maxBytes));
    if (!over) return rest(run, { kind: "paused" });
    return write(run, { type: "resume", kind: paused.kind }, { do: "restart" });
  }
  if (run.checked) return fetchLatest(run, device);
  return [{ ...run, waitingFor: "session" }, { type: "session" }];
}

function afterSession(run: Run, answer: SessionAnswer): Step {
  if (answer.kind !== "session") return fail(run, answer);
  const device = run.device!;
  const { account } = answer.info;
  if (account.id !== device.link.accountId)
    return write(
      run,
      { type: "signedIn", account, now: run.now },
      { do: "restart" },
    );
  return fetchLatest({ ...run, checked: true }, device);
}

function afterFetch(run: Run, answer: FetchAnswer): Step {
  const device = run.device!;
  const { link, log } = device;
  const accountId = link.accountId!;
  const { now } = run;

  switch (answer.kind) {
    case "same":
      return write(
        run,
        {
          type: "checked",
          accountId,
          from: link.baseRevision,
          storeId: answer.storeId,
          now,
        },
        isDirty(device)
          ? { do: "upload", base: link.baseRevision }
          : { do: "rest", outcome: { kind: "done" } },
      );

    case "nothing":
      if (isEmpty(device)) return rest(run, { kind: "done" });
      // It was here before anyone signed in, so it may be someone else's.
      if (link.unclaimed)
        return write(
          run,
          {
            type: "pause",
            accountId,
            pause: { kind: "claim", account: link.signedIn! },
          },
          { do: "rest", outcome: { kind: "paused" } },
        );
      return upload(run, null);

    case "document":
      if (answer.accountId !== accountId) return restart(run, false);
      return compare(run, answer);

    default:
      return fail(run, answer);
  }
}

/** The lines of the contract's table for `200`, in order. */
function compare(
  run: Run,
  { remote, baseStatus, baseReplaced }: FetchAnswer & { kind: "document" },
): Step {
  const device = run.device!;
  const { link, log, build, busy } = device;
  const accountId = link.accountId!;
  const saveId = log?.saveId ?? null;
  const { now } = run;

  const state = readDocument(remote.data);
  if (!state)
    return write(
      run,
      { type: "pause", accountId, pause: { kind: "update_needed", build } },
      { do: "rest", outcome: { kind: "paused" } },
    );

  if (log && sameJson(documentOf(log.state), remote.data))
    return write(
      run,
      {
        type: "base",
        accountId,
        from: link.baseRevision,
        base: remote,
        cleanSaveId: saveId,
        now,
        uploaded: false,
      },
      { do: "rest", outcome: { kind: "done" } },
    );

  const adopt = (): Step =>
    busy
      ? rest(run, { kind: "busy" })
      : write(
          run,
          {
            type: "adopt",
            accountId,
            saveId,
            remote,
            state,
            dropped: baseReplaced,
            now,
          },
          { do: "rest", outcome: { kind: "done" } },
        );
  // There is nothing to ask about on an empty device, and only there.
  if (log === null) return adopt();

  const sameStore = link.storeId === remote.storeId;
  // Before the first answer from any store there is nothing to differ from.
  if (
    link.sent !== null &&
    (sameStore || link.storeId === null) &&
    sameJson(link.sent, remote.data)
  )
    return write(
      run,
      {
        type: "base",
        accountId,
        from: link.baseRevision,
        base: remote,
        cleanSaveId: null,
        now,
        uploaded: false,
      },
      { do: "upload", base: remote.revision },
    );

  if (
    !isDirty(device) &&
    sameStore &&
    baseStatus === "ancestor" &&
    link.baseUpdatedAt !== null &&
    Date.parse(remote.updatedAt) >= Date.parse(link.baseUpdatedAt)
  )
    return adopt();

  return write(
    run,
    {
      type: "pause",
      accountId,
      pause: { kind: "ask", reason: whyAsk(link, remote, baseStatus), remote },
    },
    { do: "rest", outcome: { kind: "paused" } },
  );
}

function whyAsk(link: Link, remote: Remote, baseStatus: string): AskReason {
  if (link.baseRevision === null) return "first";
  if (link.storeId !== remote.storeId) return "restored";
  // The same data as ever, but it no longer knows a revision that old.
  return baseStatus === "unknown" ? "unknown" : "both";
}

function afterUpload(run: Run, answer: UploadAnswer): Step {
  const { link, log } = run.device!;
  const accountId = link.accountId!;
  switch (answer.kind) {
    case "stored":
      if (answer.accountId !== accountId) return restart(run, false);
      return write(
        run,
        {
          type: "base",
          accountId,
          from: link.baseRevision,
          base: answer.base,
          cleanSaveId: log!.saveId,
          now: run.now,
          uploaded: true,
        },
        { do: "rest", outcome: { kind: "done" } },
      );
    case "conflict":
      // Back to fetching. The revision in the answer is never used.
      return restart(run);
    case "too_large":
      return write(
        run,
        {
          type: "pause",
          accountId,
          pause: { kind: "too_large", maxBytes: answer.maxBytes },
        },
        { do: "rest", outcome: { kind: "paused" } },
      );
    default:
      return fail(run, answer);
  }
}

function afterWrite(
  run: Run,
  result: (Event & { type: "wrote" })["result"],
): Step {
  if (!result.ok)
    return result.why === "changed"
      ? restart(run)
      : rest(run, { kind: "busy" });
  const then = run.then!;
  switch (then.do) {
    case "restart":
      return restart(run);
    case "upload":
      return upload(run, then.base);
    case "send":
      return [
        { ...run, waitingFor: "uploaded", then: null },
        {
          type: "upload",
          accountId: run.device!.link.accountId!,
          document: then.document,
          base: then.base,
          replaces:
            then.base !== null && run.device!.link.replacing === then.base,
        },
      ];
    case "rest":
      return rest(
        run,
        then.outcome.kind === "done" && result.dirty
          ? { kind: "more" }
          : then.outcome,
      );
  }
}
