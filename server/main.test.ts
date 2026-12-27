import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { readConfig } from "./config.ts";

describe("config", () => {
  it("defaults to all interfaces on port 8080", () => {
    expect(readConfig({})).toEqual({
      host: "0.0.0.0",
      port: 8080,
      commit: null,
      distDir: fileURLToPath(new URL("../dist", import.meta.url)),
    });
  });

  it("reads the environment", () => {
    expect(
      readConfig({
        HOST: "127.0.0.1",
        PORT: "3000",
        COMMIT_SHA: "abc",
        DIST_DIR: "/srv",
      }),
    ).toEqual({
      host: "127.0.0.1",
      port: 3000,
      commit: "abc",
      distDir: "/srv",
    });
  });

  it.each(["http", "-1", "65536", "80.5"])("rejects PORT=%s", (PORT) => {
    expect(() => readConfig({ PORT })).toThrow(/PORT/);
  });
});

describe("process", () => {
  let distDir: string;
  let child: ChildProcess;
  let output = "";

  beforeAll(() => {
    distDir = mkdtempSync(join(tmpdir(), "formline-main-"));
    writeFileSync(join(distDir, "index.html"), "<!doctype html>");
  });
  afterEach(() => {
    child.kill("SIGKILL");
  });
  afterAll(() => rmSync(distDir, { recursive: true }));

  async function start(): Promise<number> {
    output = "";
    child = spawn(
      process.execPath,
      [fileURLToPath(new URL("main.ts", import.meta.url))],
      {
        env: { HOST: "127.0.0.1", PORT: "0", DIST_DIR: distDir },
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    child.stdout!.on("data", (chunk) => (output += chunk));
    await expect.poll(() => output).toMatch(/listening on .*:\d+\n/);
    return Number(/:(\d+)\n/.exec(output)![1]);
  }

  it.each(["SIGTERM", "SIGINT"] as const)(
    "finishes an open request, then exits cleanly on %s",
    async (signal) => {
      const port = await start();
      const exited = once(child, "exit");
      const socket = connect(port, "127.0.0.1");
      let reply = "";
      socket.on("data", (chunk) => (reply += chunk));
      socket.write("GET /healthz HTTP/1.1\r\nHost: localhost\r\n");
      // A full request on another connection shows the first has arrived.
      await fetch(`http://127.0.0.1:${port}/`);

      child.kill(signal);
      await expect.poll(() => output).toContain(signal);
      await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
      socket.write("\r\n");
      await expect.poll(() => reply).toContain('"status":"ok"');
      expect(await exited).toEqual([0, null]);
    },
    15_000,
  );
});
