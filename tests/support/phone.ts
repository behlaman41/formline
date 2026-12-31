// Browsers of several people, with passkeys that work in Chrome and WebKit.
import type { BrowserContextOptions } from "@playwright/test";
import type { Device as Person } from "../../server/testing/device.ts";
import { Device, expect, test as base } from "./accounts";
import { softPasskeys } from "./soft-passkeys";

export { expect };

interface Fixtures {
  /** A browser of this person's, with their passkeys. */
  phone: (whose: Person, options?: BrowserContextOptions) => Promise<Device>;
}
export const test = base.extend<Fixtures>({
  phone: async ({ browser, contextOptions, site }, use) => {
    const opened: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    await use(async (whose, options) => {
      const context = await browser.newContext({
        ...contextOptions,
        ...options,
      });
      opened.push(context);
      const page = await context.newPage();
      await softPasskeys(page, whose.authenticator);
      return new Device(page, site.url);
    });
    for (const context of opened) await context.close();
  },
});
