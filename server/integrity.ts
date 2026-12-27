/**
 * Checks the whole database file on a thread of its own, because it can take
 * seconds and SQLite would hold up every request meanwhile.
 */
import { DatabaseSync } from "node:sqlite";
import {
  isMainThread,
  parentPort,
  Worker,
  workerData,
} from "node:worker_threads";
import { quickCheck, storageProblem } from "./db.ts";

/**
 * "ok", or what is wrong with the file. Rejects if the check itself could not
 * run. Does not keep a process alive.
 */
export function checkFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { checkDatabase: path },
      resourceLimits: { maxOldGenerationSizeMb: 32 },
    });
    worker.unref();
    worker.once("message", resolve);
    worker.once("error", reject);
  });
}

if (!isMainThread && workerData?.checkDatabase) {
  const db = new DatabaseSync(workerData.checkDatabase, { readOnly: true });
  let result: string;
  try {
    result = quickCheck(db);
  } catch (error) {
    // Some damage is reported by failing to read at all.
    if (storageProblem(error) !== "unavailable") throw error;
    result = (error as Error).message;
  } finally {
    db.close();
  }
  parentPort!.postMessage(result);
}
