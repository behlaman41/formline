import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { App } from "./support/app";
import { root } from "./support/build";
import { expect, test } from "./support/test";

test("an updated app reopens an active workout offline", async ({
  app,
  context,
  server,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "formline-update-"));
  try {
    // Make a distinguishable second build of the full app, with a new JS hash.
    await build({
      root,
      logLevel: "error",
      build: { outDir: dir, emptyOutDir: true },
      define: {
        "import.meta.env.PROD": "true",
        "process.env.NODE_ENV": '"production"',
      },
      plugins: [
        {
          name: "release-marker",
          enforce: "pre",
          transform(code, id) {
            if (id.endsWith("/src/main.tsx"))
              return (
                code + '\ndocument.documentElement.dataset.release = "second";'
              );
          },
        },
      ],
    });
    const [day] = await app.setup.shortPlan(1);
    await app.readyOffline();
    await app.start(day.name);
    await app.workout.log(1, { kg: "62.5", reps: "10", rir: "2" });
    await app.saved();
    await server.stop();
    await server.start(dir);
    await app.page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
    });
    await expect(app.toast(/An update is ready/)).toBeVisible();
    await expect(app.page.locator("html")).not.toHaveAttribute(
      "data-release",
      "second",
    );
    await server.stop();
    await app.page.close();
    const next = new App(await context.newPage(), server.url);
    await next.open();
    await expect(next.page.locator("html")).toHaveAttribute(
      "data-release",
      "second",
    );
    await expect(next.workout.set(1)).toHaveAccessibleName(/62\.5 kg × 10/);
    await next.workout.log(2, { reps: "9", rir: "2" });
    await next.reload();
    await expect(next.workout.set(2)).toHaveAccessibleName(/62\.5 kg × 9/);
  } finally {
    await server.stop();
    await rm(dir, { force: true, recursive: true });
  }
});
