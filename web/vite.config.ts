import { defineConfig } from "vite";

// GitHub Pages serves the site at /openui-thermal/. Set BASE for other hosts.
export default defineConfig({
  base: process.env.BASE ?? "/",
  build: { target: "es2022", outDir: "dist", emptyOutDir: true },
  server: { fs: { allow: [".."] }, allowedHosts: true },
  preview: { allowedHosts: true },
});
