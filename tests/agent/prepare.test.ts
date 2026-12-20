import { spawnSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";

async function checkout() {
  const root = await mkdtemp(join(tmpdir(), "openui-prepare-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const scripts = join(root, "scripts");
  await mkdir(scripts);
  const prepare = join(scripts, "prepare.mjs");
  await copyFile(
    new URL("../../scripts/prepare.mjs", import.meta.url),
    prepare,
  );
  return { root, scripts, prepare };
}

it("tells a normal checkout to install its missing compiler without running npm", async () => {
  const { scripts, prepare } = await checkout();
  const npm = join(scripts, "npm.mjs");
  await writeFile(
    npm,
    'console.error("Unexpected npm call"); process.exitCode = 17;',
  );
  const result = spawnSync(process.execPath, [prepare], {
    encoding: "utf8",
    env: { ...process.env, _PACOTE_NO_PREPARE_: "", npm_execpath: npm },
  });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toBe("Run npm ci first");
});

it("runs the build with the checkout as cwd and without npm_execpath", async () => {
  const { root, scripts, prepare } = await checkout();
  const compiler = join(root, "node_modules", "typescript", "lib");
  await mkdir(compiler, { recursive: true });
  await writeFile(join(compiler, "tsc.js"), "");
  await writeFile(join(scripts, "build.mjs"), "console.log(process.cwd());");
  const result = spawnSync(process.execPath, [prepare], {
    encoding: "utf8",
    env: { ...process.env, _PACOTE_NO_PREPARE_: "", npm_execpath: "" },
  });
  expect(result.status).toBe(0);
  expect(await realpath(result.stdout.trim())).toBe(await realpath(root));
});
