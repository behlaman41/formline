import { test as base, expect, type BrowserContext } from "@playwright/test";
import { App } from "./app";
import { Server } from "./server";

interface Fixtures {
  server: Server;
  app: App;
  /** Opens Formline in a separate browser profile with no data. */
  newDevice: () => Promise<App>;
}

/** Any page error, console error or outside request fails the test. */
function watch(context: BrowserContext, origin: string) {
  const problems: string[] = [];
  context.on("weberror", (e) => {
    // WebKit gives some errors, such as a cancelled animation, no stack.
    const { name, message, stack } = e.error();
    problems.push(`page: ${stack || `${name}: ${message}`}`);
  });
  context.on("console", (m) => {
    if (m.type() !== "error") return;
    // The app asks once whether this site has accounts. With the server down
    // that question fails, and the browser reports it.
    if (m.location().url === `${origin}healthz`) return;
    problems.push(`console: ${m.text()}`);
  });
  context.on("request", (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && !url.startsWith(origin))
      problems.push(`outside request: ${url}`);
  });
  return problems;
}

export const test = base.extend<Fixtures>({
  server: async ({}, use) => {
    const server = new Server();
    await server.start();
    await use(server);
    await server.stop();
  },
  app: async ({ context, page, server }, use) => {
    const problems = watch(context, server.url);
    await use(new App(page, server.url));
    expect(problems).toEqual([]);
  },
  newDevice: async ({ browser, contextOptions, server }, use) => {
    const opened: { context: BrowserContext; problems: string[] }[] = [];
    await use(async () => {
      const context = await browser.newContext(contextOptions);
      opened.push({ context, problems: watch(context, server.url) });
      return new App(await context.newPage(), server.url);
    });
    for (const { context, problems } of opened) {
      await context.close();
      expect(problems).toEqual([]);
    }
  },
});
export { expect };
