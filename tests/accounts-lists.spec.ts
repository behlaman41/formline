// Lists on Account and People: late answers, answers out of order, changes.
import type { Page } from "@playwright/test";
import {
  type AccountServer,
  type Device,
  expect,
  test,
} from "./support/accounts";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Only Chrome has a passkey authenticator for tests",
);

/** Holds answers back, by the end of their address. */
async function late(page: Page, waits: Record<string, number>) {
  for (const [path, ms] of Object.entries(waits))
    await page.route(`**/api/${path}`, async (route) => {
      if (route.request().method() === "GET")
        await new Promise((done) => setTimeout(done, ms));
      await route.continue().catch(() => {});
    });
}

/** Everything that moves after it was first seen, by its text. */
async function watch(page: Page) {
  await page.evaluate(() => {
    const seen = new Map<Element, number>();
    const moved: string[] = [];
    Object.assign(window, { moved });
    const look = () => {
      const pane = document.querySelector("main .fl-scroll, main");
      for (const el of document.querySelectorAll<HTMLElement>(
        "main :is(h1, h2, button, li)",
      )) {
        const y = el.getBoundingClientRect().top + (pane?.scrollTop ?? 0);
        const was = seen.get(el);
        if (was !== undefined && Math.abs(was - y) > 1)
          moved.push(`${el.innerText.slice(0, 30)}: ${was} to ${y}`);
        seen.set(el, y);
      }
      requestAnimationFrame(look);
    };
    look();
  });
}
const moved = (page: Page) =>
  page.evaluate(() => Reflect.get(window, "moved") as string[]);

async function admin(site: AccountServer, device: () => Promise<Device>) {
  const ann = await device();
  await ann.join(site.firstLink, "Owner");
  const [day] = await ann.setup.shortPlan(1);
  await ann.train(day);
  await ann.expectStatus(/^Backed up/);
  return ann;
}

for (const [name, passkeys] of [
  ["out of order", 1500],
  ["after a long wait", 4500],
] as const)
  test(`nothing on Account moves when lists come ${name}`, async ({
    site,
    device,
  }) => {
    const ann = await admin(site, device);
    await late(ann.page, { passkeys, sessions: 900, "sync/revisions": 300 });
    await ann.tab("Settings");
    await ann.button("Manage account").click();
    await expect(ann.heading("Account")).toBeVisible();
    await watch(ann.page);
    // Leaving does not have to wait for any of it.
    await expect(ann.button("Sign out")).toBeVisible({ timeout: 1000 });
    await expect(ann.button("Delete account")).toBeVisible({ timeout: 9000 });
    await expect(ann.region("Passkeys").getByRole("listitem")).toHaveCount(1);
    await ann.page.waitForTimeout(300);
    expect(await moved(ann.page)).toEqual([]);
  });

test("an invite made while the list is loading is in the list", async ({
  site,
  device,
}) => {
  const ann = await admin(site, device);
  let held = 0;
  // The first answer is from before the invite, and comes after it.
  await ann.page.route("**/api/invites", async (route) => {
    if (route.request().method() === "GET" && !held++) {
      const answer = await route.fetch();
      await new Promise((done) => setTimeout(done, 2500));
      return route.fulfill({ response: answer }).catch(() => {});
    }
    return route.continue();
  });
  await ann.tab("Settings");
  await ann.button("Invites and people").click();
  await ann.button("Create invite").click();
  await ann.sheet("Invite link").getByRole("button", { name: "Close" }).click();
  const listed = ann.page.getByRole("button", { name: /^Withdraw the invite/ });
  await expect(listed).toHaveCount(1);
  // The old answer does not take it away again.
  await ann.page.waitForTimeout(2600);
  await expect(listed).toHaveCount(1);
});

test("nothing on People moves when lists come out of order", async ({
  site,
  device,
}) => {
  const ann = await admin(site, device);
  await ann.button("Invites and people").click();
  for (let made = 1; made <= 2; made++) {
    await ann.button("Create invite").click();
    await ann
      .sheet("Invite link")
      .getByRole("button", { name: "Close" })
      .click();
    await expect(
      ann.page.getByRole("button", { name: /^Withdraw the invite/ }),
    ).toHaveCount(made);
  }
  await late(ann.page, { "sign-up/settings": 1500, invites: 900 });
  await ann.tab("Settings");
  await ann.button("Invites and people").click();
  await expect(ann.heading("Invites and people")).toBeVisible();
  await watch(ann.page);
  await expect(ann.region("People").getByRole("listitem")).toHaveCount(1);
  await ann.page.waitForTimeout(300);
  expect(await moved(ann.page)).toEqual([]);
});
