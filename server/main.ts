import type { AddressInfo } from "node:net";
import { createApp } from "./app.ts";
import { type Config, readConfig } from "./config.ts";
import { canBootstrap } from "./codes.ts";
import {
  type Db,
  housekeep,
  LostDatabaseError,
  openDatabase,
  storageProblem,
} from "./db.ts";
import { checkFile, isChecking } from "./integrity.ts";
import { Push } from "./push.ts";
import { Quiet } from "./quiet.ts";

/** Shorter than kill_timeout in fly.toml, so Fly never has to force it. */
const SHUTDOWN_MS = 5_000;
const HOUSEKEEPING_MS = 10 * 60_000;
/** After the requests that woke the machine up, then once a day. */
const FIRST_CHECK_MS = 5_000;
const CHECK_MS = 24 * 60 * 60_000;

// The database and its companion files are for this user only.
process.umask(0o077);

function refuse(error: unknown): never {
  console.error(`Formline cannot start: ${(error as Error).message}`);
  process.exit(1);
}

let config: Config;
try {
  config = readConfig(process.env);
} catch (error) {
  refuse(error);
}

let db: Db | null = null;
try {
  db = openDatabase(config.databasePath, {
    createDir: config.createDatabaseDir,
    guard: !config.createDatabaseDir,
    log: console.log,
  });
  if (config.bootstrapToken && !canBootstrap({ db, config }))
    console.log(
      "BOOTSTRAP_TOKEN is no longer needed. Remove it with: fly secrets unset BOOTSTRAP_TOKEN",
    );
} catch (error) {
  // A missing volume or a newer schema is a mistake in the deploy, and has to
  // stop it. A full disk, a damaged file or a lost one is not: the app works
  // without accounts, and the operator needs a running machine to repair it.
  if (!(error instanceof LostDatabaseError) && !storageProblem(error))
    refuse(error);
  db?.close();
  db = null;
  console.error(
    `*** DATABASE UNAVAILABLE: ${(error as Error).message}\n*** The app is served without accounts and sync, which answer 503. See "When the database is unavailable" in docs/DEPLOY.md. ***`,
  );
}

for (const problem of config.pushProblems)
  console.error(`*** ${problem} See docs/DEPLOY.md. ***`);

let push: Push | null = null;
if (config.vapidPrivateKey && db)
  try {
    push = new Push(config, db, console.log);
    if (!config.pushTickToken)
      console.log(
        "PUSH_TICK_TOKEN is not set, so nothing wakes this server for workout reminders. See docs/DEPLOY.md.",
      );
  } catch (error) {
    // The key was wrong from the start, and training does not need it.
    console.error(
      `*** NO NOTIFICATIONS: VAPID_PRIVATE_KEY is ${(error as Error).message}. See docs/DEPLOY.md. ***`,
    );
  }

let damaged = false;
const server = createApp(config, db, console.log, {
  isDamaged: () => damaged,
  push,
});

if (push && config.sleepAfterTick) {
  const notifications = push;
  new Quiet({
    busy: () => isChecking() || notifications.busy,
    stop: () => shutdown("Nobody here after the hourly visit"),
  }).watch(server);
}

server.listen(config.port, config.host, () => {
  const { port } = server.address() as AddressInfo;
  console.log(
    `Formline ${config.commit ?? "(local build)"} listening on http://${config.host}:${port}`,
  );
  // Only now, because staying awake takes a request to this server itself.
  void push?.deliver();
});
// The last request has been answered. Closing also folds the write-ahead log
// back into the database file.
server.on("close", () => db?.close());

if (db) {
  const open = db;
  const tidy = () => {
    try {
      housekeep(open, Date.now());
    } catch (error) {
      console.error(`Housekeeping failed: ${(error as Error).message}`);
    }
  };
  // Right away too, as the machine often stops before the first ten minutes
  // are over. It takes a few milliseconds.
  setImmediate(tidy);
  setInterval(tidy, HOUSEKEEPING_MS).unref();

  const check = async () => {
    try {
      const start = performance.now();
      const result = await checkFile(config.databasePath);
      const seconds = (performance.now() - start) / 1000;
      console.log(`Checked the database in ${seconds.toFixed(1)}s`);
      damaged = result !== "ok";
      if (damaged) console.error(`*** THE DATABASE IS DAMAGED: ${result} ***`);
    } catch (error) {
      console.error(
        `Checking the database failed: ${(error as Error).message}`,
      );
    }
  };
  setTimeout(check, FIRST_CHECK_MS).unref();
  setInterval(check, CHECK_MS).unref();
}

let stopping = false;
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: finishing open requests`);
  push?.stop();
  // Stops new connections and closes idle ones. The process then exits by
  // itself once the remaining requests are answered.
  server.close();
  setTimeout(() => server.closeAllConnections(), SHUTDOWN_MS).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
