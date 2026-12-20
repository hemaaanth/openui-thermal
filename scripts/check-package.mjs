import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

process.env.DO_NOT_TRACK = "1";
const output = execFileSync(
  process.execPath,
  [process.env.npm_execpath, "pack", "--dry-run", "--ignore-scripts", "--json"],
  { encoding: "utf8" },
);
const [{ files }] = JSON.parse(output);
assert(
  files.some(({ path }) => path === "dist/cli/index.js"),
  "Run npm run build before checking the package",
);
assert(
  !files.some(({ path }) => path === "dist/browser.js"),
  "Browser check output leaked into the package",
);
console.log("Package contains the built CLI and excludes dist/browser.js.");
