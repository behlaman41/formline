import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";

/** Writes sw.js listing every emitted file, including everything in public. */
export function offline(): Plugin {
  let root: string;
  let outDir: string;
  return {
    name: "formline-offline",
    apply: "build",
    configResolved(config) {
      root = config.root;
      outDir = resolve(root, config.build.outDir);
    },
    // Runs after files are on disk, so hashes match exactly what is served.
    writeBundle: {
      order: "post",
      handler() {
        const files = readdirSync(outDir, {
          recursive: true,
          withFileTypes: true,
        })
          .filter((file) => file.isFile())
          .map((file) => join(file.parentPath, file.name))
          .filter((file) => !/(^|[\\/])(sw\.js|\.[^\\/]*|.*\.map)$/.test(file))
          .sort();
        const precache = files.map((file) => {
          const path = relative(outDir, file).split(sep).join("/");
          const hash = createHash("sha256").update(readFileSync(file));
          return [
            // Hosts often redirect index.html to the directory, so ask for that.
            path === "index.html"
              ? "./"
              : "./" + path.split("/").map(encodeURIComponent).join("/"),
            "sha256-" + hash.digest("base64"),
          ];
        });
        if (!precache.some(([url]) => url === "./")) return;
        const source = readFileSync(
          new URL("./sw.js", import.meta.url),
          "utf8",
        );
        const list = JSON.stringify(precache);
        // Worker changes also need a new cache, so its source is hashed too.
        const revision = createHash("sha256")
          .update(source + list)
          .digest("hex")
          .slice(0, 16);
        writeFileSync(
          join(outDir, "sw.js"),
          source
            .replace("= __PRECACHE__", () => "= " + list)
            .replace('"__REVISION__"', JSON.stringify(revision)),
        );
      },
    },
  };
}
