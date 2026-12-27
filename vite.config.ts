import { defineConfig } from "vitest/config";
import { offline } from "./pwa/plugin";

export default defineConfig({
  // Relative URLs let the build run from a domain root or any subfolder.
  base: "./",
  plugins: [offline()],
  test: {
    globals: true,
    include: ["src/**/*.test.{ts,tsx}", "server/**/*.test.ts"],
  },
});
