import { loadImage } from "../examples/basic/image-loader.js";
import { readdir, mkdir, readFile, writeFile } from "node:fs/promises";
import { renderSlip } from "../src/index.js";
await mkdir("docs/slips", { recursive: true });
for (const file of (await readdir("examples/basic")).filter((f) =>
  f.endsWith(".oui"),
)) {
  const source = await readFile("examples/basic/" + file, "utf8");
  for (const width of [58, 80] as const) {
    const result = await renderSlip(source, { width, loadImage });
    if (result.issues.length) throw Error(file + JSON.stringify(result.issues));
    const name = "docs/slips/" + file.slice(0, -4) + "-" + width + ".png";
    await writeFile(name, result.png);
    console.log(name, result.bitmap.width, result.bitmap.height);
  }
}
