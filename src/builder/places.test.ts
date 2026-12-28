import { beforeEach, expect, it, vi } from "vitest";
import { createDraft, finalPlan, addLift, openDay } from "./model";

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});

const places = {
  shortlist: "Push",
  muscle: "chest",
  scroll: 12,
  muscleScroll: 34,
  searchScroll: 56,
  dayScroll: 78,
  weekScroll: 90,
};
/** What a newly opened app makes of a draft with these fields. */
async function reopened(fields: object) {
  const draft = { ...createDraft(2, null), ...fields };
  kept.set(
    "formline-builder:a",
    JSON.stringify({ version: 1, base: null, draft }),
  );
  vi.resetModules();
  const shelf = (await import("./storage")).shelfOf("a");
  if (shelf.kind !== "draft") throw new Error(shelf.kind);
  return shelf.draft;
}

it("opens every list where it was left", async () => {
  expect(await reopened(places)).toMatchObject(places);
  expect(await reopened({ weekScroll: 0 })).toMatchObject({ weekScroll: 0 });
});

it("keeps how Week was left, if it can be read", async () => {
  const week = { dismissed: ["day:a", "chest"], alsoOpen: false };
  expect(await reopened(week)).toMatchObject(week);
  for (const bad of [null, "chest", [1], {}]) {
    const draft = await reopened({ dismissed: bad, alsoOpen: bad });
    expect(draft).not.toHaveProperty("dismissed");
    expect(draft).not.toHaveProperty("alsoOpen");
  }
});

it.each([-1, null, "90", {}])("has no place at %j", async (bad) => {
  const draft = await reopened({
    scroll: bad,
    muscleScroll: bad,
    searchScroll: bad,
    dayScroll: bad,
    weekScroll: bad,
    shortlist: bad,
  });
  expect(draft.scroll).toBe(0);
  for (const key of Object.keys(places))
    if (key !== "scroll") expect(draft).not.toHaveProperty(key);
});

it("drops a place with the day or the muscle it was for", async () => {
  const draft = await reopened({ ...places, dayId: "x", muscle: "x" });
  expect(draft).not.toHaveProperty("dayScroll");
  expect(draft).not.toHaveProperty("muscleScroll");
  expect(draft).toMatchObject({ scroll: 12, weekScroll: 90 });
});

it("keeps them all out of the plan", () => {
  let draft = { ...createDraft(2, null), ...places } as ReturnType<
    typeof createDraft
  >;
  for (const { id } of draft.plan.days)
    draft = addLift(openDay(draft, id), "back-squat");
  expect(JSON.stringify(finalPlan(draft))).not.toMatch(/scroll|shortlist/i);
});
