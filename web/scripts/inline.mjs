// Builds one self-contained HTML file from web/dist for file:// proof screenshots.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const dist = new URL("../dist/", import.meta.url).pathname;
const out = new URL("../dist-inline/", import.meta.url).pathname;
let html = readFileSync(join(dist, "index.html"), "utf8");
const assets = readdirSync(join(dist, "assets"));
for (const f of assets) {
  const body = readFileSync(join(dist, "assets", f), "utf8");
  if (f.endsWith(".css")) html = html.replace(new RegExp(`<link rel="stylesheet"[^>]*${f}">`), () => `<style>${body}</style>`);
  if (f.endsWith(".js")) html = html.replace(new RegExp(`<script type="module" crossorigin src="[^"]*${f}"></script>`), () => `<script type="module">${body.replace(/<\/script/g, "<\\/script")}</script>`);
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "index.html"), html);
console.log("wrote", join(out, "index.html"), html.length, "bytes");
