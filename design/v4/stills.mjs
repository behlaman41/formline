// The compact comparison uses actual captures, without scaling app controls.
import { readFile, writeFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const root = fileURLToPath(new URL("./", import.meta.url));
const screens = ["priorities", "plan", "today", "workout", "summary"];
const studies = ["neon", "fable", "opus"];
const previews = studies.map((name) => {
  const images = ["", "-small"].flatMap((size) =>
    screens.map((screen) => {
      const src = join(root, "screens", name, screen + size + ".png");
      return (
        "<img " +
        (screen === "workout" && !size ? "" : "hidden ") +
        'src="' +
        src +
        '" alt="' +
        name +
        " · " +
        screen +
        '">'
      );
    }),
  );
  return "<figure><button>" + images.join("") + "</button></figure>";
});
for (const study of studies)
  for (const screen of screens)
    for (const end of [".png", "-small.png"])
      await access(join(root, "screens", study, screen + end));
const template = await readFile(join(root, "stills.template.html"), "utf8");
const source = template
  .replace("__STILLS__", previews.join(""))
  .replace(
    "__FOOT__",
    "Select a screen and a design to inspect it more closely.",
  );
await writeFile(join(root, "screens.html"), source.replaceAll(root, "./"));
await writeFile("/tmp/formline-v4-inline.html", source);
