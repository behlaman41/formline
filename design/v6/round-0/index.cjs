// Run after capture.cjs to rebuild the side-by-side inventory from the recorded snapshots.
const fs = require("node:fs");
process.chdir(__dirname);
const frames = fs
  .readdirSync("screens")
  .filter((s) => s.endsWith(".png"))
  .sort();
let index =
  "# Formline · Screen inventory\n\nOpen each link for an unscaled viewport. The two reduced-height files are keyboard layout stress cases. Insets are a controlled 47 px top and 34 px bottom scenario. [Method and findings](critique.md)\n";
const seen = new Set();
for (const engine of ["chrome", "webkit"]) {
  const data = [390, 320].map((w) =>
    JSON.parse(fs.readFileSync("metrics-" + engine + "-" + w + ".json")),
  );
  const keys = [...new Set(data.flatMap(Object.keys))].sort();
  index +=
    "\n## " +
    (engine === "chrome" ? "Chrome" : "WebKit") +
    "\n\n| State | 390 × 844 | 320 × 568 |\n|---|---|---|\n";
  for (const k of keys) {
    let shots = data.map((r, i) => {
      if (!r[k]) return "—";
      const f =
        k +
        (engine === "webkit" ? "-webkit" : "") +
        "-" +
        (i ? 320 : 390) +
        ".png";
      const b = fs.readFileSync("screens/" + f);
      const [w, h] = r[k].viewport;
      if (b.readUInt32BE(16) !== w || b.readUInt32BE(20) !== h)
        throw Error("Wrong image size " + f);
      if (
        !r[k].fonts.some((x) => x === "Manrope Variable loaded") ||
        r[k].fonts.some((x) => x.includes("error"))
      )
        throw Error("Font check " + f);
      if (r[k].document[0] > w) throw Error("X overflow " + f);
      seen.add(f);
      return "[" + f + "](screens/" + f + ")";
    });
    index += "| " + k + " | " + shots.join(" | ") + " |\n";
  }
}
if (seen.size !== frames.length)
  throw Error("Unindexed " + frames.filter((f) => !seen.has(f)));
console.log(seen.size + " screenshots verified");
fs.writeFileSync("screens.md", index);
