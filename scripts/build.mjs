import { rmSync } from "node:fs";
import { createRequire } from "node:module";

process.env.DO_NOT_TRACK = "1";
rmSync(new URL("../dist/", import.meta.url), { recursive: true, force: true });
createRequire(import.meta.url)("typescript/lib/tsc");
