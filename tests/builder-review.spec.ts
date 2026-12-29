// What a review of the builder found on its sheets: ways back, what stops a
// save, names, and a second window that changes the split under an open sheet.
import type { BrowserContext, Page } from "@playwright/test";
import type { Profile } from "../src/model";
import { fresh } from "../src/session";
import { handPlan } from "../src/simulation/driver";
import { exportData } from "../src/storage";
import { App } from "./support/app";
import { BuilderScreen } from "./support/builder";
import { expect, test } from "./support/test";

type Days = Record<string, [id: string, sets: number][]>;

/** A copy of this week in the builder, on its Week screen. */
async function weekOf(
  app: App,
  days: Days,
  profile: Partial<Profile> = {},
): Promise<BuilderScreen> {
  await app.open();
  await app.chooseBackup({
    name: "plan.json",
    content: exportData(fresh(handPlan(days, profile), 1000)),
  });
  await expect(app.button(/^Start /)).toBeVisible();
  const builder = new BuilderScreen(app);
  await builder.askForPlan();
  await builder.tap(builder.start);
  await builder.tap(app.sheet("How many days?").getByText("Copy current plan"));
  await expect(builder.save).toBeVisible();
  await builder.kept();
  return builder;
}
/** The same draft in a second window. */
async function second(context: BrowserContext, app: App) {
  const other = new BuilderScreen(new App(await context.newPage(), app.url));
  await other.page.goto(`${app.url}#/build`);
  return other;
}
const dialogs = (page: Page) => page.getByRole("dialog");
const toDay = (app: App) => app.button(/^(Back to )?Day \d$/);
/** Keeps a name that no library lift has, on this day. */
async function keepUnknown(builder: BuilderScreen, day: string, name: string) {
  const { app } = builder;
  await builder.tap(builder.weekDay(day));
  await builder.tap(builder.toLifts);
  await builder.find(name);
  await builder.tap(app.button(new RegExp(`^Keep ‘${name}’ in draft`)));
  await builder.tap(app.button("Close search"));
  await builder.tap(builder.week);
  await expect(builder.save).toBeVisible();
}

test.describe("a lift opened from Worth checking", () => {
  for (const [kind, action, title] of [
    ["a lift", "Adjust this lift: Day A", "Back Squat"],
    ["a lift without a match", "Choose a lift: Day B", "Zercher sled"],
  ] as const)
    test(`${kind} leads back to the list, and Close leaves both`, async ({
      app,
    }) => {
      const { page } = app;
      const builder = await weekOf(app, {
        A: [["back-squat", 8]],
        B: [["leg-press", 3]],
      });
      await keepUnknown(builder, "Day B", "Zercher sled");
      const more = app.button(/more to check$/);
      const list = app.sheet("Worth checking");
      const lift = page.getByRole("dialog", { name: title, exact: true });
      const open = async () => {
        await builder.tap(list.getByRole("button", { name: action }));
        await expect(lift).toBeVisible();
        await expect(dialogs(page)).toHaveCount(1);
      };
      const listed = async () => {
        await expect(list).toBeVisible();
        await expect(lift).toHaveCount(0);
        await expect(list.getByRole("heading", { level: 2 })).toBeFocused();
      };

      await builder.tap(more);
      await open();
      await builder.tap(
        lift.getByRole("button", { name: "Back", exact: true }),
      );
      await listed();
      await open();
      await page.goBack();
      await listed();
      await open();
      await page.keyboard.press("Escape");
      await listed();

      // Close leaves the list as well, for the control that opened it.
      await open();
      await builder.tap(
        lift.getByRole("button", { name: "Close", exact: true }),
      );
      await expect(dialogs(page)).toHaveCount(0);
      await expect(more).toBeFocused();
      await expect(builder.save).toBeVisible();
      // No step of a sheet is left, so the next Back leaves the builder.
      await builder.kept();
      await page.goBack();
      await expect(page).toHaveURL(/#\/plan$/);
      await expect(app.button("New plan")).toBeVisible();
    });
});
