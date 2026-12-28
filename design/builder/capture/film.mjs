// Frames of one interaction. Chromium streams every painted frame. WebKit has
// no stream, so it is photographed as fast as it allows, and its geometry comes
// from the frame probe instead.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Shown on the sheet: the start, the end, and what lies evenly between. */
const SHOWN = 8;

export class Film {
  constructor(composer) {
    this.composer = composer;
  }

  async record(phone, act) {
    const { page, engine } = phone;
    const frames = [];
    let stop;
    const zero = await page.evaluate(() => window.__watch.start());
    frames.push({
      at: 0,
      data: await page.screenshot({ type: "jpeg", quality: 85, scale: "css" }),
    });
    if (engine === "chromium") {
      const cdp = await phone.context.newCDPSession(page);
      cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
        frames.push({
          at: metadata.timestamp * 1000 - zero,
          data: Buffer.from(data, "base64"),
        });
        cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      });
      await cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: 85,
        maxWidth: phone.size.width,
        maxHeight: phone.size.height,
      });
      stop = async () => {
        await cdp.send("Page.stopScreencast");
        await cdp.detach();
      };
    } else {
      let on = true;
      const shooting = (async () => {
        while (on) {
          const at = await page.evaluate(
            () => performance.timeOrigin + performance.now(),
          );
          const data = await page.screenshot({
            type: "jpeg",
            quality: 80,
            scale: "css",
          });
          frames.push({ at: at - zero, data });
        }
      })();
      shooting.catch(() => {});
      stop = async () => {
        on = false;
        await shooting;
      };
    }
    try {
      await act();
    } finally {
      await stop();
    }
    frames.push({
      at: await page.evaluate(
        (z) => performance.timeOrigin + performance.now() - z,
        zero,
      ),
      data: await page.screenshot({ type: "jpeg", quality: 85, scale: "css" }),
    });
    const { samples, touch } = await page.evaluate(() => {
      const { samples, touch } = window.__watch.stop();
      return {
        samples,
        touch: touch === null ? null : performance.timeOrigin + touch,
      };
    });
    const from = touch === null ? 0 : touch - zero;
    return { frames: frames.map((f) => ({ ...f, at: f.at - from })), samples };
  }

  /** Drops frames that show nothing new, then saves a readable few. */
  async develop(film, out) {
    const all = film.frames;
    const diffs = await this.composer.analyzeFrameDiffs(
      all.map((f) => ({ base64: f.data.toString("base64"), format: "jpeg" })),
    );
    const fresh = all
      .map((frame, i) => ({ ...frame, changed: diffs[i] }))
      .filter(
        (f, i) =>
          i === 0 || f.changed.madPrev > 0.05 || f.changed.pctPrev > 0.02,
      );
    film.firstChangeMs = fresh[1] ? Math.round(fresh[1].at) : null;
    film.lastChangeMs = fresh.length > 1 ? Math.round(fresh.at(-1).at) : null;
    film.distinctFrames = fresh.length;
    const picked =
      fresh.length <= SHOWN
        ? fresh
        : Array.from(
            { length: SHOWN },
            (_, i) => fresh[Math.round((i * (fresh.length - 1)) / (SHOWN - 1))],
          );
    const dir = join(out, "frames", film.combo, film.id);
    mkdirSync(dir, { recursive: true });
    film.shown = picked.map((f, i) => {
      const path = join(
        dir,
        `${String(i).padStart(2, "0")}_${Math.round(f.at)}ms.jpg`,
      );
      writeFileSync(path, f.data);
      return { path, label: i ? `${Math.round(f.at)} ms` : "before" };
    });
    delete film.frames;
  }
}
