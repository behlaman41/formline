// Runs the real build through the production server (server/main.ts), so its
// Content-Security-Policy and headers are checked against the whole app.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect } from "@playwright/test";
import { App } from "./support/app";
import { root } from "./support/build";

interface Host {
  url: string;
  stop: () => Promise<void>;
}

const test = base.extend<{ host: Host }>({
  host: async ({}, use) => {
    const data = mkdtempSync(join(tmpdir(), "formline-e2e-data-"));
    const child = spawn(process.execPath, [join(root, "server/main.ts")], {
      env: {
        HOST: "127.0.0.1",
        PORT: "0",
        COMMIT_SHA: "e2e",
        DIST_DIR: process.env.FORMLINE_E2E_BUILD,
        DATABASE_PATH: join(data, "formline.sqlite"),
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const exited = once(child, "exit");
    try {
      const port = await new Promise<string>((resolve, reject) => {
        let output = "";
        child.stdout.on("data", (chunk) => {
          output += chunk;
          const [, found] = /listening on .*:(\d+)\n/.exec(output) ?? [];
          if (found) resolve(found);
        });
        child.once("exit", () => reject(new Error("The server exited early.")));
      });
      await use({
        url: `http://127.0.0.1:${port}/`,
        stop: async () => {
          child.kill("SIGTERM");
          expect(await exited).toEqual([0, null]);
        },
      });
    } finally {
      child.kill("SIGKILL");
      await exited;
      rmSync(data, { recursive: true });
    }
  },
});

test("the hosted app runs under its security policy and works offline", async ({
  context,
  page,
  host,
}) => {
  const problems: string[] = [];
  context.on("weberror", (e) => problems.push(`page: ${e.error().stack}`));
  context.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  await context.exposeFunction("reportViolation", (text: string) =>
    problems.push(`CSP: ${text}`),
  );
  await context.addInitScript(() =>
    addEventListener("securitypolicyviolation", (e) =>
      (
        window as unknown as { reportViolation: (text: string) => void }
      ).reportViolation(`${e.effectiveDirective} ${e.blockedURI}`),
    ),
  );
  const fontsLoaded = () =>
    page.evaluate(async () => {
      await document.fonts.ready;
      const faces = [...document.fonts];
      return (
        faces.some((face) => face.status === "loaded") &&
        faces.every((face) => face.status !== "error")
      );
    });

  const app = new App(page, host.url);
  const response = await page.goto(host.url);
  expect(response!.headers()["content-security-policy"]).toContain(
    "default-src 'self'",
  );
  expect(await (await fetch(`${host.url}healthz`)).json()).toEqual({
    status: "ok",
    commit: "e2e",
    degraded: [],
    signUp: "closed",
  });

  // This server has accounts, so it asks for one, under the same policy. Only
  // Chrome could make one here. The rest is what everybody sees after that, so
  // the page is told that the site has none.
  await expect(app.heading("Plan and log your workouts")).toBeVisible();
  expect(await fontsLoaded()).toBe(true);
  await page.evaluate(() =>
    localStorage.setItem(
      "formline-accounts",
      JSON.stringify({ found: false, at: Date.now() }),
    ),
  );
  await page.reload();

  const [day] = await app.setup.shortPlan(1);
  expect(await fontsLoaded()).toBe(true);
  // Installing checks the sha256 of every file against what was built.
  await app.readyOffline();
  await app.saved();

  // Accounts and sync never pass through the worker or into its caches. A copy
  // planted in each cache stands for any way one could get there.
  const cachedPaths = () =>
    page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys())
        for (const { url } of await (await caches.open(name)).keys())
          urls.push(new URL(url).pathname);
      return urls;
    });
  expect(await cachedPaths()).toContain("/");
  expect(
    (await cachedPaths()).filter((path) => /^\/(api|healthz)/.test(path)),
  ).toEqual([]);
  await page.evaluate(async () => {
    for (const name of await caches.keys())
      await (await caches.open(name)).put("/api/session", new Response("{}"));
  });
  const session = () =>
    page.evaluate(() =>
      fetch("/api/session").then(
        ({ status }) => status,
        () => "unreachable",
      ),
    );
  const [answer] = await Promise.all([
    page.waitForResponse(`${host.url}api/session`),
    session(),
  ]);
  expect(answer.status()).toBe(401);
  expect(answer.fromServiceWorker()).toBe(false);
  // The browser reports the 401 above, and the failed request below, as errors.
  expect(problems.filter((text) => !/Failed to load/.test(text))).toEqual([]);
  problems.length = 0;

  await host.stop();
  expect(await session()).toBe("unreachable");
  problems.length = 0;
  await expect(fetch(host.url)).rejects.toThrow();
  await app.reload();
  await expect(app.heading(day.name)).toBeVisible();
  expect(await fontsLoaded()).toBe(true);
  // Saves through a blob: download, which the policy must allow.
  expect((await app.exportBackup()).data.format).toBeTruthy();
  await app.tab("Today");
  await app.start(day.name);

  expect(problems).toEqual([]);
});
