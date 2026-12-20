import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
process.env.DO_NOT_TRACK = "1";

// A global Git install can run prepare without dependencies in its temporary checkout.
if (
  !existsSync(new URL("../node_modules/typescript/lib/tsc.js", import.meta.url))
) {
  const npm = process.env.npm_execpath;
  if (!process.env._PACOTE_NO_PREPARE_ || !npm) {
    console.error("Run npm ci first");
    process.exit(1);
  }
  execFileSync(
    process.execPath,
    [
      npm,
      "--global=false",
      "--prefix",
      root,
      "ci",
      "--include=dev",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
    ],
    { cwd: root, stdio: "inherit" },
  );
}

execFileSync(process.execPath, [join(root, "scripts", "build.mjs")], {
  cwd: root,
  stdio: "inherit",
});

// npm 10's nested global install links its checkout into the final prefix
// (npm/cli#8440). The bundled QR dependency makes npm extract this package
// before its other dependencies. Restore that extraction directory if the
// nested install put our temporary checkout link there.
const prefix = process.env.npm_config_global_prefix;
if (
  prefix &&
  process.env._PACOTE_NO_PREPARE_ &&
  process.env.npm_config_global === "true"
) {
  const modules =
    process.platform === "win32"
      ? join(prefix, "node_modules")
      : join(prefix, "lib", "node_modules");
  const installed = join(modules, "openui-thermal");
  if (
    lstatSync(installed, { throwIfNoEntry: false })?.isSymbolicLink() &&
    realpathSync(installed) === realpathSync(root)
  ) {
    unlinkSync(installed);
    mkdirSync(installed);
  }
}
