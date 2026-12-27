import type { AddressInfo } from "node:net";
import { preview, type PreviewServer } from "vite";
import { root } from "./build";

/** Vite's production preview on a free loopback port. */
export class Server {
  #running: PreviewServer | null = null;
  #port = 0;

  get url() {
    return `http://127.0.0.1:${this.#port}/`;
  }

  async start(outDir = process.env.FORMLINE_E2E_BUILD) {
    if (this.#running) return;
    this.#running = await preview({
      root,
      logLevel: "error",
      build: { outDir },
      // The first start takes any free port. Later ones must keep the origin.
      preview: { host: "127.0.0.1", port: this.#port, strictPort: true },
    });
    this.#port = (this.#running.httpServer.address() as AddressInfo).port;
  }

  /** Nothing is reachable afterwards, including by the service worker. */
  async stop() {
    const running = this.#running;
    this.#running = null;
    if (!running) return;
    const { httpServer } = running;
    if ("closeAllConnections" in httpServer) httpServer.closeAllConnections();
    await running.close();
  }
}
