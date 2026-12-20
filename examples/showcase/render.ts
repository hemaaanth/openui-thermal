// Renders every showcase slip to docs/slips/showcase/<name>-80.png and -58.png.
// Run from the repo root: DO_NOT_TRACK=1 npx tsx examples/showcase/render.ts
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { renderSlip } from "../../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "../../docs/slips/showcase");
mkdirSync(out, { recursive: true });

let failed = 0;
for (const file of readdirSync(here).filter((f) => f.endsWith(".oui")).sort()) {
  const name = basename(file, ".oui");
  const source = readFileSync(join(here, file), "utf8");
  for (const width of [80, 58] as const) {
    const r = await renderSlip(source, { width });
    writeFileSync(join(out, `${name}-${width}.png`), r.png);
    const issues = r.issues.map((i) => `${i.severity} L${i.line}:${i.column} ${i.message}`);
    if (!r.ok || r.issues.length) failed++;
    console.log(`${name} ${width}mm ${r.heightMm.toFixed(1)}mm ${r.ok ? "ok" : "FAIL"}${issues.length ? "\n  " + issues.join("\n  ") : ""}`);
  }
}
process.exitCode = failed ? 1 : 0;
