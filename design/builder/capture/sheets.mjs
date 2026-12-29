// Lays pictures out as one labelled image, with Chromium as the darkroom.

import { mkdirSync, readFileSync } from "node:fs";
import { dirname, extname } from "node:path";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const source = (path) =>
  `data:image/${extname(path) === ".png" ? "png" : "jpeg"};base64,${readFileSync(path).toString("base64")}`;

/** `rows` is [{ label, cells: [{ path, label, bad } | null] }]. */
export async function sheet(browser, { out, title, note = "", rows, width }) {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  try {
    const columns = Math.max(...rows.map((r) => r.cells.length));
    await page.setViewportSize({
      width: Math.max(560, columns * (width + 10) + 24),
      height: 400,
    });
    await page.setContent(`<!doctype html><style>
      body{margin:0;padding:12px 12px 14px;background:#15181b;color:#eef2ee;font:12px/1.35 system-ui}
      h1{font-size:17px;margin:0}p{margin:2px 0 8px;color:#a9b4ad}
      h2{font-size:12px;margin:12px 0 5px;color:#e7c16c}
      .row{display:flex;gap:10px;align-items:flex-start}
      figure{margin:0;width:${width}px;flex:none}
      figcaption{min-height:33px;overflow-wrap:anywhere}.bad figcaption{color:#ff9d8f}
      img{display:block;width:100%;outline:1px solid #39424a}.bad img{outline:2px solid #ff6b57}
      .none{height:120px;display:grid;place-items:center;outline:1px dashed #59636b;color:#ff9d8f;text-align:center}
    </style><h1>${esc(title)}</h1><p>${esc(note)}</p>${rows
      .map(
        (r) =>
          `${r.label ? `<h2>${esc(r.label)}</h2>` : ""}<div class="row">${r.cells
            .map((c) =>
              c.path
                ? `<figure class="${c.bad ? "bad" : ""}"><figcaption>${esc(c.label)}</figcaption><img src="${source(c.path)}"></figure>`
                : `<figure><figcaption>${esc(c.label)}</figcaption><div class="none">not captured</div></figure>`,
            )
            .join("")}</div>`,
      )
      .join("")}`);
    await page.evaluate(() =>
      Promise.all([...document.images].map((i) => i.decode().catch(() => {}))),
    );
    mkdirSync(dirname(out), { recursive: true });
    await page.screenshot({ path: out, fullPage: true });
  } finally {
    await page.close();
  }
}
