import { fileURLToPath } from "node:url";

export interface Config {
  host: string;
  port: number;
  /** Git commit of this build, reported by /healthz. */
  commit: string | null;
  /** The built app. */
  distDir: string;
}

/** The only place that reads the environment. */
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const port = env.PORT || "8080";
  // 0 asks the system for a free port, which the tests use.
  if (!/^\d{1,5}$/.test(port) || Number(port) > 65535)
    throw new Error(`PORT must be a number from 0 to 65535, not "${port}".`);
  return {
    host: env.HOST || "0.0.0.0",
    port: Number(port),
    commit: env.COMMIT_SHA || null,
    distDir: env.DIST_DIR || fileURLToPath(new URL("../dist", import.meta.url)),
  };
}
