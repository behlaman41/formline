import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/test";

// Motion is what these tests are about, so they run with it on.
test.use({ contextOptions: { reducedMotion: "no-preference" } });

const label = (control: Locator) => control.locator("xpath=ancestor::label");

/** Strength of the pressed tint on whatever the finger would cover. */
const tint = (target: Locator) =>
  target.evaluate((el) => {
    const layer = getComputedStyle(el, "::after");
    return layer.content === "none" ? 0 : Number(layer.opacity);
  });

const centre = async (target: Locator) => {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const animations = (page: Page) =>
  page.evaluate(() => document.getAnimations().length);

test("a press tints at once and moving away cancels it", async ({ app }) => {
  const { page } = app;
  await app.open();
  await app.setup.suggest();
  const goal = page.getByRole("radio", { name: /^Specialize/ });
  const row = label(goal);
  const box = await row.boundingBox();
  const { x, y } = await centre(row);

  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect.poll(() => tint(row)).toBe(1);
  // The tint is a layer: the row itself never shrinks or moves.
  expect(await row.boundingBox()).toEqual(box);
  await page.mouse.move(x, y + 400);
  await expect.poll(() => tint(row)).toBe(0);
  await page.mouse.up();
  await expect(goal).not.toBeChecked();

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
  await expect(goal).toBeChecked();
});

test("a key that is held down presses once", async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.textContent = "Count";
    button.onclick = () =>
      (button.dataset.count = `${+(button.dataset.count ?? 0) + 1}`);
    document.body.append(button);
    button.focus();
  });
  const button = page.getByRole("button", { name: "Count" });
  for (const key of ["Enter", "Space"]) {
    await button.evaluate((node) => delete node.dataset.count);
    for (let i = 0; i < 4; i++) await page.keyboard.down(key);
    await expect.poll(() => tint(button)).toBe(1);
    await page.keyboard.up(key);
    await expect(button).toHaveAttribute("data-count", "1");
    await expect.poll(() => tint(button)).toBe(0);
  }
});

test("a finger that pans away presses nothing", async ({
  app,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chrome can move a finger");
  const { page } = app;
  await app.open();
  await app.setup.suggest();
  const goal = page.getByRole("radio", { name: /^Specialize/ });
  const row = label(goal);
  const { x, y } = await centre(row);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, dy?: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: dy === undefined ? [] : [{ x, y: y + dy }],
    });
  await touch("touchStart", 0);
  await expect.poll(() => tint(row)).toBe(1);
  await touch("touchMove", 12);
  await touch("touchMove", 40);
  await expect.poll(() => tint(row)).toBe(0);
  await touch("touchEnd");
  await expect(goal).not.toBeChecked();
});

test("a touch shows no focus ring and a keyboard shows one", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.choose("Goal", "Specialize");
  await setup.next("Specialize");
  const chip = setup.focusTile("Side delts");
  await chip.tap();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(chip).toHaveCSS("outline-style", "none");

  await page.keyboard.press("Tab");
  const focused = page.locator(":focus");
  await expect(focused).toHaveCSS("outline-style", "solid");
  await expect(focused).toHaveCSS("outline-width", "2px");
});

test("one plate travels to the last answer, even when tapped mid-move", async ({
  app,
}) => {
  const { page, setup } = app;
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  const group = page.getByRole("radiogroup", { name: "Days per week" });
  const plate = group.locator(".ui-plate");
  await expect(plate).toHaveCount(1);
  const cells = group.locator("label");
  const widths = () =>
    cells.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().x));
  const before = await widths();

  const first = await centre(cells.first());
  const last = await centre(cells.last());
  for (const { x, y } of [first, last, first, last, first])
    await page.touchscreen.tap(x, y);

  await expect(group.getByRole("radio").first()).toBeChecked();
  await expect
    .poll(async () => {
      const a = (await plate.boundingBox())!;
      const b = (await cells.first().boundingBox())!;
      return Math.abs(a.x + a.width / 2 - (b.x + b.width / 2));
    })
    .toBeLessThan(1);
  // Labels hold still while the plate moves.
  expect(await widths()).toEqual(before);
});

test.describe("with motion", () => {
  test.use({
    reducedMotion: "no-preference",
    contextOptions: { reducedMotion: "no-preference" },
  });
  test("the outline waits for the plate and never crosses a word", async ({
    app,
  }) => {
    const { page, setup } = app;
    await app.open();
    await setup.suggest();
    await setup.next("Set muscle priorities");
    await setup.next("Plan your time");
    const group = page.getByRole("radiogroup", { name: "Days per week" });
    // The two animations are held and set to one moment at a time. Watching them
    // run would measure how busy the machine is as well.
    const { late, frames } = await group.evaluate(async (node) => {
      const plate = node.querySelector(".ui-plate")!;
      const cell = node.querySelectorAll("label")[4];
      cell.click();
      const all = node.getAnimations({ subtree: true });
      const move = all.find(
        (a) =>
          a instanceof CSSTransition && a.transitionProperty === "transform",
      );
      const ring = all.find(
        (a) =>
          a instanceof CSSAnimation &&
          a.animationName === "ui-ring" &&
          // WebKit has one for the other cells as well.
          (a.effect as KeyframeEffect).target === cell,
      );
      if (!move || !ring) throw new Error("The plate or the outline jumped");
      await Promise.all([move.ready, ring.ready]);
      // How much later than the plate the browser really started the outline.
      const late = Number(ring.startTime) - Number(move.startTime);
      move.pause();
      ring.pause();
      const seen: { away: number; outline: number; plate: string }[] = [];
      for (let time = 0; time <= 300; time += 5) {
        move.currentTime = time;
        ring.currentTime = time - late;
        const a = plate.getBoundingClientRect();
        const b = cell.getBoundingClientRect();
        const outline = getComputedStyle(cell, "::before");
        // One that is not there has an opacity of 1 too.
        if (outline.content === "none") throw new Error("There is no outline");
        seen.push({
          away: Math.abs(a.x + a.width / 2 - (b.x + b.width / 2)),
          outline: Number(outline.opacity),
          plate: getComputedStyle(plate, "::before").boxShadow,
        });
      }
      return { late, frames: seen };
    });
    expect(Math.abs(late)).toBeLessThan(17);
    expect(new Set(frames.map(({ plate }) => plate))).toEqual(
      new Set(["none"]),
    );
    expect(frames.some(({ away }) => away > 20)).toBe(true);
    for (const { away, outline } of frames)
      if (outline > 0) expect(away).toBeLessThan(6);
    expect(frames.at(-1)).toMatchObject({ outline: 1 });
    expect(frames.at(-1)!.away).toBeLessThan(1);
  });
});

test("weekdays keep full targets and a mark at 320 px", async ({ app }) => {
  const { page, setup } = app;
  await page.setViewportSize({ width: 320, height: 568 });
  await app.open();
  await setup.suggest();
  await setup.next("Set muscle priorities");
  await setup.next("Plan your time");
  const toggle = page.getByRole("switch", { name: /Choose weekdays/ });
  const row = label(toggle);
  await row.scrollIntoViewIfNeeded();
  const before = await row.boundingBox();
  await row.tap();
  await expect(toggle).toBeChecked();
  // What the switch reveals opens below it, not under the thumb.
  expect(await row.boundingBox()).toEqual(before);

  const wednesday = page.getByRole("checkbox", { name: "Wednesday" });
  const days = page.locator(".ui-day");
  await expect(days).toHaveCount(7);
  for (const day of await days.all()) {
    const box = (await day.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(43.99);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // Chosen is said with a mark as well as a colour.
  const mark = label(wednesday).locator(".ui-mark > svg");
  await expect(mark).toHaveCSS("opacity", "0");
  await label(wednesday).tap();
  await expect(wednesday).toBeChecked();
  await expect(mark).toHaveCSS("opacity", "1");
});

test.describe("with reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("a choice lands without moving", async ({ app }) => {
    const { page } = app;
    await app.open();
    await app.setup.suggest();
    const goal = page.getByRole("radio", { name: /^Specialize/ });
    await label(goal).tap();
    await expect(goal).toBeChecked();
    expect(await animations(page)).toBe(0);
  });
});
