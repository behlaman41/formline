import type { Page } from "@playwright/test";
import type { App } from "./support/app";
import { BuilderScreen, LOWER } from "./support/builder";
import { expect, test } from "./support/test";

const [SQUAT, RDL, EXTENSION, CURL, CALF] = LOWER;

/** A day with the lower lifts, on its own screen. */
async function lowerDay(app: App) {
  const builder = new BuilderScreen(app);
  // A change stays recent, however slow the machine. Timers run as always.
  await app.page.clock.setFixedTime(Date.now());
  await app.open();
  await builder.open(2);
  await builder.shape("Lower");
  await builder.pick(LOWER);
  await builder.tap(builder.toDay);
  await builder.expectLifts(LOWER);
  return builder;
}
async function remove(builder: BuilderScreen, name: string) {
  const sheet = await builder.edit(name);
  await builder.tap(sheet.getByRole("button", { name: "Remove", exact: true }));
  await expect(sheet).toBeHidden();
  await expect(builder.page.getByText(`${name} removed`)).toBeVisible();
}
async function search(builder: BuilderScreen, names: string[]) {
  for (const name of names) {
    await builder.find(name);
    await builder.pick([name]);
  }
}

/** Collects what the lines about a change said in any frame, and lines kept
    for a lift that is gone, until it is stopped. */
async function watchLines(page: Page) {
  const watch = await page.evaluateHandle(() => {
    const seen = new Set<string>();
    let running = true;
    const look = () => {
      if (!running) return;
      for (const line of document.querySelectorAll<HTMLElement>(
        ".bd-day [data-status]",
      ))
        if (line.innerText.trim()) seen.add(line.innerText.trim());
      if (document.querySelector(".bd-gone")) seen.add("a line for a lift");
      requestAnimationFrame(look);
    };
    look();
    return {
      stop: () => {
        running = false;
        return [...seen];
      },
    };
  });
  return () => watch.evaluate((watch) => watch.stop());
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test(`lifts added since end what was said of a removed one, at ${viewport.width} px`, async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize(viewport);
    const builder = await lowerDay(app);
    await builder.tap(builder.day(2));
    await builder.copyFrom("Lower");
    await builder.tap(app.button(/^Rename /));
    await builder.tap(
      app.sheet("Name this day").getByRole("button", { name: "Pull" }),
    );
    await expect(app.heading("Pull")).toBeVisible();
    for (const name of [RDL, CURL, SQUAT]) await remove(builder, name);

    await builder.tap(builder.toLifts);
    const added = ["Face Pull", "Cable Curl", "Hammer Curl"];
    await search(builder, added);
    const seen = await watchLines(page);
    await builder.tap(builder.toDay);
    await builder.expectLifts([EXTENSION, CALF, ...added]);
    await expect(app.button("Undo")).toHaveCount(0);
    expect(await seen()).toEqual([]);

    // Nor does it come back by way of another day.
    await builder.tap(builder.day(1));
    await builder.expectLifts(LOWER);
    await builder.tap(builder.day(2));
    await builder.expectLifts([EXTENSION, CALF, ...added]);
    await expect(page.getByText(/ removed$/)).toHaveCount(0);
  });

test("a lift that stayed says nothing of a change that was overtaken", async ({
  app,
}) => {
  const builder = await lowerDay(app);
  await builder.addSet(RDL);
  await expect(app.button("Undo")).toBeVisible();
  await builder.tap(builder.toLifts);
  await search(builder, ["Face Pull"]);
  const seen = await watchLines(app.page);
  await builder.tap(builder.toDay);
  await builder.expectLifts([...LOWER, "Face Pull"]);
  await expect(builder.row(RDL)).toContainText("4 ×");
  expect(await seen()).toEqual([]);
});

test("an Undo that still works is there on the way back, and undoes", async ({
  app,
}) => {
  const builder = await lowerDay(app);
  const undo = app.button("Undo");
  await builder.tap(builder.day(2));
  await builder.copyFrom("Lower");
  await builder.tap(builder.day(1));
  await remove(builder, RDL);

  // Another screen, and a lift that was picked there and taken back.
  await builder.tap(builder.toLifts);
  await search(builder, ["Face Pull"]);
  await builder.tap(builder.row("Face Pull"));
  await expect(builder.row("Face Pull")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await builder.tap(builder.toDay);
  await expect(undo).toBeVisible();

  // Another day, which changes meanwhile.
  await builder.tap(builder.day(2));
  await builder.tap(builder.toLifts);
  await search(builder, ["Face Pull"]);
  await builder.tap(builder.toDay);
  await builder.expectLifts([...LOWER, "Face Pull"]);
  await builder.tap(builder.day(1));
  await expect(builder.lifts.locator("[data-item]")).toHaveCount(
    LOWER.length - 1,
  );
  // In the place the lift had, right after the first one.
  await expect(builder.lifts.getByRole("listitem").nth(1)).toHaveText(
    new RegExp(`${RDL} removed.*Undo`),
  );
  await builder.tap(undo);
  await builder.expectLifts(LOWER);
  await expect(builder.row(RDL)).toBeFocused();
  await expect(undo).toHaveCount(0);
});
