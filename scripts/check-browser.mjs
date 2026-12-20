import { build } from "esbuild";
import { isBuiltin } from "node:module";

await build({
  entryPoints: ["src/core/index.ts"],
  bundle: true,
  platform: "browser",
  format: "esm",
  outfile: "dist/browser.js",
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
