import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const output = await mkdtemp(join(tmpdir(), "openui-browser-"));
try {
  await build({
    entryPoints: ["src/core/index.ts"],
    bundle: true,
    platform: "browser",
    format: "esm",
    outfile: join(output, "browser.js"),
    logLevel: "info",
    plugins: [
      {
        name: "reject-node-imports",
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, ({ path, importer }) => {
            if (isBuiltin(path) || path.startsWith("node:"))
              throw Error("Node import " + path + " in " + importer);
          });
        },
      },
    ],
  });
} finally {
  await rm(output, { recursive: true, force: true });
}
