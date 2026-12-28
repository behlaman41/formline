import { expect, test } from "./support/test";

test("saving plan edits is confirmed", async ({ app }) => {
  const [day] = await app.setup.shortPlan(1);
  await app.tab("Plan");
  await app.button("Edit plan and goals").click();
  const sheet = await app.editor.openDay(day.name);
  await sheet.addSets(day.lifts[0].name, 1);
  await sheet.done();
  await app.button("Save changes").click();
  await app.expectNotice("Plan saved", app.button("Edit plan and goals"));
  await app.tab("Today");
  await app.start(day.name);
  await expect(app.toast("Plan saved")).toBeHidden({ timeout: 1000 });
});

test("starting a new plan is confirmed and keeps history", async ({ app }) => {
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.workout.logAll(day.lifts[0], { kg: "60", rir: "2" });
  await app.workout.finish();
  await app.tab("Plan");
  await app.button("New plan").click();
  await app
    .sheet("Build a new plan?")
    .getByRole("button", { name: "Build a new plan" })
    .click();
  await expect(
    app.page.getByRole("radio", { name: "Choose myself" }),
  ).toBeChecked();
  await app.setup.choose("Starting weights", "Use past lifts");
  await app.setup.choose("Starting weights", "Choose myself");
  await app.setup.next("Set muscle priorities");
  await app.setup.next("Plan your time");
  await app.setup.next("Equipment and effort");
  await app.setup.build();
  await app.button("Accept plan").click();
  await app.expectNotice(
    "New plan started. Your history is still here.",
    app.button(/^Start /),
  );
  // The generator reuses day-1, even when the workout is entirely different.
  await expect(
    app.region("Targets").getByRole("button", { name: /^Last / }),
  ).toHaveCount(0);
  await app.tab("History");
  // The finished workout belongs to the block that the new plan closed.
  await expect(app.region(/^Block from /)).toContainText("1 workout");
});

test("restoring into an unfinished workout is confirmed", async ({
  app,
  newDevice,
}) => {
  const [day] = await app.setup.shortPlan(1);
  await app.start(day.name);
  await app.button(/^Today, workout/).click();
  const backup = await app.exportBackup();
  const phone = await newDevice();
  await phone.open();
  await phone.chooseBackup(backup.path);
  await phone.expectNotice("Backup restored", phone.workout.screen);
});
