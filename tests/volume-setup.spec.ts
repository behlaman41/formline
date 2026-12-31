import { mkdir } from "node:fs/promises";
import type { Page } from "@playwright/test";
import type { App, Backup } from "./support/app";
import { expect, test } from "./support/test";

interface SavedProfile {
  volume?: string;
  minutes: number;
  schedule?: { weekday: number; minutes: number }[];
  recent: Record<string, number>;
}
interface SavedPlan {
  profile: SavedProfile;
}
const planIn = (data: Backup) => data.state.plan as SavedPlan;

const sideways = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".fs *, .fl-app *")]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          box.width > 1 &&
          !el.closest(".fs-sr, .fl-sr") &&
          (box.right > innerWidth + 0.5 || box.left < -0.5)
        );
      })
      .map((el) => `${el.className} ${el.textContent?.slice(0, 40)}`),
  );

const volumeGroup = (page: Page) =>
  page.getByRole("radiogroup", { name: "Training volume", exact: true });

const volumeRadio = (page: Page, name: string) =>
  volumeGroup(page).getByRole("radio", { name: new RegExp(`^${name}\\b`) });

/** Opens setup and moves to Step 4 with Specialize on Side delts + Biceps. */
async function toSpecializeVolume(app: App) {
  await app.open();
  await app.setup.suggest();
  await app.setup.choose("Goal", "Specialize");
  await app.setup.next("Specialize");
  await app.setup.focusTile("Side delts").click();
  await app.setup.focusTile("Biceps").click();
  await app.setup.next("Plan your time");
  await app.setup.next("Equipment and effort");
  await expect(volumeGroup(app.page)).toBeVisible();
}

/** Completes N full weeks on a short 2-day plan (1 exercise per day). */
async function completeWeeks(app: App, weeks: number) {
  const days = await app.setup.shortPlan(1);
  for (let week = 0; week < weeks; week++) {
    for (const day of days) {
      await app.tab("Today");
      await app.start(day.name);
      await app.workout.logAll(day.lifts[0], { kg: "50", rir: "2" });
      await app.workout.finish();
      await app.button("Done").click();
    }
  }
  return days;
}

test("default volume follows experience until the user makes a deliberate pick", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  // Time enough for Advanced's Standard too. With less, automatic volume
  // starts at Lean to fit the time; that case is checked at the end.
  await page.getByRole("slider", { name: "Time per session" }).fill("80");
  await setup.next("Equipment and effort");

  // Intermediate defaults to Standard.
  await expect(volumeRadio(page, "Standard")).toBeChecked();
  await expect(volumeRadio(page, "Standard")).toHaveAccessibleName(
    /suggested for intermediate/i,
  );
  await expect(volumeRadio(page, "Standard")).toHaveAccessibleName(
    /\d+ (of \d+ )?sets (a week|fit).*\d+.*minutes per workout/i,
  );

  // Advanced also starts at Standard. High is only ever a deliberate choice.
  await app.button("Time").click();
  await setup.choose("Lifting experience", "Advanced");
  await setup.next("Equipment and effort");
  await expect(volumeRadio(page, "Standard")).toBeChecked();
  await expect(volumeRadio(page, "Standard")).toHaveAccessibleName(
    /suggested for advanced/i,
  );

  // Untouched default follows experience to Beginner -> Lean.
  await app.button("Time").click();
  await setup.choose("Lifting experience", "Beginner");
  await setup.next("Equipment and effort");
  await expect(volumeRadio(page, "Lean")).toBeChecked();
  await expect(volumeRadio(page, "Lean")).toHaveAccessibleName(
    /suggested for beginner/i,
  );

  // Deliberately picking the level that ALREADY matches the current default (Lean)
  // locks it in so a later experience change does not override it.
  await volumeGroup(page)
    .locator("label")
    .filter({ has: page.getByText("Lean", { exact: true }) })
    .click();
  await app.button("Time").click();
  await setup.choose("Lifting experience", "Advanced");
  await setup.next("Equipment and effort");
  await expect(volumeRadio(page, "Lean")).toBeChecked();
  await expect(volumeRadio(page, "Standard")).toHaveAccessibleName(
    /suggested for advanced/i,
  );

  // Deliberately picking Standard also stays put across experience changes.
  await setup.choose("Training volume", "Standard");
  await app.button("Time").click();
  await setup.choose("Lifting experience", "Beginner");
  await setup.next("Equipment and effort");
  await expect(volumeRadio(page, "Standard")).toBeChecked();

  // Back to automatic: at 60 minutes Advanced's Standard clearly won't fit,
  // so it starts at Lean, and still never at High.
  await app.button("Use automatic volume").click();
  await app.button("Time").click();
  await page.getByRole("slider", { name: "Time per session" }).fill("60");
  await setup.choose("Lifting experience", "Advanced");
  await setup.next("Equipment and effort");
  await expect(volumeRadio(page, "Lean")).toBeChecked();
  await expect(volumeRadio(page, "Lean")).toHaveAccessibleName(
    /suggested for advanced/i,
  );
  await expect(volumeRadio(page, "High")).not.toBeChecked();
});

test("chosen volume persists across review change, save, reload, backup restore and legacy plans stay honest", async ({
  app,
  newDevice,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await page.getByRole("slider", { name: "Time per session" }).fill("90");
  await setup.next("Equipment and effort");
  await setup.choose("Training volume", "High");
  await setup.build();

  // Review screen shows the chosen level and weekly sets.
  const highLine = page.getByText(/^High · \d+ sets\/week$/);
  await expect(highLine).toBeVisible();
  const highSets = Number((await highLine.innerText()).match(/(\d+) sets/)![1]);

  // Changing volume from Review jumps straight to Step 4 without redoing the wizard.
  await app.button(/Edit volume|Change training volume/).click();
  await expect(
    page.getByRole("heading", { name: "Training volume", level: 2 }),
  ).toBeFocused();
  await setup.choose("Training volume", "Lean");
  await app.button("Update plan").click();

  const leanLine = page.getByText(/^Lean · \d+ sets\/week$/);
  await expect(leanLine).toBeVisible();
  const leanSets = Number((await leanLine.innerText()).match(/(\d+) sets/)![1]);
  expect(leanSets).toBeLessThan(highSets);
  // Lean fits completely, so no unresolved shortfall banner sits above Save plan.
  await expect(page.locator(".fs-review-gap")).toHaveCount(0);

  // Accept, verify on Plan tab, reload, and round-trip through backup restore.
  await app.button("Save plan").click();
  await app.tab("Plan");
  await expect(page.getByText(`Lean · ${leanSets} sets/week`)).toBeVisible();

  await app.reload();
  await app.tab("Plan");
  await expect(page.getByText(`Lean · ${leanSets} sets/week`)).toBeVisible();

  const backup = await app.exportBackup();
  expect(planIn(backup.data).profile.volume).toBe("lean");

  const restored = await newDevice();
  await restored.open();
  await restored.chooseBackup(backup.path);
  await restored.tab("Plan");
  await expect(
    restored.page.getByText(`Lean · ${leanSets} sets/week`),
  ).toBeVisible();

  // An older plan without profile.volume must not display a misleading level.
  const legacyData = structuredClone(backup.data);
  delete (legacyData.state.plan as SavedPlan).profile.volume;
  delete (legacyData.state.baseline as SavedPlan).profile.volume;
  const legacyDevice = await newDevice();
  await legacyDevice.open();
  await legacyDevice.chooseBackup({
    name: "formline-legacy.json",
    content: JSON.stringify(legacyData),
  });
  await legacyDevice.tab("Plan");
  await expect(
    legacyDevice.page.getByText(/(Lean|Standard|High) · \d+ sets\/week/i),
  ).toHaveCount(0);
  await legacyDevice.button(/Edit plan/).click();
  await expect(
    legacyDevice.page.getByText(/(Lean|Standard|High) · \d+ sets\/week/i),
  ).toHaveCount(0);
  await legacyDevice.button(/^Edit goal/).click();
  await legacyDevice.setup.next("Set muscle priorities");
  await legacyDevice.setup.next("Plan your time");
  await legacyDevice.setup.next("Equipment and effort");
  await legacyDevice.page
    .getByRole("button", { name: "Back to editing" })
    .first()
    .click();
  await legacyDevice.button("Plan").click();
  expect(
    planIn((await legacyDevice.exportBackup()).data).profile.volume,
  ).toBeUndefined();
});

test("does-not-fit warning names shortfalls and each one-tap fix works cleanly", async ({
  app,
}) => {
  const { page, setup } = app;
  await toSpecializeVolume(app);

  // Standard fits; High needs extra minutes.
  await expect(volumeRadio(page, "Standard")).toBeChecked();
  await expect(
    page.getByRole("region", { name: "Volume time warning" }),
  ).toHaveCount(0);

  await setup.choose("Training volume", "High");
  const warning = page.getByRole("region", { name: "Volume time warning" });
  await expect(warning).toBeVisible();
  // Remedy buttons sit before the muscle detail list, without repeating the card's fit count.
  const switchFix = warning.getByRole("button", { name: /^Use Standard/ });
  await expect(switchFix).toBeVisible();
  const detailToggle = warning.getByText(/^See all \d+ short muscles$/);
  await expect(detailToggle).toBeVisible();
  const fixBox = (await switchFix.boundingBox())!;
  const detailBox = (await detailToggle.boundingBox())!;
  expect(fixBox.y).toBeLessThan(detailBox.y);
  await detailToggle.click();
  await expect(warning).toContainText(/Chest/);

  // One-tap fix 1: switch to the highest level that fits.
  await switchFix.click();
  await expect(volumeRadio(page, "Standard")).toBeChecked();
  await expect(warning).toBeHidden();
  await expect(volumeRadio(page, "Standard")).toBeFocused();

  // One-tap fix 2: raise session length to the amount that fits (unscheduled).
  await setup.choose("Training volume", "High");
  await expect(warning).toBeVisible();
  const raiseFix = warning.getByRole("button", {
    name: /^Add (\d+) min per workout$/,
  });
  const extraMin = Number(
    (await raiseFix.innerText()).match(/Add (\d+) min/)![1],
  );
  const targetMinutes = 60 + extraMin;
  await raiseFix.click();
  await expect(warning).toBeHidden();
  await expect(volumeRadio(page, "High")).toBeChecked();
  await expect(volumeRadio(page, "High")).toBeFocused();
  await expect(volumeRadio(page, "High")).toHaveAccessibleName(
    /Fits your time/,
  );

  // Confirm session length actually updated on Step 3.
  await app.button("Time").click();
  await expect(
    page.getByRole("slider", { name: "Time per session" }),
  ).toHaveAttribute("aria-valuetext", `${targetMinutes} minutes`);

  // One-tap fix 3: respects per-weekday limits when "Choose weekdays" is on.
  await page.getByRole("slider", { name: "Time per session" }).fill("60");
  await page.getByRole("switch", { name: /Choose weekdays/ }).check();
  await page.getByLabel("Monday time limit").selectOption("45");
  await setup.next("Equipment and effort");
  await expect(volumeRadio(page, "High")).toBeChecked();
  await expect(warning).toBeVisible();
  const weekdayFix = warning.getByRole("button", {
    name: /^Add (\d+) min to each weekday/,
  });
  const added = Number(
    (await weekdayFix.innerText()).match(/Add (\d+) min/)![1],
  );
  await weekdayFix.click();
  await expect(warning).toBeHidden();
  await expect(volumeRadio(page, "High")).toHaveAccessibleName(
    /Fits your time/,
  );
  await app.button("Time").click();
  await expect(page.getByLabel("Monday time limit")).toHaveValue(
    `${45 + added}`,
  );
  await expect(page.getByLabel("Tuesday time limit")).toHaveValue(
    `${60 + added}`,
  );

  // When extraMinutes is null (2 days × 45 min, High), says more days are needed.
  await page.getByRole("switch", { name: /Choose weekdays/ }).uncheck();
  await setup.choose("Training days a week", "2");
  await page.getByRole("slider", { name: "Time per session" }).fill("45");
  await setup.next("Equipment and effort");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("More training days are needed.");
  await expect(
    warning.getByRole("button", { name: /Raise|Add \d+ min/ }),
  ).toHaveCount(0);
  await warning.getByRole("button", { name: "Change days and time" }).click();
  await expect(app.heading("Plan your time")).toBeVisible();
});

test("unresolved shortfall carries into Review above Accept and Adjust returns to Volume", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  // Default 4x60 Standard is 81 of 82 (Calves 9 of 10).
  await setup.build();
  const gap = page.locator(".fs-review-gap");
  await expect(gap).toBeVisible();
  await expect(gap).toContainText(/81 of 82 sets fit/);
  await expect(gap).toContainText(/Calves\s+9\s+of\s+10/);
  const gapBox = (await gap.boundingBox())!;
  const acceptBox = (await app.button("Save plan").boundingBox())!;
  expect(gapBox.y).toBeLessThan(acceptBox.y);

  // Adjust jumps directly back to Step 4 Training volume.
  const adjust = gap.getByRole("button", { name: "Adjust" });
  const adjustBox = (await adjust.boundingBox())!;
  expect(adjustBox.width).toBeGreaterThanOrEqual(44);
  expect(adjustBox.height).toBeGreaterThanOrEqual(44);
  await adjust.click();
  await expect(
    page.getByRole("heading", { name: "Training volume", level: 2 }),
  ).toBeFocused();
  await setup.choose("Training volume", "Lean");
  await app.button("Update plan").click();
  await expect(gap).toHaveCount(0);
});

test("start from logged training appears only with at least two completed weeks and fills Profile.recent", async ({
  app,
}) => {
  const { page, setup } = app;
  const days = await completeWeeks(app, 1);

  // Only 1 completed week: option must be completely hidden.
  await app.tab("Plan");
  await app.setup.another();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await expect(volumeGroup(page)).toBeVisible();
  await expect(
    volumeGroup(page).getByText("Start from my logged training"),
  ).toHaveCount(0);

  // Return and complete week 2 so 2 full weeks are finished.
  await app.button("Cancel").click();
  for (const day of days) {
    await app.tab("Today");
    await app.start(day.name);
    await app.workout.logAll(day.lifts[0], { kg: "52.5", rir: "2" });
    await app.workout.finish();
    await app.button("Done").click();
  }

  // Now 2 completed weeks exist: option appears with week count and weekly sets.
  await app.tab("Plan");
  await app.setup.another();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");

  const loggedRadio = volumeRadio(page, "Start from my logged training");
  await expect(loggedRadio).toBeVisible();
  await expect(loggedRadio).toHaveAccessibleName(/based on 2 weeks/i);
  await expect(loggedRadio).toHaveAccessibleName(/\d+ sets a week/i);

  // Switching to logged training fills Profile.recent; switching away clears it.
  await setup.choose("Training volume", "Start from my logged training");
  await expect(loggedRadio).toBeChecked();
  await setup.choose("Training volume", "High");
  await expect(volumeRadio(page, "High")).toBeChecked();
  await setup.choose("Training volume", "Start from my logged training");
  await expect(loggedRadio).toBeChecked();

  await setup.build();
  await expect(
    page.getByText(/(Recent volume|\+ recent volume) · \d+ sets\/week/),
  ).toBeVisible();
  await app.setup.replace();
  const { data } = await app.exportBackup();
  expect(Object.keys(planIn(data).profile.recent).length).toBeGreaterThan(0);
});

test("keyboard navigation operates the volume radio group and focus is never lost", async ({
  app,
}) => {
  const { page } = app;
  await toSpecializeVolume(app);

  // Focus the checked radio and move with keyboard arrows.
  const standard = volumeRadio(page, "Standard");
  await standard.focus();
  await expect(standard).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(volumeRadio(page, "High")).toBeChecked();
  await expect(volumeRadio(page, "High")).toBeFocused();
  await expect(
    page.getByRole("region", { name: "Volume time warning" }),
  ).toBeVisible();

  await page.keyboard.press("ArrowUp");
  await expect(standard).toBeChecked();
  await expect(standard).toBeFocused();
  await expect(
    page.getByRole("region", { name: "Volume time warning" }),
  ).toBeHidden();

  await page.keyboard.press("ArrowUp");
  await expect(volumeRadio(page, "Lean")).toBeChecked();
  await expect(volumeRadio(page, "Lean")).toBeFocused();

  // Opening and closing sheets on Step 4 preserves focus on the opener (WebKit-safe).
  const avoid = app.button(/^Exercises to avoid/);
  await avoid.click();
  await app
    .sheet("Exercises to avoid")
    .getByRole("button", { name: "Done" })
    .click();
  await expect(avoid).toBeFocused();
});

test("High tells the truth when it adds no sets, shows a visible remedy heading, and moves the radio tick at once", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");

  // Default 4x60 Balanced: Standard and High both fit 81 sets, so High says so.
  const highCard = volumeGroup(page)
    .locator("label")
    .filter({ has: page.getByText("High", { exact: true }) });
  await expect(highCard).toContainText("No extra sets at 60 min");
  await expect(volumeRadio(page, "High")).toHaveAccessibleName(
    /No extra sets at 60 min/,
  );

  // Radio tick moves immediately (0s transition) while only the wash fades.
  const tickTransition = await highCard
    .locator(".ui-mark > svg")
    .evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(tickTransition).toBe("0s");

  // Selecting High reveals a remedy card whose heading sits completely above the footer at 390x844.
  await setup.choose("Training volume", "High");
  const warning = page.getByRole("region", { name: "Volume time warning" });
  const head = warning.getByRole("heading", { name: /^To fit all \d+ sets$/ });
  await expect(head).toBeVisible();
  const headBox = (await head.boundingBox())!;
  const footBox = (await page.locator(".fs-foot").boundingBox())!;
  expect(headBox.y + headBox.height).toBeLessThanOrEqual(footBox.y);
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
  [768, 1024],
  [1280, 800],
]) {
  test(`volume picker, caution panel and summaries fit ${width}x${height} with 44px targets`, async ({
    app,
  }) => {
    const { page, setup } = app;
    await page.setViewportSize({ width, height });
    await toSpecializeVolume(app);

    // Fits state
    expect(await sideways(page), "picker fits").toEqual([]);
    for (const label of await volumeGroup(page).locator("label").all()) {
      const box = (await label.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }

    // Does-not-fit caution state
    await setup.choose("Training volume", "High");
    const warning = page.getByRole("region", { name: "Volume time warning" });
    await expect(warning).toBeVisible();
    expect(await sideways(page), "picker short").toEqual([]);
    for (const btn of await warning.getByRole("button").all()) {
      const box = (await btn.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }

    // Review screen with volume summary + Edit/Change button
    await setup.choose("Training volume", "Standard");
    await setup.build();
    expect(await sideways(page), "review").toEqual([]);
    const changeVol = app.button(/Edit volume|Change training volume/);
    const changeBox = (await changeVol.boundingBox())!;
    expect(changeBox.height).toBeGreaterThanOrEqual(44);
    expect(changeBox.width).toBeGreaterThanOrEqual(44);

    // Plan tab with one-line volume summary
    await app.button("Save plan").click();
    await app.tab("Plan");
    await expect(page.getByText(/Standard · \d+ sets\/week/)).toBeVisible();
    expect(await sideways(page), "plan tab").toEqual([]);
  });
}

test("capture webkit screenshots for design review", async ({
  app,
  newDevice,
}, info) => {
  test.skip(
    process.env.CAPTURE_VOLUME_SHOTS !== "1" || info.project.name !== "webkit",
    "only runs when CAPTURE_VOLUME_SHOTS=1 on WebKit",
  );
  const dir = "design/v5/volume";
  await mkdir(dir, { recursive: true });

  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ] as const) {
    const device = width === 390 ? app : await newDevice();
    const { page, setup } = device;
    await page.setViewportSize({ width, height });
    await toSpecializeVolume(device);
    await page.evaluate(() => {
      for (const h of document.querySelectorAll("h2")) {
        if (h.textContent === "Training volume") {
          h.scrollIntoView({ block: "start" });
          break;
        }
      }
    });
    await page.screenshot({ path: `${dir}/picker-fits-${width}.png` });

    await setup.choose("Training volume", "High");
    await expect(
      page.getByRole("region", { name: "Volume time warning" }),
    ).toBeVisible();
    await page.evaluate(() => {
      document
        .querySelector(".fs-vol-caution")
        ?.scrollIntoView({ block: "end" });
    });
    await page.screenshot({ path: `${dir}/picker-short-${width}.png` });

    // Needs more days state
    await device.button("Time").click();
    await setup.choose("Training days a week", "2");
    await page.getByRole("slider", { name: "Time per session" }).fill("45");
    await setup.next("Equipment and effort");
    await expect(
      page.getByRole("region", { name: "Volume time warning" }),
    ).toContainText("More training days are needed.");
    await page.evaluate(() => {
      document
        .querySelector(".fs-vol-caution")
        ?.scrollIntoView({ block: "end" });
    });
    await page.screenshot({ path: `${dir}/picker-more-days-${width}.png` });

    // Back to 4x60 Standard -> build -> Review & Plan tab
    await device.button("Time").click();
    await setup.choose("Training days a week", "4");
    await page.getByRole("slider", { name: "Time per session" }).fill("60");
    await setup.next("Equipment and effort");
    await setup.choose("Training volume", "Standard");
    await setup.build();
    await page.screenshot({ path: `${dir}/review-volume-${width}.png` });

    await device.button("Save plan").click();
    await device.tab("Plan");
    await page.screenshot({ path: `${dir}/plan-tab-volume-${width}.png` });
  }
});

test("capture webkit logged-training screenshots", async ({ app }, info) => {
  test.skip(
    process.env.CAPTURE_VOLUME_SHOTS !== "1" || info.project.name !== "webkit",
    "only runs when CAPTURE_VOLUME_SHOTS=1 on WebKit",
  );
  const { page, setup } = app;
  const dir = "design/v5/volume";
  await mkdir(dir, { recursive: true });

  await completeWeeks(app, 2);
  await app.tab("Plan");
  await app.setup.another();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  await setup.next("Equipment and effort");
  await setup.choose("Training volume", "Start from my logged training");

  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page
      .getByRole("radio", { name: /^Start from my logged training/ })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${dir}/picker-logged-${width}.png` });
  }
});
