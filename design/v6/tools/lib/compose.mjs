// Browser-based image analysis and contact-sheet composition.
// Uses a reusable Chromium page + HTML/Canvas (zero third-party image libraries).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Reusable Chromium canvas helper for:
 *  - Pixel-diffing captured motion frames to find first-changed & settled frames
 *  - Composing filmstrip contact sheets
 *  - Composing before/after side-by-side still & filmstrip comparisons
 */
export class ImageComposer {
  constructor(browser) {
    this.browser = browser;
    this.context = null;
    this.page = null;
  }

  async init() {
    this.context = await this.browser.newContext({
      viewport: { width: 1600, height: 1200 },
      deviceScaleFactor: 1,
    });
    this.page = await this.context.newPage();
    await this.page.setContent("<!doctype html><html><body style='margin:0;background:#111315'></body></html>");
  }

  async close() {
    if (this.context) await this.context.close();
  }

  /**
   * Compute mean-absolute pixel difference (0..255 scale) between consecutive
   * frames and against frame 0 using a downscaled 96x208 canvas.
   */
  async analyzeFrameDiffs(frames) {
    if (!frames.length) return [];
    const dataUrls = frames.map(
      (f) => `data:image/${f.format ?? "jpeg"};base64,${f.base64}`,
    );
    return await this.page.evaluate(async (urls) => {
      const W = 96;
      const H = 208;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });

      const loadPixels = (src) =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            ctx.clearRect(0, 0, W, H);
            ctx.drawImage(img, 0, 0, W, H);
            resolve(new Uint8ClampedArray(ctx.getImageData(0, 0, W, H).data));
          };
          img.onerror = reject;
          img.src = src;
        });

      const diffStats = (a, b) => {
        let sum = 0;
        let changedPx = 0;
        const totalPx = W * H;
        for (let i = 0; i < a.length; i += 4) {
          const d =
            (Math.abs(a[i] - b[i]) +
              Math.abs(a[i + 1] - b[i + 1]) +
              Math.abs(a[i + 2] - b[i + 2])) /
            3;
          sum += d;
          if (d > 6) changedPx++;
        }
        return {
          mad: Math.round((sum / totalPx) * 100) / 100,
          changedPct: Math.round((changedPx / totalPx) * 10000) / 100,
        };
      };

      const pixels = [];
      for (const u of urls) pixels.push(await loadPixels(u));

      const out = [];
      for (let i = 0; i < pixels.length; i++) {
        const vsBefore =
          i === 0 ? { mad: 0, changedPct: 0 } : diffStats(pixels[0], pixels[i]);
        const vsPrev =
          i === 0
            ? { mad: 0, changedPct: 0 }
            : diffStats(pixels[i - 1], pixels[i]);
        out.push({
          madBefore: vsBefore.mad,
          pctBefore: vsBefore.changedPct,
          madPrev: vsPrev.mad,
          pctPrev: vsPrev.changedPct,
        });
      }
      return out;
    }, dataUrls);
  }

  /**
   * Render a labelled contact-sheet PNG of motion frames and save it to `outPath`.
   */
  async composeFilmstrip({
    outPath,
    title,
    subtitle,
    samplingNote,
    frames, // [{ base64, format, relMs, tag, note }]
    cellWidth = 220,
    cols = 6,
  }) {
    mkdirSync(dirname(outPath), { recursive: true });
    const aspect = 844 / 390;
    const cellHeight = Math.round(cellWidth * aspect);
    const actualCols = Math.min(cols, Math.max(1, frames.length));
    const rows = Math.ceil(frames.length / actualCols);
    const pad = 16;
    const gap = 12;
    const headerH = samplingNote ? 86 : 66;
    const labelH = 26;
    const totalW = pad * 2 + actualCols * cellWidth + (actualCols - 1) * gap;
    const totalH =
      headerH + pad + rows * (cellHeight + labelH) + (rows - 1) * gap + pad;

    await this.page.setViewportSize({
      width: Math.max(640, totalW),
      height: Math.max(300, totalH),
    });

    const payload = {
      title,
      subtitle,
      samplingNote,
      cellWidth,
      cellHeight,
      actualCols,
      pad,
      gap,
      headerH,
      labelH,
      frames: frames.map((f) => ({
        src: `data:image/${f.format ?? "jpeg"};base64,${f.base64}`,
        relMs: f.relMs,
        tag: f.tag ?? "",
        note: f.note ?? "",
      })),
    };

    await this.page.evaluate(async (cfg) => {
      document.body.innerHTML = "";
      document.body.style.cssText =
        "margin:0;padding:0;background:#121518;color:#eef2ee;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;";
      const wrap = document.createElement("div");
      wrap.style.cssText = `padding:0 ${cfg.pad}px ${cfg.pad}px;box-sizing:border-box;`;

      const head = document.createElement("div");
      head.style.cssText = `height:${cfg.headerH}px;display:flex;flex-direction:column;justify-content:center;gap:4px;border-bottom:1px solid #283036;margin-bottom:${cfg.pad}px;`;
      const h1 = document.createElement("div");
      h1.textContent = cfg.title;
      h1.style.cssText = "font-size:18px;font-weight:700;letter-spacing:-0.01em;color:#ffffff;";
      const sub = document.createElement("div");
      sub.textContent = cfg.subtitle;
      sub.style.cssText = "font-size:12.5px;color:#b8c4bc;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;";
      head.append(h1, sub);
      if (cfg.samplingNote) {
        const sn = document.createElement("div");
        sn.textContent = cfg.samplingNote;
        sn.style.cssText = "font-size:12px;color:#e7c16c;font-weight:600;";
        head.append(sn);
      }
      wrap.append(head);

      const grid = document.createElement("div");
      grid.style.cssText = `display:grid;grid-template-columns:repeat(${cfg.actualCols},${cfg.cellWidth}px);gap:${cfg.gap}px;`;

      const loads = [];
      for (const f of cfg.frames) {
        const card = document.createElement("div");
        card.style.cssText =
          "display:flex;flex-direction:column;background:#1a1f23;border:1px solid #2c353c;border-radius:8px;overflow:hidden;";
        if (f.tag === "FIRST") card.style.borderColor = "#58c488";
        else if (f.tag === "SETTLED") card.style.borderColor = "#6ea8fe";
        else if (f.tag === "BEFORE") card.style.borderColor = "#7f8c8d";

        const bar = document.createElement("div");
        bar.style.cssText = `height:${cfg.labelH}px;padding:0 8px;display:flex;align-items:center;justify-content:space-between;font-size:11.5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#1e252a;border-bottom:1px solid #2a333a;`;

        const ts = document.createElement("span");
        const sign = f.relMs > 0 ? "+" : "";
        ts.textContent =
          f.tag === "BEFORE"
            ? `BEFORE (${Math.round(f.relMs)}ms)`
            : `${sign}${Math.round(f.relMs)}ms`;
        ts.style.fontWeight = "700";
        ts.style.color =
          f.tag === "FIRST"
            ? "#6be09d"
            : f.tag === "SETTLED"
              ? "#8bb9fe"
              : "#eef2ee";

        const badge = document.createElement("span");
        badge.textContent = f.note || f.tag;
        badge.style.cssText =
          "font-size:10px;font-weight:600;color:#9eb0a6;text-transform:uppercase;";
        bar.append(ts, badge);

        const img = document.createElement("img");
        img.style.cssText = `width:${cfg.cellWidth}px;height:${cfg.cellHeight}px;display:block;object-fit:contain;background:#0b0d0f;`;
        loads.push(
          new Promise((res) => {
            img.onload = res;
            img.onerror = res;
            img.src = f.src;
          }),
        );
        card.append(bar, img);
        grid.append(card);
      }

      wrap.append(grid);
      document.body.append(wrap);
      await Promise.all(loads);
    }, payload);

    const buf = await this.page.screenshot({
      type: "png",
      fullPage: true,
    });
    writeFileSync(outPath, buf);
    return outPath;
  }

  /**
   * Compose a side-by-side comparison of two still PNGs + a visual diff panel,
   * returning the computed pixel diff percentage.
   */
  async composeCompareStill({
    pathA,
    pathB,
    outPath,
    title,
    labelA,
    labelB,
    summaryA,
    summaryB,
    deltaSummary,
  }) {
    mkdirSync(dirname(outPath), { recursive: true });
    const srcA = `data:image/png;base64,${readFileSync(pathA).toString("base64")}`;
    const srcB = `data:image/png;base64,${readFileSync(pathB).toString("base64")}`;

    await this.page.setViewportSize({ width: 1260, height: 980 });

    const diffStats = await this.page.evaluate(
      async ({ srcA, srcB, title, labelA, labelB, summaryA, summaryB, deltaSummary }) => {
        const load = (src) =>
          new Promise((res, rej) => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = rej;
            img.src = src;
          });
        const [imgA, imgB] = await Promise.all([load(srcA), load(srcB)]);
        const panelW = 380;
        const panelH = Math.round((imgA.naturalHeight / imgA.naturalWidth) * panelW);

        // Compute pixel diff on panel-sized canvas
        const cA = document.createElement("canvas");
        const cB = document.createElement("canvas");
        const cD = document.createElement("canvas");
        cA.width = cB.width = cD.width = panelW;
        cA.height = cB.height = cD.height = panelH;
        const ctxA = cA.getContext("2d");
        const ctxB = cB.getContext("2d");
        const ctxD = cD.getContext("2d");
        ctxA.drawImage(imgA, 0, 0, panelW, panelH);
        ctxB.drawImage(imgB, 0, 0, panelW, panelH);
        const dA = ctxA.getImageData(0, 0, panelW, panelH).data;
        const dB = ctxB.getImageData(0, 0, panelW, panelH).data;
        const out = ctxD.createImageData(panelW, panelH);
        let changed = 0;
        const total = panelW * panelH;
        for (let i = 0; i < dA.length; i += 4) {
          const delta =
            (Math.abs(dA[i] - dB[i]) +
              Math.abs(dA[i + 1] - dB[i + 1]) +
              Math.abs(dA[i + 2] - dB[i + 2])) /
            3;
          if (delta > 6) {
            changed++;
            out.data[i] = 255;
            out.data[i + 1] = 64;
            out.data[i + 2] = 160;
            out.data[i + 3] = 255;
          } else {
            out.data[i] = Math.round(dB[i] * 0.35);
            out.data[i + 1] = Math.round(dB[i + 1] * 0.35);
            out.data[i + 2] = Math.round(dB[i + 2] * 0.35);
            out.data[i + 3] = 255;
          }
        }
        ctxD.putImageData(out, 0, 0);
        const diffPct = Math.round((changed / total) * 10000) / 100;

        document.body.innerHTML = "";
        document.body.style.cssText =
          "margin:0;padding:18px;background:#121518;color:#eef2ee;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;";
        const h = document.createElement("div");
        h.style.cssText = "margin-bottom:14px;border-bottom:1px solid #283036;padding-bottom:10px;";
        h.innerHTML = `<div style="font-size:18px;font-weight:700;color:#fff">${title}</div>
          <div style="font-size:12.5px;color:#b8c4bc;margin-top:4px;font-family:ui-monospace,Menlo,monospace">${deltaSummary} · Pixel diff: ${diffPct}%</div>`;
        document.body.append(h);

        const row = document.createElement("div");
        row.style.cssText = "display:flex;gap:16px;align-items:flex-start;";

        const makeCol = (heading, sub, node) => {
          const box = document.createElement("div");
          box.style.cssText =
            "background:#1a1f23;border:1px solid #2c353c;border-radius:8px;overflow:hidden;";
          const cap = document.createElement("div");
          cap.style.cssText =
            "padding:8px 10px;background:#1e252a;border-bottom:1px solid #2c353c;";
          cap.innerHTML = `<div style="font-size:13px;font-weight:700;color:#fff">${heading}</div>
            <div style="font-size:11px;color:#9eb0a6;margin-top:2px;font-family:ui-monospace,Menlo,monospace">${sub}</div>`;
          node.style.display = "block";
          node.style.width = `${panelW}px`;
          node.style.height = `${panelH}px`;
          box.append(cap, node);
          return box;
        };

        row.append(
          makeCol(`BEFORE: ${labelA}`, summaryA, cA),
          makeCol(`AFTER: ${labelB}`, summaryB, cB),
          makeCol("PIXEL DIFF", `${diffPct}% pixels changed`, cD),
        );
        document.body.append(row);
        return { diffPct, width: panelW * 3 + 68, height: panelH + 145 };
      },
      { srcA, srcB, title, labelA, labelB, summaryA, summaryB, deltaSummary },
    );

    await this.page.setViewportSize({
      width: diffStats.width,
      height: diffStats.height,
    });
    const buf = await this.page.screenshot({ type: "png", fullPage: true });
    writeFileSync(outPath, buf);
    return diffStats.diffPct;
  }

  /**
   * Compose a stacked before/after comparison of two filmstrip PNGs.
   */
  async composeCompareFilmstrip({
    pathA,
    pathB,
    outPath,
    title,
    labelA,
    labelB,
    deltaLine,
    regressed,
  }) {
    mkdirSync(dirname(outPath), { recursive: true });
    const srcA = `data:image/png;base64,${readFileSync(pathA).toString("base64")}`;
    const srcB = `data:image/png;base64,${readFileSync(pathB).toString("base64")}`;

    await this.page.setViewportSize({ width: 1460, height: 1200 });

    const dims = await this.page.evaluate(
      async ({ srcA, srcB, title, labelA, labelB, deltaLine, regressed }) => {
        const load = (src) =>
          new Promise((res, rej) => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = rej;
            img.src = src;
          });
        const [imgA, imgB] = await Promise.all([load(srcA), load(srcB)]);
        const maxW = Math.min(1440, Math.max(imgA.naturalWidth, imgB.naturalWidth));

        document.body.innerHTML = "";
        document.body.style.cssText =
          "margin:0;padding:18px;background:#0e1114;color:#eef2ee;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;";
        const head = document.createElement("div");
        head.style.cssText = `margin-bottom:14px;padding:10px 14px;border-radius:8px;background:#1a2026;border:1px solid ${regressed ? "#d9534f" : "#3a5444"};`;
        head.innerHTML = `<div style="font-size:18px;font-weight:700;color:#fff">${title}</div>
          <div style="font-size:12.5px;margin-top:4px;color:${regressed ? "#ff9b9b" : "#9be7b8"};font-family:ui-monospace,Menlo,monospace">${deltaLine}</div>`;
        document.body.append(head);

        const addStrip = (lbl, img) => {
          const sec = document.createElement("div");
          sec.style.cssText = "margin-bottom:14px;";
          const cap = document.createElement("div");
          cap.textContent = lbl;
          cap.style.cssText =
            "font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#9eb0a6;margin-bottom:6px;";
          img.style.cssText = `display:block;max-width:${maxW}px;width:100%;height:auto;border:1px solid #2c353c;border-radius:8px;`;
          sec.append(cap, img);
          document.body.append(sec);
        };
        addStrip(`BEFORE (${labelA})`, imgA);
        addStrip(`AFTER (${labelB})`, imgB);

        return {
          width: maxW + 36,
          height: document.body.scrollHeight + 24,
        };
      },
      { srcA, srcB, title, labelA, labelB, deltaLine, regressed },
    );

    await this.page.setViewportSize({
      width: Math.max(640, dims.width),
      height: Math.max(400, dims.height),
    });
    const buf = await this.page.screenshot({ type: "png", fullPage: true });
    writeFileSync(outPath, buf);
    return outPath;
  }
}
