import { NO_LINK, type Pause } from "../sync/link";
import type { SyncView } from "../sync/engine";
import type { Outcome } from "../sync/run";
import { person, workouts } from "../sync/testing/world";
import { ago, eventText, logSummary, signOutText, syncStatus } from "./words";

const NOW = Date.parse("2027-01-10T12:00:00Z");
const MINUTE = 60_000;
const view = (
  change: Partial<SyncView> & { paused?: Pause; outcome?: Outcome } = {},
): SyncView => ({
  dirty: false,
  empty: false,
  fromBefore: false,
  running: false,
  outcome: { kind: "done" },
  ...change,
  link: {
    ...NO_LINK,
    accountId: "ann",
    signedIn: person("ann"),
    lastSyncAt: NOW - 2 * MINUTE,
    paused: change.paused ?? null,
    ...change.link,
  },
});
const say = (change: Parameters<typeof view>[0], online = true) =>
  syncStatus(view(change), online, NOW).text;

it("says where the backup stands", () => {
  expect(say({})).toBe("Backed up 2 min ago");
  expect(say({ dirty: true })).toBe("Waiting to back up");
  expect(say({ dirty: true }, false)).toBe(
    "Waiting to back up, you’re offline",
  );
  expect(say({ dirty: true, outcome: { kind: "unreachable" } })).toBe(
    "Waiting to back up, the server isn’t answering",
  );
  expect(say({ dirty: true, empty: true })).toBe("Nothing to back up yet");
  const paused: Pause = { kind: "account", account: person("bob") };
  expect(say({ paused })).toBe("Needs your attention");
  expect(say({ paused: { kind: "claim", account: person("ann") } })).toBe(
    "Needs your attention",
  );
  expect(say({ dirty: true, outcome: { kind: "elsewhere" } })).toContain(
    "busy in another window",
  );
  // Never "backed up" about something that is not.
  for (const kind of ["failing", "broken", "busy", "more", "done"] as const)
    expect(say({ dirty: true, outcome: { kind } })).not.toMatch(/^Backed up/);
  expect(say({ link: { ...NO_LINK, lastSyncAt: NOW } })).toMatch(/^Signed out/);
});

it("tells how long ago", () => {
  expect(ago(NOW + 5000, NOW)).toBe("just now");
  expect(ago(NOW - 59 * MINUTE, NOW)).toBe("59 min ago");
  expect(ago(NOW - 60 * MINUTE, NOW)).toBe("1 hour ago");
  expect(ago(NOW - 48 * 60 * MINUTE, NOW)).toMatch(/^on 8 Jan/);
});

it("sums a log up", () => {
  expect(logSummary(null)).toBe("Empty");
  expect(logSummary(workouts(0))).toBe("No finished workouts");
  expect(logSummary(workouts(2))).toMatch(/^2 workouts, the latest on /);
});

it("leaves out events it does not know", () => {
  const event = { at: "", by: "admin", passkeyName: null };
  expect(eventText({ ...event, type: "recovery_link_created" })).toBe(
    "A recovery link was made for your account by the admin",
  );
  expect(eventText({ ...event, type: "something_new" })).toBeNull();
});

it("says before signing out who can open the log then", () => {
  const says = (change: Parameters<typeof view>[0], active = false) =>
    signOutText(view(change), active);
  expect(says({})).toBe(
    "Your training stays on this device, and you’ll need a connection and your passkey to open it again.",
  );
  expect(says({ dirty: true }, true)).toMatch(
    /, with the workout in progress, .* They will be when you sign in here again\.$/,
  );
  // Here before, and not touched since: open, as it was.
  const before = { ...NO_LINK, before: "1" };
  const open = says({ fromBefore: true, dirty: true, link: before });
  expect(open).toContain("anyone who uses the device can open it");
  expect(open).not.toContain("passkey");
  // Here before, and added to: closed, all of it.
  const mixed = says({ dirty: true, link: before });
  expect(mixed).toMatch(/also what was here before.*your passkey/);
  expect(mixed).toMatch(/It isn’t backed up yet\.$/);
  const paused: Pause = { kind: "claim", account: person("ann") };
  for (const link of [NO_LINK, before])
    expect(says({ dirty: true, paused, link: { ...link, paused } })).toMatch(
      /isn’t backed up until you sign in here again and choose which log to keep\.$/,
    );
});
