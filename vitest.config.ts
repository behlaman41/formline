import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";
import viteConfig from "./vite.config";

// Vitest's default maxWorkers is `availableParallelism() - 1`, which collapses
// to 1 on 2-core GitHub Actions runners and runs every file serially. Using at
// least 3 workers lets timer-bound server tests (such as the 15 s slow-client
// test) overlap with CPU-bound unit tests so both runner cores stay busy.
const parallelWorkers = Math.max(availableParallelism() - 1, 3);

export default defineConfig((env) => {
  const base = typeof viteConfig === "function" ? viteConfig(env) : viteConfig;
  const { test: baseTest, ...viteBase } = base;
  return {
    ...viteBase,
    test: {
      globals: baseTest?.globals ?? true,
      projects: [
        {
          extends: true,
          test: {
            name: "unit",
            include: ["src/**/*.test.{ts,tsx}", "server/**/*.test.ts"],
            exclude: ["server/testing/load.test.ts"],
            maxWorkers: parallelWorkers,
            sequence: { groupOrder: 0 },
          },
        },
        {
          extends: true,
          test: {
            name: "load",
            include: ["server/testing/load.test.ts"],
            // Runs alone after the rest of the suite so concurrent workers
            // cannot push the server's measured RSS over its 190 MB limit.
            maxWorkers: 1,
            sequence: { groupOrder: 1 },
          },
        },
      ],
    },
  };
});
