import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../..", import.meta.url));

/** Builds the real app once, outside the project, and removes it at the end. */
export default function globalSetup() {
  const outDir = mkdtempSync(join(tmpdir(), "formline-e2e-"));
  const remove = () => rmSync(outDir, { recursive: true, force: true });
  try {
    execFileSync(
      process.execPath,
      [
        join(root, "node_modules/vite/bin/vite.js"),
        "build",
        "--outDir",
        outDir,
        "--emptyOutDir",
        "--logLevel",
        "warn",
      ],
      // Playwright sets NODE_ENV to test, which would leave out the worker.
      {
        cwd: root,
        env: { ...process.env, NODE_ENV: "production" },
        stdio: "inherit",
      },
    );
  } catch (error) {
    remove();
    throw error;
  }
  process.env.FORMLINE_E2E_BUILD = outDir;
  return remove;
}
