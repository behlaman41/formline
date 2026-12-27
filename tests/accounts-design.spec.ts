// Layout, touch-target, notice-tone and focus-return checks for account screens.
import { expect, type Page } from "@playwright/test";
import { App } from "./support/app";
import {
  type AccountServer,
  type Device,
  test as withAccounts,
} from "./support/accounts";

withAccounts.setTimeout(120_000);

/** Every visible interactive control meets 44px minimum height, and the page never overflows horizontally. */
async function checkGeometry(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const overflow =
      document.documentElement.scrollWidth > window.innerWidth + 0.5;
    const dialog = document.querySelector("dialog[open]");
    const root: ParentNode = dialog ?? document;
    const small: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>(
      "button, a[href], input:not([type=hidden])",
    )) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.height < 43.5 || rect.width < 43.5) {
        const name = (
          el.getAttribute("aria-label") ||
          el.textContent ||
          el.tagName
        )
          .trim()
          .slice(0, 40);
        small.push(
          `${el.tagName.toLowerCase()}("${name}"): ${rect.width.toFixed(1)}x${rect.height.toFixed(1)}`,
        );
      }
    }
    return {
      overflow,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      small,
    };
  });
  expect(
    result.overflow,
    `${label}: horizontal overflow (${result.scrollWidth} > ${result.innerWidth})`,
  ).toBe(false);
  expect(result.small, `${label}: targets under 44px`).toEqual([]);
}

/** The admin, with a short plan and one workout that is backed up. */
async function owner(site: AccountServer, device: Device) {
  await device.join(site.firstLink, "Owner");
  const days = await device.setup.shortPlan(1);
  await device.train(days[0]);
  await device.expectStatus(/^Backed up/);
  return days;
}

/** A second device signed in to the same account. */
async function another(first: Device, second: Device) {
  await first.passkeys.copyTo(second.passkeys);
  await second.open();
  await second.page
    .getByRole("link", { name: "Sign in to get your training" })
    .click();
  await second.button("Sign in with a passkey").click();
  await expect(second.page.getByRole("navigation")).toBeVisible();
}

withAccounts(
  "signed-out screens fit 320 and 390, keep 44px targets, and use a calm informational strip",
  async ({ site, page }) => {
    const app = new App(page, site.url);

    for (const width of [320, 390]) {
      const height = width === 320 ? 568 : 844;
      await page.setViewportSize({ width, height });

      // Setup with SignInStrip above it.
      await app.open();
      const strip = page.getByRole("complementary", {
        name: "Account notice",
      });
      await expect(strip).toBeVisible();
      await expect(strip).toHaveAttribute("data-tone", "info");
      await expect(strip).not.toHaveClass(/\bfl-unsaved\b/);
      // The informational strip must not use the red "Not saved" background.
      const stripBg = await strip.evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      );
      expect(stripBg).not.toBe("rgb(251, 238, 234)");
      // Setup's Continue button stays inside the viewport (not pushed below the fold).
      const footBox = await app.button("Continue").boundingBox();
      expect(footBox).not.toBeNull();
      expect(footBox!.y + footBox!.height).toBeLessThanOrEqual(height + 1);
      await checkGeometry(page, `signin-strip@${width}`);

      // Join, Recover, Sign in standalone pages.
      for (const [hash, title] of [
        ["join/abc", "Join Formline"],
        ["recover/abc", "Get back into your account"],
        ["signin", "Sign in"],
      ]) {
        await page.goto(`${site.url}#/${hash}`);
        await expect(app.heading(title)).toBeVisible();
        await checkGeometry(page, `${hash}@${width}`);
      }

      // Expired / wrong invite error state.
      await page.goto(`${site.url}#/join/wrong-code`);
      await page.getByRole("textbox", { name: "Your name" }).fill("Eve");
      await app.button("Create passkey and join").click();
      await expect(page.getByRole("alert")).toBeVisible();
      await checkGeometry(page, `join-error@${width}`);
    }

    // Settings signed out at 320 and 390.
    await app.setup.shortPlan(1);
    await app.tab("Settings");
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await expect(app.region("Account")).toBeVisible();
      await checkGeometry(page, `settings-signed-out@${width}`);
    }
  },
);

withAccounts(
  "signed-in account screens, prompts and focus return hold at 320 and 390",
  async ({ site, device, browserName }) => {
    withAccounts.skip(
      browserName !== "chromium",
      "Only Chrome has a passkey authenticator for tests",
    );

    const ann = await device();
    const days = await owner(site, ann);

    // Check Settings, Manage account, and People at 320 and 390 + focus return on every sheet.
    await ann.train(days[1]);
    await ann.expectStatus(/^Backed up/);

    for (const width of [320, 390]) {
      await ann.page.setViewportSize({
        width,
        height: width === 320 ? 568 : 844,
      });
      await ann.tab("Settings");
      await expect(ann.region("Account")).toBeVisible();
      await checkGeometry(ann.page, `settings-signed-in@${width}`);

      await ann.button("Manage account").click();
      await expect(ann.heading("Account")).toBeVisible();
      await expect(
        ann.region("Earlier copies").getByRole("listitem"),
      ).toHaveCount(2);
      await checkGeometry(ann.page, `manage-account@${width}`);

      await ann.button("Settings").click();
      await ann.button("Invites and people").click();
      await expect(ann.heading("Invites and people")).toBeVisible();
      await expect(ann.region("People").getByRole("listitem")).toHaveCount(1);
      await checkGeometry(ann.page, `people@${width}`);
      await ann.button("Settings").click();
    }

    // Verify focus returns to opener after every sheet on Manage account.
    await ann.page.setViewportSize({ width: 390, height: 844 });
    await ann.manage();

    const changeName = ann.button("Change name");
    await changeName.click();
    await expect(ann.sheet("Change name")).toBeVisible();
    await checkGeometry(ann.page, "sheet-change-name");
    await ann
      .sheet("Change name")
      .getByRole("button", { name: "Close" })
      .click();
    await expect(changeName).toBeFocused();

    const renameKey = ann
      .region("Passkeys")
      .getByRole("button", { name: /^Rename/ });
    await renameKey.click();
    await expect(ann.sheet("Rename passkey")).toBeVisible();
    await ann.page.keyboard.press("Escape");
    await expect(renameKey).toBeFocused();

    const signOutAll = ann.button("Sign out everywhere");
    await signOutAll.click();
    await expect(ann.sheet("Sign out everywhere?")).toBeVisible();
    await ann
      .sheet("Sign out everywhere?")
      .getByRole("button", { name: "Cancel" })
      .click();
    await expect(signOutAll).toBeFocused();

    const goBack = ann
      .region("Earlier copies")
      .getByRole("button", { name: /^Go back to/ });
    await goBack.click();
    await expect(ann.sheet("Go back to this copy?")).toBeVisible();
    await checkGeometry(ann.page, "sheet-go-back");
    await ann
      .sheet("Go back to this copy?")
      .getByRole("button", { name: "Cancel" })
      .click();
    await expect(goBack).toBeFocused();

    const signOut = ann
      .region("Leave")
      .getByRole("button", { name: "Sign out" });
    await signOut.click();
    await expect(ann.sheet("Sign out?")).toBeVisible();
    await ann
      .sheet("Sign out?")
      .getByRole("button", { name: "Cancel" })
      .click();
    await expect(signOut).toBeFocused();

    const delAccount = ann.button("Delete account");
    await delAccount.click();
    await expect(ann.sheet("Delete your account?")).toBeVisible();
    await checkGeometry(ann.page, "sheet-delete-account");
    await ann
      .sheet("Delete your account?")
      .getByRole("button", { name: "Cancel" })
      .click();
    await expect(delAccount).toBeFocused();

    // Focus returns on People page sheets (Create invite link, Create recovery link).
    await ann.button("Settings").click();
    await ann.button("Invites and people").click();
    const createInvite = ann.button("Create invite link");
    await createInvite.click();
    await expect(ann.sheet("Invite link")).toBeVisible();
    await checkGeometry(ann.page, "sheet-invite-link");
    await ann.page.keyboard.press("Escape");
    await expect(createInvite).toBeFocused();

    const createRecovery = ann.button("Create recovery link for Owner");
    await createRecovery.click();
    await expect(ann.sheet("Let Owner back in?")).toBeVisible();
    await ann
      .sheet("Let Owner back in?")
      .getByRole("button", { name: "Cancel" })
      .click();
    await expect(createRecovery).toBeFocused();

    // Conflict prompt geometry + attention notice bar + focus return from both Choose triggers.
    const laptop = await device();
    await another(ann, laptop);
    await ann.readyOffline();
    await laptop.readyOffline();
    await site.stop();
    await ann.train(days[0], "80");
    await laptop.train(days[0], "50");
    await ann.expectStatus(/^Waiting to back up/);
    await site.start();
    await ann.button("Back up now").click();
    await ann.expectStatus(/^Backed up/);

    await laptop.tab("Settings");
    await laptop.reload();
    const conflict = laptop.sheet("Both logs have changed");
    await expect(conflict).toBeVisible();

    for (const width of [320, 390]) {
      await laptop.page.setViewportSize({
        width,
        height: width === 320 ? 568 : 844,
      });
      await checkGeometry(laptop.page, `conflict-prompt@${width}`);
    }

    await conflict.getByRole("button", { name: "Decide later" }).click();
    await expect(conflict).toBeHidden();

    const attentionBar = laptop.page.getByRole("complementary", {
      name: "Account notice",
    });
    await expect(attentionBar).toHaveAttribute("data-tone", "attention");
    await checkGeometry(laptop.page, "attention-bar@390");

    // Focus returns to "Choose" in the notice bar after closing SyncPrompt.
    const barChoose = attentionBar.getByRole("button", { name: "Choose" });
    await barChoose.click();
    await expect(conflict).toBeVisible();
    await conflict.getByRole("button", { name: "Decide later" }).click();
    await expect(barChoose).toBeFocused();

    // Focus returns to "Choose what to keep" in Settings after closing SyncPrompt.
    const settingsChoose = laptop.button("Choose what to keep");
    await settingsChoose.click();
    await expect(conflict).toBeVisible();
    await conflict.getByRole("button", { name: "Decide later" }).click();
    await expect(settingsChoose).toBeFocused();
  },
);
