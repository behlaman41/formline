import type { App, Lift } from "./support/app";
import { expect, test } from "./support/test";

/** Trains the queued day: every set at target reps, 2 in reserve. */
async function train(
  app: App,
  day: { name: string; lifts: Lift[] },
  options: { kg?: string; recovery?: string; workload?: string },
) {
  const { workout } = app;
  const muscle = day.lifts[0].muscle.toLowerCase();
  await app.start(day.name);
  if (options.recovery)
    await workout.answer(`${muscle} recovery`, options.recovery);
  await workout.logAll(day.lifts[0], { kg: options.kg, rir: "2" });
  if (options.workload)
    await workout.answer(`${muscle} workload`, options.workload);
  await workout.finish();
  await expect(app.workout.summary(day.name)).toBeVisible();
}

const target = (app: App, name: string) =>
  app.region("Targets").getByRole("group").filter({ hasText: name });

test("the queue, targets and history follow what was logged", async ({
  app,
}) => {
  const { page, setup, workout } = app;
  const [one, two] = await setup.shortPlan(1);
  const [lift] = one.lifts;
  const muscle = lift.muscle.toLowerCase();

  await train(app, one, { kg: "60", workload: "Easy" });
  await app.button("Done").click();
  await expect(app.heading(two.name)).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Workouts, 1 of 2 done" }),
  ).toBeVisible();

  await train(app, two, { kg: "80", workload: "Easy" });
  await app.button("Done").click();
  // Both days are done, so the next week opens on the first day.
  await expect(app.heading(one.name)).toBeVisible();
  await expect(
    app.button(/^Week 2 of 5 · Deload \(lighter week\) after week 4/),
  ).toBeVisible();
  await expect(target(app, lift.name)).toContainText("60 kg");
  await target(app, lift.name).locator("summary").click();
  await expect(target(app, lift.name)).toContainText(/ at 60 kg once\./);

  await app.start(one.name);
  await expect(workout.weight).toHaveValue("60");
  await expect(workout.set(1)).toHaveAccessibleName(/Last time 60 × \d+/);
  await workout.answer(`${muscle} recovery`, "Ready early");
  await workout.logAll(lift, { rir: "2" });
  await workout.answer(`${muscle} workload`, "Easy");
  await workout.finish();
  await app.button("Done").click();

  // The recovery answer belongs to the workout it was about, not this one.
  await app.tab("History");
  await expect(app.region("This block")).toContainText("3 workouts");
  const logged = app.region("This block").getByRole("listitem");
  // Names such as Lower + arms are text here, not a pattern.
  const [first, second] = [one, two].map((d) => d.name.replace(/[+]/g, "\\+"));
  await expect(logged).toHaveText([
    new RegExp(`${first}Week 2 · `),
    new RegExp(`${second}Week 1 · `),
    new RegExp(`${first}Week 1 · `),
  ]);
  await logged.nth(2).getByRole("button").click();
  await expect(app.region("How it felt")).toContainText("Recovered early");
  await app.button("History").click();
  await logged.nth(0).getByRole("button").click();
  await expect(app.region("How it felt")).toContainText("Easy workload");
  await expect(app.region("How it felt")).not.toContainText("Recovered");

  await app.button("History").click();
  await page.getByRole("link", { name: "Exercises", exact: true }).click();
  await app.button(new RegExp(`^${lift.name} 60 kg`)).click();
  await expect(app.heading(lift.name)).toBeVisible();
  await expect(app.region("Every set").getByRole("listitem")).toHaveCount(2);
});

test("a full block offers changes, deloads and hands over", async ({ app }) => {
  test.slow();
  const { page, setup } = app;
  const [one, two] = await setup.shortPlan(1);
  const [lift] = one.lifts;
  const other = two.lifts[0];
  const muscle = lift.muscle;
  const easy = { recovery: "Ready early", workload: "Easy" };

  await train(app, one, { kg: "60", workload: "Easy" });
  await app.button("Done").click();
  await train(app, two, { kg: "80", workload: "Easy" });
  await app.button("Done").click();
  await train(app, one, easy);
  await app.button("Done").click();
  await train(app, two, easy);
  await app.button("Done").click();

  // Two matching sessions earn a try at one more rep, never a forced one.
  await expect(app.button(/^Week 3 of 5/)).toBeVisible();
  await expect(target(app, lift.name)).toContainText(/try \d+ on set\s1/);
  await train(app, one, easy);

  // Easy work and early recovery earn an offer. The plan waits for an answer.
  const offer = app
    .region("Suggested set changes")
    .getByRole("group", { name: muscle, exact: true });
  await expect(offer).toContainText(`${lift.sets} to ${lift.sets + 1} sets`);
  await offer.getByRole("button", { name: "Add one set" }).click();
  await expect(offer).toContainText(`Now ${lift.sets + 1} sets`);
  await expect(offer.getByRole("button", { name: "Add one set" })).toBeHidden();
  await app.button("Done").click();
  await app.reload();
  const more = { ...one, lifts: [{ ...lift, sets: lift.sets + 1 }] };
  const plan = await app.savedPlan();
  expect(plan.lifts).toContain(`${lift.name}, ${lift.sets + 1} sets`);
  await app.tab("Today");

  await train(app, two, {});
  await app.button("Done").click();
  await train(app, more, {});
  await app.button("Done").click();
  await train(app, two, {});
  await app.button("Done").click();

  // The lighter week has fewer sets and offers nothing.
  await expect(
    app.button(/^Deload \(lighter week\) · Leave reps in reserve/),
  ).toBeVisible();
  await expect(app.region("Suggested set changes")).toHaveCount(0);
  const light = Math.ceil((lift.sets + 1) / 2);
  await expect(target(app, lift.name)).toContainText(
    new RegExp(`60 kg ${light} × \\d+`),
  );
  await expect(
    page
      .getByRole("paragraph")
      .filter({ hasText: / min · 1 exercise · / })
      .first(),
  ).toContainText(`${light} ${light === 1 ? "set" : "sets"}`);
  await train(app, { ...one, lifts: [{ ...lift, sets: light }] }, {});
  await app.button("Done").click();
  await train(
    app,
    { ...two, lifts: [{ ...other, sets: Math.ceil(other.sets / 2) }] },
    {},
  );
  await app.button("Done").click();

  await expect(app.heading("Block complete")).toBeVisible();
  await expect(page.getByText(/^10 workouts/)).toBeVisible();
  await app.button("Start next block").click();
  await expect(app.button(/^Week 1 of 5/)).toBeVisible();
  // Accepted sets were for that block. Weights come from normal work. AC-012.
  await expect(target(app, lift.name)).toContainText(
    new RegExp(`60 kg ${lift.sets} × \\d+`),
  );
  await app.reload();
  await app.tab("History");
  await expect(app.region(/^Block from /)).toContainText("10 workouts");
});

test("returning after ten days keeps the next session without a backlog", async ({
  app,
}) => {
  const [one, two] = await app.setup.shortPlan(1);
  await train(app, one, { kg: "60" });
  await app.button("Done").click();
  await app.saved();
  const later = new Date();
  later.setDate(later.getDate() + 10);
  await app.page.clock.setFixedTime(later);
  await app.reload();
  await expect(app.heading(two.name)).toBeVisible();
  await expect(
    app.page.getByText(
      "After 10 days, check your first set and go lighter if needed.",
    ),
  ).toBeVisible();
  await expect(app.button(`Start ${two.name}`)).toBeVisible();
});

test("extended blocks keep every week legible on a small phone", async ({
  app,
}) => {
  await app.page.setViewportSize({ width: 320, height: 568 });
  await app.setup.shortPlan(1);
  for (let i = 0; i < 10; i++) {
    await app.button(/Deload \(lighter week\) after week/).click();
    await app.button(/^Build for one more week/).click();
  }
  const week = app.button(
    /^Week 1 of 15 · Deload \(lighter week\) after week 14/,
  );
  await expect(week).toBeInViewport({ ratio: 1 });
  // Two short lines, as it says what a deload is, and nothing of them cut.
  const { height } = (await week.boundingBox())!;
  expect(height).toBeGreaterThanOrEqual(44);
  expect(height).toBeLessThan(56);
  const cut = await week
    .locator("span")
    .first()
    .evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(cut).toBeLessThanOrEqual(0);
});

test("a lift’s own weight step decides how far its next target goes up", async ({
  app,
}) => {
  const { setup, editor, workout } = app;
  const [one, two] = await setup.shortPlan(1);
  const [lift] = one.lifts;
  // Far past the target reps with much left, so more weight is earned.
  for (let week = 0; week < 2; week++) {
    await app.start(one.name);
    await workout.logAll(lift, { kg: "60", reps: "30", rir: "4+" });
    await workout.finish();
    await app.button("Done").click();
    await train(app, two, { kg: "80" });
    await app.button("Done").click();
  }

  const next = async () => {
    await app.tab("Today");
    const text = await target(app, lift.name).innerText();
    return parseFloat(/([\d.]+)\s*kg/.exec(text)![1]);
  };
  const setStep = async (kg: string) => {
    await app.tab("Plan");
    await app.button("Edit plan and goals").click();
    const day = await editor.openDay(one.name);
    await day.dialog.locator(".fs-lift-name").first().click();
    await day.dialog.getByLabel("Smallest weight increase").fill(kg);
    await day.done();
    await app.button("Save changes").click();
    await expect(app.button("Edit plan and goals")).toBeVisible();
  };
  const usual = await next();
  expect(usual).toBeGreaterThan(60);
  await setStep("7");
  expect(await next()).toBe(67);
  await setStep("1.5");
  expect(await next()).toBe(61.5);
  // And it is what the next workout opens with.
  await app.start(one.name);
  await expect(workout.weight).toHaveValue("61.5");
});
