import { BuilderScreen, LOWER, UPPER } from "./support/builder";
import { expect, test } from "./support/test";

/* After a reload the way out of the builder is a step back in the browser's
   history, which lands a moment later. React draws in one turn and runs the
   effects of that in another, so Back can land between any two of them. Here
   it lands before a set turn, instead of once in a hundred runs. */
for (const turns of [0, 1, 2, 3])
  test(`a split saved after a reload leads to Today when Back lands before turn ${turns + 1}`, async ({
    app,
  }) => {
    const { page } = app;
    const builder = new BuilderScreen(app);
    await app.open();
    await builder.open(2);
    await builder.shape("Upper");
    await builder.pick([UPPER[0]]);
    await builder.tap(builder.day(2));
    await builder.shape("Lower");
    await builder.pick([LOWER[0]]);
    await builder.tap(builder.week);
    await builder.kept();
    await app.reload();
    await expect(builder.save).toBeVisible();

    await page.evaluate((turns) => {
      // Every address on the way, also one that is only there for a moment.
      const seen: string[] = [];
      Object.assign(window, { seen, landed: false });
      const replace = history.replaceState.bind(history);
      history.replaceState = (state, unused, url) => {
        seen.push(String(url));
        replace(state, unused, url);
      };
      // React asks for its next turn with a message to itself.
      const { postMessage } = MessagePort.prototype;
      const waiting: (() => void)[] = [];
      let holding = false;
      MessagePort.prototype.postMessage = function (message: unknown) {
        const send = () => postMessage.call(this, message);
        if (holding) waiting.push(send);
        else send();
      };
      const pause = (ms: number) =>
        new Promise((resolve) => setTimeout(resolve, ms));
      const go = history.go.bind(history);
      history.go = (by) => {
        history.go = go;
        holding = true;
        void (async () => {
          // What the device is asked for meanwhile has arrived by then.
          await pause(150);
          for (let i = 0; i < turns; i++) {
            waiting.shift()?.();
            await pause(50);
          }
          addEventListener(
            "popstate",
            () =>
              setTimeout(() => {
                holding = false;
                for (const send of waiting.splice(0)) send();
                Object.assign(window, { landed: true });
              }),
            { once: true },
          );
          go(by);
        })();
      };
    }, turns);
    await builder.save.tap();
    await page.waitForFunction(() => Reflect.get(window, "landed"));
    await expect(app.button("Start Upper")).toBeVisible();
    await expect(page).toHaveURL(/#\/today$/);
    expect(
      await page.evaluate(() => Reflect.get(window, "seen")),
    ).not.toContain("#/plan");
    // It stays there, and the split is not waiting behind it.
    await app.reload();
    await expect(app.button("Start Upper")).toBeVisible();
  });
