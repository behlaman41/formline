import type { AddressInfo } from "node:net";
import { createApp } from "./app.ts";
import { readConfig } from "./config.ts";

/** Shorter than kill_timeout in fly.toml, so Fly never has to force it. */
const SHUTDOWN_MS = 5_000;

const config = readConfig(process.env);
const server = createApp(config, console.log);

server.listen(config.port, config.host, () => {
  const { port } = server.address() as AddressInfo;
  console.log(
    `Formline ${config.commit ?? "(local build)"} listening on http://${config.host}:${port}`,
  );
});

let stopping = false;
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: finishing open requests`);
  // Stops new connections and closes idle ones. The process then exits by
  // itself once the remaining requests are answered.
  server.close();
  setTimeout(() => server.closeAllConnections(), SHUTDOWN_MS).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
