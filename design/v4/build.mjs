// Regenerate portable interactive viewer from the three independent studies.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const base = dirname(fileURLToPath(import.meta.url));
const read = (path) => readFile(join(base, path), "utf8");
const b64 = async (path) =>
  (await readFile(join(base, path))).toString("base64");
const template = await read("viewer.template.html");
const font = await b64(
  "../../node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2",
);
const licenses = await Promise.all(
  ["dm-sans", "manrope", "fraunces"].map((name) =>
    read("../../node_modules/@fontsource-variable/" + name + "/LICENSE"),
  ),
);
licenses.push(
  await read("../../node_modules/@fontsource/barlow-condensed/LICENSE"),
);
const pages = await Promise.all(
  ["neon", "fable", "opus"].map((n) => b64(n + "/index.html")),
);
const html = template
  .replace("__PAGES__", JSON.stringify(pages))
  .replace("__DM__", font)
  .replace(
    "</body>",
    () =>
      "<" +
      "!-- Bundled font notices\n" +
      licenses.join("\n").replaceAll("--", "–") +
      " -->\n</body>",
  );
await writeFile(join(base, "compare.html"), html);
