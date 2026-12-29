import { expect, test } from "vitest";
import { applySetup } from "../setup/equipment";
import { defaultProfile } from "../planning/dose";
import type { Draft } from "./model";
import { observe, type Observation } from "./observations";
import {
  keepFinding,
  review,
  unkeepFinding,
  type Finding,
  type FindingKind,
} from "./review";
import { sameFact, shareAnswers } from "./same-fact";

/** "back-squat 3, leg-extension 4" is one day. */
const week = (...days: string[]): Draft => ({
  plan: {
    name: "My split",
    profile: { ...applySetup(defaultProfile(), {}), days: days.length },
    days: days.map((lifts, i) => ({
      id: `d${i + 1}`,
      name: `Day ${i + 1}`,
      slots: lifts.split(", ").map((lift, j) => {
        const [exerciseId, sets = "3"] = lift.split(" ");
        return { id: `d${i + 1}s${j + 1}`, exerciseId, sets: +sets };
      }),
    })),
    reasons: [],
    warnings: [],
  },
  dayId: "d1",
  view: "week",
  filter: "browse",
  query: "",
  scroll: 0,
  shapes: {},
  unknown: {},
  reuseWeights: false,
});

/** Only what tells two facts apart. */
const look = (id: string, dayIds: string[], muscle?: string) =>
  ({ id, dayIds, muscle }) as Observation;
const finding = (kind: FindingKind, dayIds: string[], muscle?: string) =>
  ({ id: kind, kind, dayIds, muscle }) as Finding;

test("the same day and muscle make it the same fact", () => {
  const is = (a: Observation, b: Finding) => expect(sameFact(a, b));
  is(look("time:d1:80:20", ["d1"]), finding("time", ["d1"])).toBe(true);
  is(look("time:d1:80:20", ["d1"]), finding("time", ["d2"])).toBe(false);
  is(look("order:d1:x", ["d1"]), finding("order", ["d1"])).toBe(true);
  is(look("order:d1:x", ["d1"]), finding("time", ["d1"])).toBe(false);
  const day = look("day:d1:chest:12", ["d1"], "chest");
  is(day, finding("crowded", ["d1"], "chest")).toBe(true);
  is(day, finding("crowded", ["d1"], "back")).toBe(false);
  is(day, finding("crowded", ["d2"], "chest")).toBe(false);
  const most = look("most:chest:30:20", [], "chest");
  is(most, finding("ceiling", [], "chest")).toBe(true);
  is(most, finding("ceiling", [], "back")).toBe(false);
});

test("a repeat or a gap on Week says nothing about a change in the review", () => {
  const repeat = look("repeat:d1:x", ["d1"], "chest");
  const gap = look("gap:chest:true", [], "chest");
  const low = look("low:chest:3:8", [], "chest");
  for (const one of [repeat, gap, low])
    for (const kind of ["same-job", "second-day"] as const)
      expect(sameFact(one, finding(kind, one.dayIds, "chest"))).toBe(false);
});

const long = week(
  "barbell-bench-press 6, machine-chest-press 6, push-up 6, lat-pulldown 6, seated-cable-row 6, cable-curl 6, back-squat 6",
  "back-squat, deadlift",
);
const looks = observe(long.plan);
const onWeek = looks.find(({ id }) => id.startsWith("time:d1:"))!;
const inReview = review(long).findings.find(({ kind }) => kind === "time")!;

test("what is put away on Week is kept in the review, and nothing else is", () => {
  const away = new Set([onWeek.id]);
  expect(shareAnswers(long, long, looks, away)).toEqual([inReview.id]);
  const repeat = looks.find(({ id }) => id.startsWith("repeat:"))!;
  expect(shareAnswers(long, long, looks, new Set([repeat.id]))).toBeUndefined();
});

test("what the review keeps or lets go is so on Week too", () => {
  const away = new Set<string>();
  const kept = keepFinding(long, inReview.id);
  expect(shareAnswers(long, kept, looks, away)).toEqual([inReview.id]);
  expect([...away]).toEqual([onWeek.id]);
  const stored = { ...kept, dismissed: [...away] };
  const again = unkeepFinding(stored, inReview.id);
  expect(shareAnswers(stored, again, looks, away)).toEqual([]);
  expect(away.size).toBe(0);
});
