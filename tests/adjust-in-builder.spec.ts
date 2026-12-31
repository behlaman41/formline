import type { Page } from "@playwright/test";
import type { App } from "./support/app";
import { BuilderScreen, UPPER } from "./support/builder";
import { expect, test } from "./support/test";

/**
 * Adjust in builder: the week on Review, as a builder draft. Back returns to
 * the same Review, a draft in progress is only replaced after a yes, and a
 * muscle the builder counts differently is named before anything opens.
 */
const stored = (page: Page) =>
  page.evaluate(() => localStorage.getItem("formline-builder:device"));
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const choices = (app: App) =>
  app.page.getByRole("group", { name: "Choose a split" }).getByRole("radio");
const adjust = (app: App) => app.button("Adjust in builder");
const countDialog = (app: App) => app.sheet("Adjust in builder?");

/** A personalized split on Review, with its second week chosen. */
async function secondWeek(app: App, open = true) {
  const { setup, editor } = app;
  if (open) await app.open();
  await setup.suggest();
  await app.button("1–3 years").click();
  await app.button("Most weeks").click();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await setup.build();
  await expect(choices(app).first()).toBeChecked();
  await choices(app).nth(1).locator("..").click();
  await expect(choices(app).nth(1)).toBeChecked();
  const days = await editor.dayNames();
  const volume = await app.button(/^Edit volume/).innerText();
  return { days, volume };
}

/** Taps Adjust in builder, and says yes to any totals it names. */
async function openIn(app: App, builder: BuilderScreen) {
  await builder.tap(adjust(app));
  const dialog = countDialog(app);
  await expect(
    dialog
      .or(app.page.getByRole("region", { name: "Days" }))
      .or(app.sheet("Replace your draft?"))
      .first(),
  ).toBeVisible();
  if (await dialog.isVisible())
    await builder.tap(
      dialog.getByRole("button", { name: "Adjust in builder" }),
    );
}

/** The builder's week, its days in order, as "1 Push 20 sets ~58 min". */
async function expectDays(app: App, names: string[]) {
  const days = app.page
    .getByRole("region", { name: "Days" })
    .getByRole("button", { name: /^\d+ / });
  await expect(days).toHaveCount(names.length);
  for (const [i, name] of names.entries())
    await expect(days.nth(i)).toHaveAccessibleName(
      new RegExp(`^${i + 1} ${escape(name)} \\d+ sets?\\b`),
    );
}

async function expectSameReview(
  app: App,
  { days, volume }: { days: string[]; volume: string },
) {
  await expect(app.page.getByRole("dialog")).toHaveCount(0);
  await expect(choices(app).nth(1)).toBeChecked();
  await expect(choices(app).first()).not.toBeChecked();
  expect(await app.editor.dayNames()).toEqual(days);
  await expect(app.button(/^Edit volume/)).toHaveText(volume);
}

test("the chosen week opens in the builder, and Back returns to the same Review", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  const review = await secondWeek(app);
  await openIn(app, builder);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expectDays(app, review.days);
  await builder.kept();

  // Back closes the week first, as it does for every split that opens there,
  // then leaves the builder.
  await page.goBack();
  await expect(app.heading(review.days[0])).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expectSameReview(app, review);
  // The answers are the ones given.
  await app.button(/^(Back|Equipment)$/).click();
  await app.button(/^(Back|Time)$/).click();
  await app.button(/^(Back|Priorities)$/).click();
  // "Back" is also a muscle on this step.
  await page.getByRole("button", { name: "Goal", exact: true }).click();
  await expect(app.heading("Choose your goal")).toBeVisible();
  await expect(app.button("1–3 years")).toHaveAttribute("aria-pressed", "true");
  await expect(app.button("Most weeks")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a draft in progress is named, kept on Keep draft and replaced only on Replace draft", async ({
  app,
}) => {
  const { page, setup } = app;
  const builder = new BuilderScreen(app);
  await app.open();
  await builder.open(4);
  await builder.pick(UPPER.slice(0, 1));
  await builder.kept();
  await builder.back.click();
  await expect(setup.asks).toBeVisible();
  const before = await stored(page);
  expect(before).toContain("barbell-bench-press");

  const review = await secondWeek(app, false);

  const replace = app.sheet("Replace your draft?");
  await openIn(app, builder);
  await expect(replace).toContainText("4 days and 1 exercise");
  await builder.tap(replace.getByRole("button", { name: "Keep draft" }));
  await expectSameReview(app, review);
  expect(await stored(page)).toBe(before);

  await openIn(app, builder);
  await builder.tap(replace.getByRole("button", { name: "Replace draft" }));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expectDays(app, review.days);
  await builder.kept();
  expect(await stored(page)).not.toBe(before);
});

test("a muscle the builder counts differently is named before it opens", async ({
  app,
}) => {
  const { page } = app;
  const builder = new BuilderScreen(app);
  await secondWeek(app);
  await builder.tap(adjust(app));
  const dialog = countDialog(app);
  await expect(dialog).toBeVisible();
  // "chest 10 → 12 sets": the muscle, the count on Review and the builder's.
  await expect(dialog).toContainText(
    /The exercises stay the same\. .*: [a-z ]+ \d+ → \d+ sets?\b/,
  );
  await builder.tap(dialog.getByRole("button", { name: "Cancel" }));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await stored(page)).toBeNull();
});

test("clearing how long someone has lifted clears what followed it", async ({
  app,
}) => {
  const { setup } = app;
  await app.open();
  await setup.suggest();
  await app.button("3+ years").click();
  await app.button("Most weeks").click();
  await app.button("Confident").click();
  // The same answer again takes it back, and the follow-ups with it.
  await app.button("3+ years").click();
  await expect(app.button("Most weeks")).toHaveCount(0);
  await app.button("1–3 years").click();
  await expect(app.button("Most weeks")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(app.button("Confident")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
