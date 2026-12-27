import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";
import viteConfig from "./vite.config";

// On the two-core GitHub runners every project runs one file at a time, which
// is Vitest's default there. More was tried and failed: the server's tests wait
// a second or two for real processes, and the sync model counts what it gets
// done in real time, so both go wrong when files compete for a core. The
// workflow runs "src" and the server's projects as two jobs instead.
const ci = !!process.env.CI;
const srcWorkers = ci ? 1 : Math.max(availableParallelism() - 1, 2);
const serverWorkers = srcWorkers;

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
