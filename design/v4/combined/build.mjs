// Builds the standalone prototype: index.src.html + the embedded fonts already
// inlined in the Fable study (Manrope, Barlow Condensed) -> index.html.
import { readFile, writeFile } from "node:fs/promises";
const here = new URL("./", import.meta.url);
const fable = await readFile(new URL("../fable/index.html", here), "utf8");
const fonts = fable.split("\n").filter((l) => l.startsWith("@font-face{"));
if (fonts.length !== 3) throw new Error("expected 3 embedded font faces");
const src = await readFile(new URL("index.src.html", here), "utf8");
if (!src.includes("/*FONTS*/")) throw new Error("font marker missing");
const out = src.replace("/*FONTS*/", () => fonts.join("\n"));
if (/(src|href)=["']https?:|url\(\s*["']?https?:/.test(out))
  throw new Error("external reference found");
await writeFile(new URL("index.html", here), out);
console.log("index.html", out.length, "bytes");
