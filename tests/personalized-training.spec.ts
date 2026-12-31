import type { State } from "../src/model";
import { BuilderScreen } from "./support/builder";
import { expect, test } from "./support/test";

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
]) {
  test.describe(`Personalized training at ${viewport.width}`, () => {
    test.use({ viewport });

    test("an offline lifter can compare weeks, save the alternative and start it without entering previous volume", async ({
      app,
      server,
    }) => {
      const { page, setup, editor } = app;
      await app.open();
      await app.readyOffline();
      // WebKit's network emulation also blocks service-worker navigations.
      // Stop this fixture's origin so the installed files are the only source.
      await server.stop();
      await expect(fetch(server.url)).rejects.toThrow();
      await setup.suggest();
      await app.button("3+ years").click();
      await app.button("Most weeks").click();
      await app.button("Confident").click();
      await setup.choose("Goal", "Specialize");
      await setup.next("Choose your focus");
      await setup.focusTile("Chest").click();
      await setup.next("Plan your time");
      const experience = page.getByRole("radiogroup", {
        name: "Lifting experience",
      });
      await expect(
        experience.getByRole("radio", { name: "Advanced" }),
      ).toBeChecked();
      await setup.choose("Days per week", "5");
      await page.getByRole("slider", { name: "Time per session" }).fill("75");
      await setup.next("Equipment and effort");
      await app.reload();
      await expect(app.heading("Equipment and effort")).toBeVisible();
      await setup.build();
      const alternatives = page
        .getByRole("group", { name: "Choose a split" })
        .getByRole("radio");
      await expect(alternatives.first()).toBeChecked();
      await expect(alternatives.first()).toHaveAccessibleName(/Recommended/i);
      expect(await alternatives.count()).toBeGreaterThanOrEqual(2);
      expect(await alternatives.count()).toBeLessThanOrEqual(3);
      // Each alternative's reason names the recommended week exactly as its
      // card does, and no two cards share a name.
      const group = page.getByRole("group", { name: "Choose a split" });
      const titles = await group.locator(".sc-name").allInnerTexts();
      expect(new Set(titles).size).toBe(titles.length);
      const reasons = await group.locator(".sc-versus").allInnerTexts();
      expect(reasons).toHaveLength(titles.length - 1);
      for (const reason of reasons) {
        const quoted = /^Instead of (.+?): /.exec(reason)?.[1];
        expect(quoted, reason).toBe(titles[0]);
      }
      const first = await editor.dayNames();
      await alternatives.nth(1).locator("..").click();
      await expect(alternatives.nth(1)).toBeChecked();
      const chosen = await editor.dayNames();
      expect(chosen).not.toEqual(first);
      expect(chosen).toHaveLength(5);
      await app.button("Save plan").click();
      await expect(app.button(`Start ${chosen[0]}`)).toBeVisible();
      await app.reload();
      const { data } = await app.exportBackup();
      const { plan } = data.state as unknown as State;
      expect(plan.days.map((d) => d.name)).toEqual(chosen);
      // What compared it with the other weeks stayed on Review.
      expect(plan.reasons.join(" ")).not.toMatch(/Recommended|Instead of/);
      expect(plan.profile.experience).toBe("advanced");
      expect(plan.profile.priorities.chest).toBe("emphasize");
      expect(plan.profile.recent).toEqual({});
      expect(JSON.stringify(data)).not.toMatch(
        /"duration":"3plus"|"familiarity"|"consistency"/,
      );
      await app.tab("Today");
      await app.start(chosen[0]);
    });

    test("a first-weight estimate is optional, private and never a logged set", async ({
      app,
    }) => {
      const { page, workout } = app;
      await app.open();
      const builder = new BuilderScreen(app);
      await builder.open(2);
      await builder.pick(["Barbell Bench Press"]);
      await builder.tap(builder.day(2));
      await builder.pick(["Back Squat"]);
      await builder.tap(builder.week);
      await builder.tap(builder.save);
      await app.start("Day 1");
      await app.button(/^Target .*Show details/).click();
      const sheet = app.sheet("Target details");
      await sheet.getByText("Remember a recent set?").click();
      await sheet.getByLabel("Total kg, including the bar").fill("67,5");
      await sheet.getByRole("button", { name: "Show estimate" }).click();
      await expect(sheet.getByText(/Enter both kg and reps/)).toBeVisible();
      // Both filled but unusable: each says what is wrong with it.
      const kg = sheet.getByLabel("Total kg, including the bar");
      const reps = sheet.getByLabel("Reps", { exact: true });
      const status = sheet.getByRole("status").filter({ hasText: /skip\.$/ });
      for (const [w, r, words] of [
        ["0", "5", "Enter a weight above 0 kg, or skip."],
        ["1000", "5", "Use 999 kg or less, or skip."],
        ["60", "0", "Enter at least 1 rep, or skip."],
        ["60", "201", "Use a set of 10 reps or fewer, or skip."],
        ["60", "12", "Use a set of 10 reps or fewer, or skip."],
      ]) {
        await kg.fill(w);
        await reps.fill(r);
        await sheet.getByRole("button", { name: "Show estimate" }).click();
        await expect(status).toHaveText(words);
      }
      await kg.fill("67,5");
      await reps.fill("5");
      await sheet.getByRole("button", { name: "Show estimate" }).click();
      await expect(sheet.getByText(/Try about/)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(workout.weight).toHaveValue("");
      await expect(workout.set(1)).toHaveAccessibleName(/^Set 1, current/);
      await app.button(/^Today, workout/).click();
      const { data } = await app.exportBackup();
      expect(JSON.stringify(data)).not.toMatch(/67[.,]5/);
      expect(data.state.history).toEqual([]);
    });
  });
}
