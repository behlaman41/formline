// Layout, touch-target, notice-tone and focus-return checks for account screens.
import { mkdir } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import {
  type AccountServer,
  Device,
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
  await second.signIn();
  await expect(second.page.getByRole("navigation")).toBeVisible();
}

withAccounts(
  "signed-out screens fit 320 and 390 and keep 44px targets",
  async ({ site, page, browser }) => {
    const app = new Device(page, site.url);
    // A site that takes new accounts, without needing an admin's passkey.
    const answer = (signUp: string | null) => {
      site.fault = ({ url }) =>
        url === "/healthz"
          ? { status: 200, body: { status: "ok", degraded: [], signUp } }
          : url === "/api/join/invite"
            ? { status: 200, body: { invitedBy: null } }
            : url === "/api/recover/options"
              ? {
                  status: 200,
                  body: { options: { user: { displayName: "Zoë" } } },
                }
              : undefined;
    };

    // Clean device first: welcome empty, filled, sign-in, sign-in failed hint, closed, full.
    answer("open");
    await app.open();
    await expect(app.welcome).toBeVisible();
    for (const width of [320, 390]) {
      const height = width === 320 ? 568 : 844;
      await page.setViewportSize({ width, height });
      answer("open");
      await page.goto(`${site.url}#/create`);
      await expect(app.heading("Create account")).toBeVisible();
      await expect(app.button("Create account")).toBeEnabled();
      await checkGeometry(page, `welcome-empty@${width}`);
      await expect(app.button("Create account")).toBeInViewport({ ratio: 1 });

      // Filled create form.
      const nameInput = page.getByRole("textbox", { name: "Your name" });
      await nameInput.fill("Maya");
      await expect(app.button("Create account")).toBeEnabled();
      await checkGeometry(page, `welcome-filled@${width}`);

      // Simulated on-screen keyboard height: name field and button stay reachable.
      await page.setViewportSize({ width, height: width === 320 ? 340 : 420 });
      await nameInput.scrollIntoViewIfNeeded();
      await expect(nameInput).toBeInViewport();
      await app.button("Create account").scrollIntoViewIfNeeded();
      await expect(app.button("Create account")).toBeInViewport();
      await checkGeometry(page, `welcome-keyboard@${width}`);
      await page.setViewportSize({ width, height });

      // Sign-in view + failed passkey hint.
      await app.button("Sign in").click();
      await expect(app.heading("Sign in")).toBeVisible();
      await checkGeometry(page, `welcome-signin@${width}`);
      site.fault = ({ url }) =>
        url === "/healthz"
          ? {
              status: 200,
              body: { status: "ok", degraded: [], signUp: "open" },
            }
          : url === "/api/sign-in/options"
            ? { status: 400, body: { error: "passkey_rejected" } }
            : undefined;
      await app.button("Sign in with a passkey").click();
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(
        page.getByText("No passkey for Formline on this device?"),
      ).toBeVisible();
      await expect(app.button("Create account")).toBeVisible();
      await checkGeometry(page, `welcome-signin-failed@${width}`);
    }

    for (const width of [320, 390])
      for (const state of ["closed", "full"]) {
        await page.setViewportSize({
          width,
          height: width === 320 ? 568 : 844,
        });
        answer(state);
        await page.goto(`${site.url}#/today`);
        await page.reload();
        await expect(app.welcome).toBeVisible();
        await expect(page.getByRole("textbox")).toHaveCount(0);
        await expect(app.button("Sign in")).toBeVisible();
        await checkGeometry(page, `${state}@${width}`);
      }

    // Unsupported browser screen (no PublicKeyCredential).
    const noPasskeyContext = await browser.newContext();
    try {
      const noPasskeyPage = await noPasskeyContext.newPage();
      await noPasskeyPage.addInitScript(() => {
        Reflect.deleteProperty(window, "PublicKeyCredential");
      });
      const noPasskey = new Device(noPasskeyPage, site.url);
      answer("open");
      await noPasskey.open();
      await expect(
        noPasskey.heading("This browser can’t use passkeys"),
      ).toBeVisible();
      for (const width of [320, 390]) {
        await noPasskeyPage.setViewportSize({
          width,
          height: width === 320 ? 568 : 844,
        });
        await checkGeometry(noPasskeyPage, `welcome-unsupported@${width}`);
      }
    } finally {
      await noPasskeyContext.close();
    }

    // A log on the device adds the backup link to every screen.
    answer(null);
    await app.openWithoutAccounts();
    await app.setup.shortPlan(1);
    await app.saved();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      answer("open");
      await app.forgetNoAccounts();
      await page.reload();
      await expect(app.welcome).toBeVisible();
      await expect(
        app.button("Download a backup of this device’s log"),
      ).toBeVisible();
      await checkGeometry(page, `welcome-backup@${width}`);
      // The primary action is in view without scrolling.
      await expect(app.button("Create account")).toBeInViewport({ ratio: 1 });

      for (const [hash, title] of [
        ["join/abc", "Join Formline"],
        ["recover/abc", "Recover Zoë’s account"],
        ["signin", "Sign in"],
        ["create", "Create account"],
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

      for (const state of ["closed", "full"]) {
        answer(state);
        await page.goto(`${site.url}#/today`);
        await page.reload();
        // The log stays open, with the reason why it is not backed up.
        await expect(
          page.getByRole("complementary", { name: "Account notice" }),
        ).toContainText("isn’t being backed up");
        await checkGeometry(page, `${state}-with-log@${width}`);
      }

      // While nobody can sign in, the app is open, and Settings says so.
      answer(null);
      await page.reload();
      await app.tab("Settings");
      await expect(app.region("Account")).toBeVisible();
      await checkGeometry(page, `settings-signed-out@${width}`);
      await page.goto(`${site.url}#/today`);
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
      await ann.button("Admin").click();
      await expect(ann.heading("Admin")).toBeVisible();
      await expect(
        ann
          .region("New accounts")
          .getByRole("switch", { name: "Anyone can create an account" }),
      ).toBeVisible();
      await expect(ann.region("People").getByRole("listitem")).toHaveCount(1);
      await checkGeometry(ann.page, `people-switch-open@${width}`);
      await ann.button("Settings").click();
    }

    // Check toggled admin sign-up switch geometry as well, then restore it.
    await ann.page.setViewportSize({ width: 320, height: 568 });
    await ann.button("Admin").click();
    const signUpSwitch = ann
      .region("New accounts")
      .getByRole("switch", { name: "Anyone can create an account" });
    await signUpSwitch.click();
    await expect(signUpSwitch).not.toBeChecked();
    await checkGeometry(ann.page, "people-switch-closed@320");
    await signUpSwitch.click();
    await expect(signUpSwitch).toBeChecked();
    await ann.button("Settings").click();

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
      .getByRole("button", { name: /Added|Last used/ });
    await renameKey.click();
    await expect(ann.sheet("Passkey")).toBeVisible();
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

    const restore = ann
      .region("Earlier copies")
      .getByRole("button", { name: /^Restore this copy/ });
    await restore.click();
    await expect(ann.sheet("Restore this copy?")).toBeVisible();
    await checkGeometry(ann.page, "sheet-restore-copy");
    await ann
      .sheet("Restore this copy?")
      .getByRole("button", { name: "Cancel" })
      .click();
    await expect(restore).toBeFocused();

    const signOut = ann
      .region("Sign out")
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

    // Focus returns on People page sheets (Create invite, Recovery link).
    await ann.button("Settings").click();
    await ann.button("Admin").click();
    const createInvite = ann.button("Create invite");
    await createInvite.click();
    await expect(ann.sheet("Create invite")).toBeVisible();
    await checkGeometry(ann.page, "sheet-invite-words");
    await ann.page.keyboard.press("Escape");
    await expect(createInvite).toBeFocused();
    await createInvite.click();
    await ann.button("Create link").click();
    await expect(ann.sheet("Send invite")).toBeVisible();
    await checkGeometry(ann.page, "sheet-invite-link");
    await ann.page.keyboard.press("Escape");
    await expect(ann.sheet("Close without sending?")).toBeVisible();
    await checkGeometry(ann.page, "sheet-invite-unsent");
    await ann.button("Withdraw invite").click();
    await expect(createInvite).toBeFocused();

    const createRecovery = ann.button("Recovery link for Owner");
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
    const conflict = laptop.sheet("Choose what to keep");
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
    // Settings has a button of its own for it.
    await laptop.tab("Plan");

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
    await laptop.tab("Settings");
    const settingsChoose = laptop.button("Choose what to keep");
    await settingsChoose.click();
    await expect(conflict).toBeVisible();
    await conflict.getByRole("button", { name: "Decide later" }).click();
    await expect(settingsChoose).toBeFocused();

    // Signed out, neither the log nor the copy that replacing it left is offered.
    await settingsChoose.click();
    await expect(conflict).toBeVisible();
    await laptop.downloading(() =>
      conflict.getByRole("button", { name: "Use the account’s log" }).click(),
    );
    await expect(conflict).toBeHidden();
    await laptop.signOut();
    await expect(laptop.button(/^Download/)).toHaveCount(0);
    for (const width of [320, 390]) {
      await laptop.page.setViewportSize({
        width,
        height: width === 320 ? 568 : 844,
      });
      await checkGeometry(laptop.page, `welcome-left@${width}`);
    }
  },
);

withAccounts(
  "capture welcome and sign-up screenshots for design review",
  async ({ site, device, browser, browserName }) => {
    withAccounts.skip(
      process.env.CAPTURE_ACCOUNT_SHOTS !== "1" || browserName !== "chromium",
      "only runs when CAPTURE_ACCOUNT_SHOTS=1 on Chrome",
    );
    const dir = "design/v5/accounts";
    await mkdir(dir, { recursive: true });

    const answer = (signUp: string | null) => {
      site.fault = ({ url }) =>
        url === "/healthz"
          ? { status: 200, body: { status: "ok", degraded: [], signUp } }
          : undefined;
    };

    const viewports = [
      [320, 568],
      [390, 844],
    ] as const;

    // 1. Clean welcome states: empty, filled, sign-in, sign-in failed, closed, full.
    const fresh = await device();
    answer("open");
    await fresh.open();
    await expect(fresh.welcome).toBeVisible();

    for (const [width, height] of viewports) {
      await fresh.page.setViewportSize({ width, height });
      answer("open");
      await fresh.page.goto(`${site.url}#/create`);
      await fresh.page.reload();
      await expect(fresh.heading("Create account")).toBeVisible();
      await fresh.page.screenshot({
        path: `${dir}/welcome-empty-${width}.png`,
      });

      await fresh.page.getByRole("textbox", { name: "Your name" }).fill("Maya");
      await expect(fresh.button("Create account")).toBeEnabled();
      await fresh.page.screenshot({
        path: `${dir}/welcome-filled-${width}.png`,
      });

      await fresh.button("Sign in").click();
      await expect(fresh.heading("Sign in")).toBeVisible();
      await fresh.page.screenshot({
        path: `${dir}/welcome-signin-${width}.png`,
      });

      site.fault = ({ url }) =>
        url === "/healthz"
          ? {
              status: 200,
              body: { status: "ok", degraded: [], signUp: "open" },
            }
          : url === "/api/sign-in/options"
            ? { status: 400, body: { error: "passkey_rejected" } }
            : undefined;
      await fresh.button("Sign in with a passkey").click();
      await expect(fresh.page.getByRole("alert")).toBeVisible();
      await expect(fresh.button("Create account")).toBeVisible();
      await fresh.page.screenshot({
        path: `${dir}/welcome-signin-failed-${width}.png`,
      });

      for (const state of ["closed", "full"] as const) {
        answer(state);
        await fresh.page.goto(`${site.url}#/today`);
        await fresh.page.reload();
        await expect(fresh.welcome).toBeVisible();
        await fresh.page.screenshot({
          path: `${dir}/welcome-${state}-${width}.png`,
        });
      }
    }

    // 2. Unsupported browser.
    const noPasskeyContext = await browser.newContext();
    try {
      const noPasskeyPage = await noPasskeyContext.newPage();
      await noPasskeyPage.addInitScript(() => {
        Reflect.deleteProperty(window, "PublicKeyCredential");
      });
      const noPasskey = new Device(noPasskeyPage, site.url);
      answer("open");
      await noPasskey.open();
      await expect(
        noPasskey.heading("This browser can’t use passkeys"),
      ).toBeVisible();
      for (const [width, height] of viewports) {
        await noPasskeyPage.setViewportSize({ width, height });
        await noPasskeyPage.screenshot({
          path: `${dir}/welcome-unsupported-${width}.png`,
        });
      }
    } finally {
      await noPasskeyContext.close();
    }

    // 3. Device with training showing the backup link.
    const trained = await device();
    answer(null);
    await trained.openWithoutAccounts();
    await trained.setup.shortPlan(1);
    await trained.saved();
    answer("open");
    await trained.forgetNoAccounts();
    await trained.page.reload();
    await expect(trained.welcome).toBeVisible();
    await expect(
      trained.button("Download a backup of this device’s log"),
    ).toBeVisible();
    for (const [width, height] of viewports) {
      await trained.page.setViewportSize({ width, height });
      await trained.page.screenshot({
        path: `${dir}/welcome-backup-${width}.png`,
      });
    }

    // 4. Real server: admin switch on People page + device with kept copies.
    site.fault = () => undefined;
    const ann = await device();
    await owner(site, ann);
    await ann.button("Admin").click();
    await expect(ann.heading("Admin")).toBeVisible();
    await expect(
      ann
        .region("New accounts")
        .getByRole("switch", { name: "Anyone can create an account" }),
    ).toBeVisible();
    for (const [width, height] of viewports) {
      await ann.page.setViewportSize({ width, height });
      await ann.page.screenshot({
        path: `${dir}/welcome-people-switch-${width}.png`,
      });
    }

    // Create a kept copy on a second device, which nobody is offered signed out.
    const second = await device();
    await ann.passkeys.copyTo(second.passkeys);
    await second.openWithoutAccounts();
    const secondDays = await second.setup.shortPlan(1);
    await second.train(secondDays[0], "50");
    await second.saved();
    await second.forgetNoAccounts();
    await second.page.reload();
    await second.signIn();
    const prompt = second.sheet("Choose what to keep");
    await expect(prompt).toBeVisible();
    await second.downloading(() =>
      prompt.getByRole("button", { name: "Use the account’s log" }).click(),
    );
    await expect(prompt).toBeHidden();
    await second.signOut();
    await expect(second.button(/^Download/)).toHaveCount(0);
    for (const [width, height] of viewports) {
      await second.page.setViewportSize({ width, height });
      await checkGeometry(second.page, `welcome-left@${width}`);
      await second.page.screenshot({
        path: `${dir}/welcome-left-${width}.png`,
      });
    }
  },
);
