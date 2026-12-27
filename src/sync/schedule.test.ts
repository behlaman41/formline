import {
  afterRun,
  BETWEEN_UPLOADS,
  NEW_SCHEDULE,
  QUIET,
  request,
  type Schedule,
} from "./schedule";

const NOW = 1_000_000_000;
const MINUTE = 60_000;
const save = (schedule: Schedule, now: number, lastUpload: number | null) =>
  request(schedule, "save", now, lastUpload, true).dueAt! - now;

it("waits until nothing was saved for 30 seconds", () => {
  expect(save(NEW_SCHEDULE, NOW, null)).toBe(QUIET);
  const first = request(NEW_SCHEDULE, "save", NOW, null, true);
  expect(request(first, "save", NOW + 20_000, null, true).dueAt).toBe(
    NOW + 20_000 + QUIET,
  );
});

it("leaves two minutes between uploads", () => {
  expect(save(NEW_SCHEDULE, NOW, NOW - 10_000)).toBe(BETWEEN_UPLOADS - 10_000);
  // Even if the clock was set back since the last one.
  expect(save(NEW_SCHEDULE, NOW, NOW + 1e9)).toBe(BETWEEN_UPLOADS);
  const visible = (dirty: boolean) =>
    request(NEW_SCHEDULE, "visible", NOW, NOW - 10_000, dirty).dueAt! - NOW;
  expect(visible(true)).toBe(BETWEEN_UPLOADS - 10_000);
  expect(visible(false)).toBe(0);
});

it("runs at once at launch, back online and after a workout", () => {
  expect(request(NEW_SCHEDULE, "now", NOW, NOW - 1, true).dueAt).toBe(NOW);
});

it("backs off from a minute to an hour, and starts over at launch", () => {
  let schedule = NEW_SCHEDULE;
  const waits = Array.from({ length: 9 }, () => {
    schedule = afterRun(schedule, { kind: "unreachable" }, NOW, 0);
    return (schedule.dueAt! - NOW) / MINUTE;
  });
  expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60]);
  // Saving does not hurry it, being back online does.
  expect(request(schedule, "save", NOW, null, true).dueAt).toBe(
    NOW + 60 * MINUTE,
  );
  expect(request(schedule, "now", NOW, null, true).dueAt).toBe(NOW);
  schedule = afterRun(schedule, { kind: "done" }, NOW, 0);
  expect(schedule).toEqual(NEW_SCHEDULE);
});

it("never starts before Retry-After, whoever asks", () => {
  const schedule = afterRun(
    NEW_SCHEDULE,
    { kind: "wait", seconds: 600 },
    NOW,
    0.5,
  );
  const until = NOW + 603_000;
  expect(schedule.dueAt).toBe(until);
  for (const cause of ["now", "visible", "save"] as const)
    expect(request(schedule, cause, NOW, null, true).dueAt).toBe(until);
  expect(request(schedule, "now", until + 5, null, true).dueAt).toBe(until + 5);
});

it("stops after a mistake of the app", () => {
  const schedule = afterRun(NEW_SCHEDULE, { kind: "broken" }, NOW, 0);
  expect(request(schedule, "now", NOW, null, true).dueAt).toBeNull();
});
