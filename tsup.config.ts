import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm", "cjs"],
  outDir: "dist",
  target: "node22",
  platform: "node",
  clean: true,
  sourcemap: true,
});
