import { fileURLToPath } from "node:url";

export interface Config {
  host: string;
  port: number;
  /** Git commit of this build, reported by /healthz. */
  commit: string | null;
  /** The built app. */
  distDir: string;
  databasePath: string;
  /** Production never creates the folder: if it is missing, so is the volume. */
  createDatabaseDir: boolean;
  /**
   * The one place that says where the app lives. State-changing requests must
   * come from this origin, and its host name is the WebAuthn RP ID.
   *
   * Every passkey is bound to the RP ID. Moving to another domain therefore
   * makes all existing passkeys unusable, and each person needs a recovery
   * link made for the new address. See docs/DEPLOY.md.
   */
  appOrigin: string;
  /** Lets the first person create the admin account. Unset it afterwards. */
  bootstrapToken: string | null;
  /** Whether Fly-Client-IP can be believed. Only true behind Fly's proxy. */
  trustFlyProxy: boolean;
  /** Development only: a cookie that Safari accepts over http://localhost. */
  insecureCookies: boolean;
  /** Largest backup document accepted by PUT /api/sync, in bytes. */
  maxSyncBytes: number;
  /** Nobody can sign up beyond this many accounts. Invites still work. */
  maxAccounts: number;
  /** Signs notifications. Without it the app does not offer them. */
  vapidPrivateKey: string | null;
  /** Lets the hourly workflow wake the server for reminders. */
  pushTickToken: string | null;
  /** What is wrong with these two. Training needs neither, so it goes on. */
  pushProblems: string[];
  /** Ends the server after the hourly visit. Only on Fly, which restarts it. */
  sleepAfterTick: boolean;
}

function flag(env: NodeJS.ProcessEnv, name: string): boolean {
  const value = env[name] || "0";
  if (value !== "0" && value !== "1")
    throw new Error(`${name} must be 0 or 1, not "${value}".`);
  return value === "1";
}

function readOrigin(value: string, production: boolean): string {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.origin !== value)
    throw new Error(
      `APP_ORIGIN must be an origin such as https://formline.fly.dev, without a path or a final slash, not "${value}".`,
    );
  const local = url.protocol === "http:" && url.hostname === "localhost";
  if (url.protocol !== "https:" && (production || !local))
    throw new Error(
      "APP_ORIGIN must use https. Only development may use http://localhost.",
    );
  return value;
}

/** The only place that reads the environment. */
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const port = env.PORT || "8080";
  // 0 asks the system for a free port, which the tests use.
  if (!/^\d{1,5}$/.test(port) || Number(port) > 65535)
    throw new Error(`PORT must be a number from 0 to 65535, not "${port}".`);

  // Fly sets FLY_APP_NAME, so a lost NODE_ENV cannot loosen the rules there.
  const production = env.NODE_ENV === "production" || !!env.FLY_APP_NAME;
  if (production && !env.APP_ORIGIN)
    throw new Error("APP_ORIGIN must be set in production.");
  const appOrigin = readOrigin(
    env.APP_ORIGIN || `http://localhost:${port}`,
    production,
  );

  const insecureCookies = flag(env, "DEV_INSECURE_COOKIES");
  if (insecureCookies && (production || !appOrigin.startsWith("http:")))
    throw new Error(
      "DEV_INSECURE_COOKIES only works in development on http://localhost.",
    );

  const bootstrapToken = env.BOOTSTRAP_TOKEN || null;
  // It travels in a link, and it is the only thing guarding the first account.
  if (bootstrapToken && !/^[\w-]{32,200}$/.test(bootstrapToken))
    throw new Error(
      "BOOTSTRAP_TOKEN must be 32 to 200 letters, digits, hyphens or underscores.",
    );

  const maxSyncBytes = Number(env.MAX_SYNC_BYTES || 6 * 1024 * 1024);
  if (!Number.isSafeInteger(maxSyncBytes) || maxSyncBytes < 1024)
    throw new Error("MAX_SYNC_BYTES must be a whole number, at least 1024.");

  const maxAccounts = Number(env.MAX_ACCOUNTS || 50);
  if (!Number.isSafeInteger(maxAccounts) || maxAccounts < 1)
    throw new Error("MAX_ACCOUNTS must be a whole number, at least 1.");

  const pushProblems: string[] = [];
  let vapidPrivateKey = env.VAPID_PRIVATE_KEY || null;
  if (vapidPrivateKey && !/^[\w-]{43}$/.test(vapidPrivateKey)) {
    vapidPrivateKey = null;
    pushProblems.push(
      "NO NOTIFICATIONS: VAPID_PRIVATE_KEY must be 32 bytes as base64url, which is 43 characters.",
    );
  }
  let pushTickToken = env.PUSH_TICK_TOKEN || null;
  if (pushTickToken && !/^[\w-]{32,200}$/.test(pushTickToken)) {
    pushTickToken = null;
    pushProblems.push(
      "NO WORKOUT REMINDERS: PUSH_TICK_TOKEN must be 32 to 200 letters, digits, hyphens or underscores.",
    );
  }

  return {
    host: env.HOST || "0.0.0.0",
    port: Number(port),
    commit: env.COMMIT_SHA || null,
    distDir: env.DIST_DIR || fileURLToPath(new URL("../dist", import.meta.url)),
    databasePath:
      env.DATABASE_PATH ||
      (production
        ? "/data/formline.sqlite"
        : fileURLToPath(new URL(".data/formline.sqlite", import.meta.url))),
    createDatabaseDir: !production,
    appOrigin,
    bootstrapToken,
    trustFlyProxy: flag(env, "TRUST_FLY_PROXY"),
    insecureCookies,
    maxSyncBytes,
    maxAccounts,
    vapidPrivateKey,
    pushTickToken,
    pushProblems,
    sleepAfterTick: !!env.FLY_APP_NAME && env.SLEEP_AFTER_TICK === "1",
  };
}
