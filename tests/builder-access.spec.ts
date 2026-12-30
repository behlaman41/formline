import type { Locator } from "@playwright/test";
import type { App } from "./support/app";
import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import { expectAccess, troubles } from "./support/builder-access";
import { expect, test } from "./support/test";

/**
 * Every kind of screen in the builder, on both phones and at both text sizes:
 * each control can be hit over 44 × 44 px and at its corners, no word is cut
 * or faint, and titles and labels grow with the text.
 */
const phones = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];
/** With " 6" after it, the 40 characters that a name can have. */
const LONG = "Heavy upper body with extra rear delts";
/** Their doses end in "a side", which makes them the longest there are. */
const ONE_SIDE = ["One-Arm Dumbbell Row", "Cable Lateral Raise"];

// Every control of a long list is scrolled to, on several screens in a row.
test.describe.configure({ timeout: 120_000 });

async function start(app: App, text: string) {
  await app.open();
  await app.page.evaluate(
    (text) => (document.documentElement.style.fontSize = text),
    text,
  );
  return new BuilderScreen(app);
}

async function close(sheet: Locator) {
  await sheet.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(sheet.page().getByRole("dialog")).toHaveCount(0);
}

for (const viewport of phones)
  for (const text of ["100%", "200%"])
    test.describe(`${viewport.width} px at ${text} text`, () => {
      test.use({ viewport });

      test("the ways in", async ({ app }) => {
        const { page } = app;
        const builder = await start(app, text);
        await expect(builder.start).toBeEnabled();
        await expectAccess(page, "First setup screen");
        await builder.tap(builder.start);
        const count = app.sheet("How many days?");
        await expect(count).toBeVisible();
        await expectAccess(page, "How many days");
        await count.getByRole("button", { name: "4 days", exact: true }).tap();
        await builder.pick(UPPER.slice(0, 1));
        await builder.kept();
        await builder.tap(builder.back);
        await expect(app.button("Resume split · 1 of 4 days")).toBeVisible();
        await expectAccess(page, "Resume");
        await builder.tap(app.button("Start the draft over"));
        await expect(app.sheet("Start the draft over?")).toBeVisible();
        await expectAccess(page, "Start over");
      });

      test("Lifts", async ({ app }) => {
        const { page } = app;
        const builder = await start(app, text);
        await builder.open(2);
        await expectAccess(page, "Lifts of an empty day");
        // Side by side at every text size, to leave the room to the lifts.
        const tops = await page
          .getByRole("radiogroup", { name: "Find lifts by" })
          .locator("label")
          .evaluateAll((all) =>
            all.map((label) => Math.round(label.getBoundingClientRect().top)),
          );
        expect(tops).toHaveLength(3);
        expect(new Set(tops).size).toBe(1);
        await builder.tap(app.button("More"));
        const names = app.sheet("Name this day");
        await expect(names).toBeVisible();
        await expectAccess(page, "Name this day");
        await close(names);

        // One lift that was there before, and one that is picked now.
        await builder.shape("Upper");
        await builder.pick(UPPER.slice(0, 1));
        await builder.tap(builder.toDay);
        await builder.tap(builder.toLifts);
        await expect(builder.row(UPPER[0])).toContainText("In day");
        await builder.pick(UPPER.slice(1, 2));
        await expectAccess(page, "Lifts of a day in progress");
        await builder.tap(app.button("Day options"));
        const options = app.sheet("Day options");
        await expect(options).toBeVisible();
        await expectAccess(page, "Day options");
        await close(options);

        await builder.tap(builder.filter("Muscle"));
        await expect(app.button("Chest")).toBeVisible();
        await expectAccess(page, "Muscles");
        await builder.tap(app.button("Chest"));
        await expect(app.button("All muscles")).toBeVisible();
        await expectAccess(page, "Lifts of a muscle");
      });

      test("Day and the editor", async ({ app }) => {
        const { page } = app;
        const builder = await start(app, text);
        await builder.open(2);
        await builder.shape("Upper");
        await builder.pick(UPPER.slice(0, 3));
        await builder.tap(builder.toDay);
        await expectAccess(page, "Day");
        await builder.tap(app.button("Reorder"));
        await expectAccess(page, "Reorder, choosing a lift");
        await builder.tap(builder.row(UPPER[0]));
        const third = app.button(/^Position 3, now /);
        await expect(third).toBeVisible();
        await expectAccess(page, "Reorder, choosing a place");
        await builder.tap(third);
        await expect(app.button("Undo")).toBeVisible();
        await expectAccess(page, "Day with Undo");

        const [, name] = UPPER;
        const sheet = await builder.edit(name);
        await expectAccess(page, "Editor");
        for (const [open, title] of [
          ["Swap", `Swap ${name}`],
          ["Move to day", `Move ${name}`],
        ]) {
          await builder.tap(
            sheet.getByRole("button", { name: open, exact: true }),
          );
          const view = app.sheet(title);
          await expect(view).toBeVisible();
          await expectAccess(page, `Editor, ${open}`);
          // A day can say what it has for the back.
          await builder.tap(
            view.getByRole("button", { name: "Back", exact: true }),
          );
          await expect(sheet).toBeVisible();
        }
      });

      test("a day of lifts for one side at a time", async ({ app }) => {
        const { page } = app;
        const builder = await start(app, text);
        await builder.open(2);
        for (const name of ONE_SIDE) {
          await builder.find(name);
          await builder.pick([name]);
          await builder.search.press("Enter");
        }
        await builder.tap(builder.toDay);
        for (const name of ONE_SIDE)
          await expect(builder.row(name)).toContainText("a side");
        await expectAccess(page, "Day, one side at a time");
      });

      test("Week and its sheets", async ({ app }) => {
        const { page } = app;
        const builder = await start(app, text);
        await builder.open(3);
        await builder.shape("Upper");
        // Far too long, so there is something to say about it.
        await builder.pick([...UPPER, ...LOWER]);
        await builder.tap(builder.day(2));
        await builder.shape("Lower");
        await builder.pick(LOWER.slice(0, 1));
        await builder.tap(builder.week);
        await expect(app.region("Worth a look")).toBeVisible();
        const also = page
          .locator("summary")
          .filter({ hasText: "Also trained" });
        await builder.tap(also);
        await expectAccess(page, "Week");

        // Day 3 has nothing in it.
        await builder.tap(builder.save);
        await expect(page.getByRole("alert")).toContainText("Day 3");
        await expectAccess(page, "Week that cannot be saved");

        await builder.tap(app.button("Reorder or remove"));
        await expectAccess(page, "Week, choosing a day");
        await builder.tap(app.button(/^Upper, now /));
        await expect(app.button(/^Move Upper to 2, now /)).toBeVisible();
        await expectAccess(page, "Week, choosing its place");
        await builder.tap(app.button("Done"));

        await builder.tap(builder.muscle("Chest"));
        const chest = app.sheet("Chest");
        await expect(chest).toBeVisible();
        await expectAccess(page, "Sets of a muscle");
        await close(chest);
        await builder.tap(app.button(/^Training settings/));
        const settings = app.sheet("Training settings");
        await expect(settings).toBeVisible();
        await expectAccess(page, "Training settings");

        // Each page that the settings lead to, and back.
        const back = async (view: Locator) => {
          await builder.tap(view.getByRole("button", { name: "Back" }));
          await expect(settings).toBeVisible();
        };
        await builder.tap(
          settings.getByRole("button", { name: /^Benches, racks/ }),
        );
        const stations = app.sheet("Benches, racks and stations");
        await expect(stations).toBeVisible();
        await expectAccess(page, "Benches, racks and stations");
        await back(stations);
        await builder.tap(
          settings
            .getByRole("region", { name: "Goal", exact: true })
            .getByRole("button"),
        );
        const priorities = app.sheet("Muscle priorities");
        await expect(priorities).toBeVisible();
        await expectAccess(page, "Muscle priorities");
        await back(priorities);

        await builder.tap(
          settings.getByRole("button", { name: /^Lifts to avoid/ }),
        );
        const avoid = app.sheet("Lifts to avoid");
        const search = avoid.getByRole("searchbox", {
          name: "Search lifts to avoid",
          exact: true,
        });
        await expect(search).toBeVisible();
        // While it is empty, what it says has to fit as well.
        await expect(search).toHaveValue("");
        await expect(search).toHaveAttribute("placeholder", "Lift or muscle");
        await expectAccess(page, "Lifts to avoid");
        // It finds both of the things it says.
        const group = (name: string) =>
          avoid.getByRole("heading", { name, exact: true });
        await search.fill("chest");
        await expect(group("Chest")).toBeVisible();
        await expect(group("Quads")).toHaveCount(0);
        await search.fill("back squat");
        await expect(
          avoid.getByRole("checkbox", { name: "Back Squat", exact: true }),
        ).toBeVisible();
        await expect(group("Chest")).toHaveCount(0);
        await expectAccess(page, "Lifts to avoid, searched");
        await back(avoid);

        // Side by side a plate marks the answer. In large text the answers are
        // one below the other, and the chosen one has to show it by itself.
        const experience = settings.getByRole("radiogroup", {
          name: "Lifting experience",
        });
        const answers = ["Beginner", "Intermediate", "Advanced"];
        const answer = (name: string) =>
          experience.locator("label").filter({ hasText: name });
        const expectChosen = async (chosen: string) => {
          for (const name of answers) {
            const radio = experience.getByRole("radio", { name, exact: true });
            await expect(radio).toBeChecked({ checked: name === chosen });
            if (text === "200%")
              await expect(answer(name)).toHaveCSS(
                "box-shadow",
                name === chosen ? /inset/ : "none",
              );
          }
        };
        await builder.reach(experience);
        const plate = experience.locator(".ui-plate");
        if (text === "200%") {
          await expect(plate).toBeHidden();
          const boxes = await Promise.all(
            answers.map(async (name) => (await answer(name).boundingBox())!),
          );
          for (const [i, box] of boxes.slice(1).entries()) {
            expect(box.x).toBeCloseTo(boxes[i].x, 0);
            expect(box.y).toBeGreaterThanOrEqual(
              boxes[i].y + boxes[i].height - 1,
            );
          }
        } else await expect(plate).toBeVisible();
        await expectChosen("Intermediate");
        await builder.tap(answer("Advanced"));
        await expectChosen("Advanced");
        await expectAccess(page, "Training settings, another experience");
        await builder.tap(
          settings.getByRole("button", { name: "Done", exact: true }),
        );
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(app.button(/^Training settings/)).toContainText(
          "Advanced",
        );
      });

      test("six days with long names", async ({ app }) => {
        const { page } = app;
        const builder = await start(app, text);
        await builder.open(6);
        for (const n of [6, 1]) {
          await builder.tap(builder.day(n));
          await builder.pick(UPPER.slice(0, 1));
          await builder.tap(app.button(/^Rename /));
          const sheet = app.sheet("Name this day");
          await sheet
            .getByRole("textbox", { name: "Or your own name" })
            .fill(`${LONG} ${n}`);
          await builder.tap(app.button("Save name"));
          await expect(app.heading(`${LONG} ${n}`)).toBeVisible();
        }
        await expectAccess(page, "Lifts, six days");
        await builder.tap(builder.toDay);
        await expectAccess(page, "Day, six days");
        await builder.tap(builder.week);
        await expect(builder.save).toBeVisible();
        await expectAccess(page, "Week, six days");
        await builder.tap(builder.weekDay("Day 2"));
        await builder.tap(app.button("Copy from…"));
        await expect(app.sheet("Copy a day")).toBeVisible();
        await expectAccess(page, "Copy a day");
      });

      test("Search, and a lift that is not in the library", async ({ app }) => {
        const { page } = app;
        const builder = await start(app, text);
        await builder.open(2);
        await builder.tap(builder.filter("Search"));
        // Enter puts the keyboard away, so everything below is there.
        await builder.search.press("Enter");
        await expectAccess(page, "Search with nothing typed");
        await builder.find("curl");
        await builder.search.press("Enter");
        await expect(app.button("Clear search")).toBeVisible();
        await expectAccess(page, "Search results");

        await builder.find("belt squat");
        await builder.search.press("Enter");
        await builder.tap(app.button(/^Keep ‘Belt squat’ in draft/));
        await expect(builder.week).toContainText("1 lift uncounted");
        await expectAccess(page, "Search, kept in draft");
        await builder.tap(builder.toDay);
        await builder.tap(app.button(/^Belt squat/));
        await expect(app.sheet("Belt squat")).toBeVisible();
        await expectAccess(page, "Choose a library lift");
      });
    });

test.describe("the checks themselves", () => {
  test.use({ viewport: phones[1] });

  test("notice each kind of damage", async ({ app }) => {
    const { page } = app;
    const builder = await start(app, "200%");
    await builder.open(2);
    await builder.pick(UPPER.slice(0, 1));
    const before = (await troubles(page)).found;
    await page.evaluate(() => {
      const all = (selector: string) =>
        document.querySelectorAll<HTMLElement>(selector);
      for (const node of all(".sb-figures")) node.style.color = "#8a948d";
      for (const node of all(".sb-filters .ui-cell"))
        node.style.fontSize = "14px";
      const [options] = all(".sb-more");
      options.style.width = "36px";
      const [action] = all(".sb-foot .ui-primary");
      const { right, bottom } = action.getBoundingClientRect();
      const cover = document.createElement("div");
      cover.style.cssText = `position:fixed;z-index:9;width:14px;height:14px;left:${right - 14}px;top:${bottom - 14}px`;
      const chart = document.createElement("div");
      chart.style.cssText =
        "position:fixed;z-index:9;top:0;left:0;pointer-events:none";
      chart.innerHTML =
        '<svg width="60" height="20"><text y="16" font-size="1rem">Shoulders</text></svg>';
      document.body.append(cover, chart);
    });
    const { found } = await troubles(page);
    const news = (kind: "small" | "corners" | "cut" | "fixed" | "faint") =>
      (found[kind] as string[])
        .filter((line) => !(before[kind] as string[]).includes(line))
        .join("\n");
    expect(news("faint")).toContain(":1");
    expect(news("fixed")).toContain("Browse");
    expect(news("small")).toContain("Day options");
    expect(news("corners")).toContain("Review day: bottom right");
    expect(news("cut")).toContain("Shoulders");
  });
});
