// Runs the real build through the production server (server/main.ts), so its
// Content-Security-Policy and headers are checked against the whole app.
import { spawn } from "node:child_process";
import { once } from "node:events";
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
    const child = spawn(process.execPath, [join(root, "server/main.ts")], {
      env: {
        HOST: "127.0.0.1",
        PORT: "0",
        COMMIT_SHA: "e2e",
        DIST_DIR: process.env.FORMLINE_E2E_BUILD,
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
  });

  const [day] = await app.setup.shortPlan(1);
  expect(await fontsLoaded()).toBe(true);
  // Installing checks the sha256 of every file against what was built.
  await app.readyOffline();
  await app.saved();

  await host.stop();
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
