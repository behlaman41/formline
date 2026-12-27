import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";
import viteConfig from "./vite.config";

// Vitest's default maxWorkers is `availableParallelism() - 1`, which is 1 on
// the two-core GitHub runners, so every file ran one after another. The unit
// tests in src only compute, so they get both cores there.
//
// The server's tests start real processes and wait a second or two for them.
// On the runner they run one file at a time after src has finished: with three
// workers on two cores those waits ran out and seven tests failed.
const ci = !!process.env.CI;
const srcWorkers = Math.max(availableParallelism() - 1, 2);
const serverWorkers = ci ? 1 : srcWorkers;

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
            name: "src",
            include: ["src/**/*.test.{ts,tsx}"],
            maxWorkers: srcWorkers,
            sequence: { groupOrder: 0 },
          },
        },
        {
          extends: true,
          test: {
            name: "server",
            include: ["server/**/*.test.ts"],
            exclude: ["server/testing/load.test.ts"],
            maxWorkers: serverWorkers,
            sequence: { groupOrder: 1 },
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
            sequence: { groupOrder: 2 },
          },
        },
      ],
    },
  };
});
