import { expect, test } from "./support/test";

test("session-time slider tracks continuously, supports tap, reversal, vertical cancel and keyboard", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");

  const slider = page.getByRole("slider", { name: "Time per session" });
  const control = page.locator(".fl-slider-control");
  const lane = page.locator(".fl-slider-lane");
  const thumb = page.locator(".fl-slider-thumb");

  const controlBox = (await control.boundingBox())!;
  expect(controlBox.height).toBeGreaterThanOrEqual(44);
  expect(controlBox.width).toBeGreaterThanOrEqual(44);

  const laneBox = (await lane.boundingBox())!;
  const cy = controlBox.y + controlBox.height / 2;

  // Continuous drag + reversal (60 -> 95 -> 65)
  const xAt = (f: number) => laneBox.x + laneBox.width * f;
  await page.mouse.move(xAt(0.4), cy);
  await page.mouse.down();
  await expect(page.locator(".fl-slider")).toHaveClass(/is-engaged/);

  // Mid-step position (between 70 and 75 -> 72.5): thumb follows pointer continuously
  await page.mouse.move(xAt(0.525), cy);
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const midRect = (await thumb.boundingBox())!;
  const midCenter = midRect.x + midRect.width / 2;
  expect(Math.abs(midCenter - xAt(0.525))).toBeLessThanOrEqual(2.5);

  await page.mouse.move(xAt(0.75), cy);
  await page.mouse.move(xAt(0.45), cy);
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuetext", "65 minutes");

  // Track tap defers jump until release
  await page.mouse.move(xAt(0.7), cy);
  await page.mouse.down();
  await expect(slider).toHaveAttribute("aria-valuetext", "65 minutes");
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuetext", "90 minutes");

  // Vertical gesture cancels and leaves value unchanged
  await page.mouse.move(xAt(0.2), cy);
  await page.mouse.down();
  await page.mouse.move(xAt(0.2) + 1, cy - 16);
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuetext", "90 minutes");

  // Keyboard navigation: Arrows, PageUp/PageDown, Home/End
  await slider.focus();
  await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", "95 minutes");
  await slider.press("PageDown");
  await expect(slider).toHaveAttribute("aria-valuetext", "85 minutes");
  await slider.press("PageUp");
  await expect(slider).toHaveAttribute("aria-valuetext", "95 minutes");
  await slider.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", "20 minutes");
  await slider.press("End");
  await expect(slider).toHaveAttribute("aria-valuetext", "120 minutes");
});

test("setup footer stays fixed across steps and selecting High volume does not auto-scroll", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  const footBox = async () => (await page.locator(".fs-foot").boundingBox())!;

  await setup.suggest();
  const f0 = await footBox();
  await setup.next("Set muscle priorities");
  const f1 = await footBox();
  await setup.next("Plan your time");
  const f2 = await footBox();
  await setup.next("Equipment and effort");
  const f3 = await footBox();

  for (const f of [f1, f2, f3]) {
    expect(Math.abs(f.height - f0.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(f.y - f0.y)).toBeLessThanOrEqual(1);
  }

  // Selecting High volume on Step 4 does not involuntarily scroll the pane
  const high = page
    .locator(".fs-vol-option")
    .filter({ hasText: "High" })
    .first();
  await high.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(
    () => document.querySelector(".fs-scroll")!.scrollTop,
  );
  await high.click();
  await expect(
    page.getByRole("region", { name: "Volume time warning" }),
  ).toBeVisible();
  const scrollAfter = await page.evaluate(
    () => document.querySelector(".fs-scroll")!.scrollTop,
  );
  expect(scrollAfter).toBe(scrollBefore);
});
