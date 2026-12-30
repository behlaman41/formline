import type { Locator, Page } from "@playwright/test";
import { finish, fresh, start } from "../src/session";
import { defaultProfile } from "../src/planner";
import { exportData } from "../src/storage";
import { expect, test } from "./support/test";

/** Lists and rows that poke out of the screen or of their own box. */
const spills = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".nt-body, .nt-list, .nt-list *, .nt-rows")]
      .filter((node) => {
        const box = node.getBoundingClientRect();
        return (
          box.width > 0 &&
          (box.left < 0 ||
            box.right > innerWidth + 0.5 ||
            (getComputedStyle(node).display !== "inline" &&
              node.scrollWidth > node.clientWidth + 1))
        );
      })
      .map((node) => node.textContent),
  );
for (const [width, height] of [
  [320, 568],
  [390, 844],
] as const)
  test.describe(`${width} by ${height}`, () => {
    test.use({ viewport: { width, height } });

    test("Plan notes list one point at a time, with cautions set apart", async ({
      app,
    }) => {
      const { page, setup } = app;
      await app.open();
      await setup.suggest();
      await setup.choose("Goal", "Specialize");
      await setup.next("Specialize");
      await setup.focusTile("Side delts").click();
      await setup.focusTile("Calves").click();
      await setup.next("Plan your time");
      await page.getByRole("switch", { name: /Choose weekdays/ }).check();
      await setup.next("Equipment and effort");
      await setup.build();

      const opener = app.button("Plan notes");
      await opener.click();
      const sheet = app.sheet("Plan notes");
      const [cautions, reasons] = [
        sheet.getByRole("list").nth(0),
        sheet.getByRole("list").nth(1),
      ];
      const tight = cautions
        .getByRole("listitem")
        .filter({ hasText: /^Little time to spare on Push, / });
      await expect(tight).toHaveCount(1);
      expect(await reasons.getByRole("listitem").count()).toBeGreaterThan(5);
      await expect(
        reasons
          .getByRole("listitem")
          .filter({ hasText: /^Calves sets by day/ }),
      ).toHaveText(/^Calves sets by day: [^.]+\.$/);
      // Two lists under names of their own. Neither is an alarm.
      await expect(sheet.getByRole("heading", { level: 3 })).toHaveText([
        "Worth checking",
        "How it was built",
      ]);
      expect(await spills(page)).toEqual([]);
      await sheet.getByRole("button", { name: "Done" }).click();
      await expect(opener).toBeFocused();
      await app.button("Accept plan").click();

      // The saved plan presents the same text the same way.
      await app.tab("Plan");
      for (const title of ["Plan notes", "Why this split?"]) {
        const fold = page.getByRole("group").filter({ hasText: title });
        const summary = fold.locator("summary");
        expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(
          44,
        );
        await summary.click();
        await expect(fold.getByRole("listitem").first()).toBeVisible();
      }
      await expect(
        page.getByRole("listitem").filter({ hasText: /^Only one day trains/ }),
      ).toBeVisible();
      expect(await spills(page)).toEqual([]);
    });

    test("a long reason opens as separate steps in the lineup and the workout", async ({
      app,
    }) => {
      const { page } = app;
      const profile = { ...defaultProfile(), days: 1 };
      let state = fresh(
        {
          name: "Pulls",
          profile,
          days: [
            {
              id: "a",
              name: "Pull",
              slots: [{ id: "a1", exerciseId: "lat-pulldown", sets: 3 }],
            },
          ],
          reasons: [],
          warnings: [],
        },
        1000,
      );
      state = start(state, 2000);
      state.active!.entries[0].sets = [
        { kg: 102.5, reps: 10, rir: 2 },
        { kg: 102.5, reps: 8, rir: 2, stop: "discomfort" },
        { kg: 102.5, reps: 8, rir: 2 },
      ];
      state = finish(state, 1_200_000);
      await app.open();
      await app.chooseBackup({ name: "p.json", content: exportData(state) });

      const steps = [
        "You reported discomfort last time.",
        "Treat 102.5 kg and the rep count as limits, not goals.",
        "Skip or swap this exercise if needed.",
        "Stop if discomfort returns.",
      ];
      const lift = app.region("Targets").getByRole("group").first();
      await lift.locator("summary").click();
      await expect(
        lift.getByRole("list").first().getByRole("listitem"),
      ).toHaveText(steps);
      expect(await spills(page)).toEqual([]);

      await app.start("Pull");
      const details = app.button(/^Limit .+ Show details$/);
      await details.click();
      const sheet = app.sheet("Target details");
      await expect(
        sheet.getByRole("list").first().getByRole("listitem"),
      ).toHaveText(steps);
      expect(await spills(page)).toEqual([]);
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(details).toBeFocused();
    });
  });
