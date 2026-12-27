import {
  change,
  comparisonRuns,
  dateText,
  daysBetween,
  previousPoint,
  setText,
  setsPerMuscle,
  trend,
  whenNext,
  usualMinutes,
} from "./app/data";
import { ticks } from "./app/ExerciseTrend";
import { parseRoute } from "./app/route";
import { createSaver } from "./app/saver";
import type { SaveStatus } from "./app/saver";
import type { LoggedSet, Session, State } from "./model";
import { defaultProfile, generatePlan } from "./planner";
import { finish, fresh, scheduleDeload, start } from "./session";

const tick = () => new Promise((resolve) => setTimeout(resolve));
const named = (blockId: string) => ({ blockId }) as State;
const set = (
  kg: number,
  reps: number,
  extra: Partial<LoggedSet> = {},
): LoggedSet => ({
  kg,
  reps,
  rir: 2,
  ...extra,
});
const session = (
  id: string,
  sets: Session["entries"][number]["sets"],
  extra: Partial<Session> = {},
): Session => ({
  id,
  blockId: "b",
  dayId: "d",
  name: "Upper",
  pass: 1,
  deload: false,
  startedAt: 0,
  finishedAt: 1,
  index: 0,
  restUntil: null,
  feedback: {},
  recovery: {},
  entries: [
    {
      slot: { id: "s", exerciseId: "barbell-bench-press", sets: sets.length },
      target: { kg: 80, reps: 8, rir: 2, sets: sets.length, reason: "" },
      sets,
    },
  ],
  ...extra,
});

describe("saver", () => {
  function setup() {
    const jobs: {
      state: State;
      replace: boolean;
      ok: () => void;
      fail: () => void;
    }[] = [];
    const reports: SaveStatus["kind"][] = [];
    const saver = createSaver(
      (state, replace) =>
        new Promise<void>((ok, no) =>
          jobs.push({ state, replace, ok, fail: () => no(new Error("full")) }),
        ),
      (status) => reports.push(status.kind),
    );
    return { jobs, reports, saver };
  }

  it("never overlaps writes and ends on the newest state", async () => {
    const { jobs, reports, saver } = setup();
    saver.save(named("1"));
    saver.save(named("2"));
    saver.save(named("3"));
    expect(jobs.map((j) => j.state.blockId)).toEqual(["1"]);
    jobs[0].ok();
    await tick();
    expect(jobs.map((j) => j.state.blockId)).toEqual(["1", "3"]);
    expect(reports).toEqual(["saving"]);
    jobs[1].ok();
    await tick();
    expect(reports).toEqual(["saving", "saved"]);
  });

  it("holds a failed state and saves it on retry", async () => {
    const { jobs, reports, saver } = setup();
    saver.save(named("1"));
    jobs[0].fail();
    await tick();
    expect(reports.at(-1)).toBe("failed");
    saver.retry();
    expect(jobs[1].state.blockId).toBe("1");
    jobs[1].ok();
    await tick();
    expect(reports.at(-1)).toBe("saved");
  });

  it("never retries an older state over a newer one", async () => {
    const { jobs, saver } = setup();
    saver.save(named("1"));
    saver.save(named("2"));
    jobs[0].fail();
    await tick();
    expect(jobs.map((j) => j.state.blockId)).toEqual(["1", "2"]);
    jobs[1].ok();
    await tick();
    saver.retry();
    expect(jobs).toHaveLength(2);
  });

  it("keeps permission to replace until a write succeeds", async () => {
    const { jobs, saver } = setup();
    saver.save(named("1"), true);
    jobs[0].fail();
    await tick();
    saver.save(named("2"));
    expect(jobs[1]).toMatchObject({ replace: true, state: { blockId: "2" } });
    jobs[1].ok();
    await tick();
    saver.save(named("3"));
    expect(jobs[2].replace).toBe(false);
  });
});

describe("history figures", () => {
  it("uses both sides for total work but only completed pairs for the top set", () => {
    const row = session("row", [
      set(20, 8, { sides: { left: 11, right: 8 } }),
      set(18, 10),
      set(25, 5, { partial: true }),
    ]);
    row.entries[0].slot.exerciseId = "dumbbell-row";
    const [point] = trend([row], "dumbbell-row");
    expect(point.top.reps).toBe(8);
    expect(setText(point.top, "dumbbell-row")).toContain("11 L / 8 R");
    expect(point.work).toBe(20 * 19 + 18 * 20 + 25 * 5);
  });

  it("uses the heaviest whole set and ignores skips and partial sets", () => {
    const [point] = trend(
      [
        session("a", [
          set(80, 8),
          set(80, 9),
          set(90, 2, { partial: true }),
          "skip",
        ]),
      ],
      "barbell-bench-press",
    );
    expect(point.top).toMatchObject({ kg: 80, reps: 9 });
    expect(point.work).toBe(80 * 17 + 180);
    expect(trend([session("a", ["skip"])], "barbell-bench-press")).toEqual([]);
  });

  it("compares with the last normal workout, never a deload or later one", () => {
    const history = [
      session("a", [set(80, 8)]),
      session("b", [set(50, 8)], { deload: true }),
      session("c", [set(82.5, 7)]),
      session("d", [set(90, 8)]),
    ];
    const before = previousPoint(history, history[2], "barbell-bench-press")!;
    expect(before.session.id).toBe("a");
    expect(change(before.top, history[2].entries[0].sets[0] as LoggedSet)).toBe(
      "+2.5 kg, −1 rep",
    );
  });

  it("draws an axis that contains the data", () => {
    for (const [low, high] of [
      [80, 80],
      [80, 82.5],
      [0, 0],
      [8, 12],
      [1200, 5130],
    ]) {
      const scale = ticks(low, high);
      expect(scale[0]).toBeLessThanOrEqual(low);
      expect(scale.at(-1)).toBeGreaterThanOrEqual(high);
      expect(scale.at(-1)).toBeGreaterThan(scale[0]);
      expect(scale.length).toBeLessThanOrEqual(6);
    }
  });
});

describe("queue preview", () => {
  const opened = fresh(generatePlan(defaultProfile()), 1);

  it("previews a finished day one pass ahead and nothing past the block", () => {
    const day = opened.plan.days[0];
    expect(whenNext(opened, day)?.pass).toBe(1);
    const after = finish(start(opened, 2), 3);
    expect(whenNext(after, day)?.pass).toBe(2);
    const ending = scheduleDeload(scheduleDeload(after, "next"), "skip");
    expect(whenNext(ending, day)).toBeNull();
  });

  it("counts every planned set once", () => {
    const total = [...setsPerMuscle(opened.plan.days).values()].reduce(
      (a, b) => a + b,
      0,
    );
    expect(total).toBe(
      opened.plan.days.flatMap((d) => d.slots).reduce((n, s) => n + s.sets, 0),
    );
  });
});

it("reads routes with encoded ids and survives a malformed one", () => {
  expect(parseRoute("#/session/block-1%3A2%3Aa")).toEqual({
    page: "session",
    id: "block-1:2:a",
  });
  expect(parseRoute("")).toEqual({ page: "today", id: "" });
  expect(parseRoute("#/session/%E0%A4%A")).toEqual({ page: "session", id: "" });
});

it("measures gaps in calendar days", () => {
  const late = new Date(2026, 2, 1, 23, 50).getTime();
  expect(daysBetween(late, new Date(2026, 2, 2, 0, 10).getTime())).toBe(1);
});

describe("observed session time", () => {
  const timed = (n: number) =>
    session(String(n), [set(60, 10), set(60, 10)], { finishedAt: n * 60_000 });
  const day = { id: "d", name: "Upper", slots: [timed(40).entries[0].slot] };
  it("requires three comparable complete days and takes a recent median", () => {
    const two = [timed(36), timed(38)];
    expect(usualMinutes(day, two)).toBeNull();
    expect(usualMinutes(day, [...two, timed(37), timed(39)])).toEqual({
      minutes: 38,
      samples: 4,
    });
    expect(
      usualMinutes(day, [timed(144), ...two, timed(37), timed(39), timed(40)]),
    ).toEqual({ minutes: 38, samples: 5 });
    expect(usualMinutes(day, [...two, timed(82)])).toBeNull();
  });
  it("omits changed work, deloads and incomplete sessions", () => {
    const times = [
      timed(36),
      timed(38),
      { ...timed(35), deload: true },
      { ...timed(35), finishedAt: null },
      timed(37),
      timed(38),
      timed(37),
    ];
    times[4].entries[0].sets[0] = "skip";
    times[5].entries[0].slot.exerciseId = "cable-curl";
    times[6].entries[0].sets[0] = { ...set(10, 8), partial: true };
    expect(usualMinutes(day, times)).toBeNull();
  });
});

it("starts new comparisons for reordered curls and pulls but keeps bench history", () => {
  const days = [
    ["cable-curl", "barbell-bench-press", "lat-pulldown"],
    ["barbell-bench-press", "lat-pulldown", "cable-curl"],
  ];
  const history = [0, 1, 1, 0].map((order, i) => {
    const row = session(String(i), [set(30, 10)]);
    row.entries = days[order].map((exerciseId) => ({
      ...row.entries[0],
      slot: { id: exerciseId, exerciseId, sets: 1 },
    }));
    return row;
  });
  for (const id of days[0]) {
    const runs = comparisonRuns(trend(history, id), id);
    expect(runs.map((r) => r.length)).toEqual(
      id === "barbell-bench-press" ? [4] : [1, 2, 1],
    );
  }
});

it("follows live timezone changes in dateText", () => {
  const prevTz = process.env.TZ;
  const moment = Date.UTC(2026, 5, 15, 20);
  try {
    process.env.TZ = "Europe/London";
    const london = dateText(moment, true);
    expect(london).toContain("Monday 15 June");

    process.env.TZ = "Asia/Kolkata";
    const kolkata = dateText(moment, true);
    expect(kolkata).toContain("Tuesday 16 June");
  } finally {
    if (prevTz === undefined) delete process.env.TZ;
    else process.env.TZ = prevTz;
  }
});

it("returns empty or undefined for unknown exercise ids with no matching sets", () => {
  const row = session("s1", [set(60, 8)]);
  expect(trend([row], "not-in-library")).toEqual([]);
  expect(previousPoint([row], row, "not-in-library")).toBeUndefined();
});
