import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.ts";
import { type Config, readConfig } from "../config.ts";
import { type Db, openDatabase } from "../db.ts";
import { Push, type PushOptions } from "../push.ts";
import { codeIn, Device } from "./device.ts";

export const ORIGIN = "https://formline.test";
export const TOKEN = "bootstrap-token-for-tests-0123456789";
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** A real server on a real database file, with a clock the test controls. */
export class Harness {
  lines: string[] = [];
  /** Noon, so that adding a few hours stays on the same UTC day. */
  time = Date.parse("2027-01-10T12:00:00Z");
  /** What the server believes is left on the disk. */
  free = Infinity;
  /** The server's own, unless a test sets it before `start`. */
  transferMs: number | undefined;
  dir = mkdtempSync(join(tmpdir(), "formline-api-"));
  config: Config;
  /** Only with VAPID_PRIVATE_KEY. Tests call its `deliver` themselves. */
  push: Push | null = null;
  /** Stands in for the push services. Set it before `start`. */
  send: PushOptions["send"];
  /** Whether it sends what is due by itself. */
  timers = false;
  db!: Db;
  server!: Server;
  url = "";

  constructor(env: NodeJS.ProcessEnv = {}) {
    // Apart from the database: the server reads this folder at startup, and
    // reading SQLite's files in the process that has them open drops its locks.
    const dist = join(this.dir, "dist");
    mkdirSync(dist);
    writeFileSync(join(dist, "index.html"), "<!doctype html>");
    this.config = readConfig({
      NODE_ENV: "production",
      APP_ORIGIN: ORIGIN,
      BOOTSTRAP_TOKEN: TOKEN,
      DIST_DIR: dist,
      DATABASE_PATH: join(this.dir, "formline.sqlite"),
      TRUST_FLY_PROXY: "1",
      ...env,
    });
  }

  async start(): Promise<this> {
    this.db = openDatabase(this.config.databasePath);
    if (this.config.vapidPrivateKey)
      this.push = new Push(
        this.config,
        this.db,
        (line) => this.lines.push(line),
        { now: () => this.time, send: this.send, timers: this.timers },
      );
    this.server = createApp(
      this.config,
      this.db,
      (line) => this.lines.push(line),
      {
        now: () => this.time,
        push: this.push,
        freeBytes: () => this.free,
        ...(this.transferMs && { transferMs: this.transferMs }),
      },
    );
    await new Promise<void>((done) => this.server.listen(0, "127.0.0.1", done));
    const { port } = this.server.address() as AddressInfo;
    this.url = `http://127.0.0.1:${port}`;
    return this;
  }

  async stop(): Promise<void> {
    this.push?.stop();
    this.server.closeAllConnections();
    await new Promise((done) => this.server.close(done));
    this.db.close();
  }

  async destroy(): Promise<void> {
    await this.stop();
    rmSync(this.dir, { recursive: true });
  }

  #devices = 0;
  /** Each device has its own address, so limits do not mix between them. */
  device(authenticator?: Device["authenticator"]): Device {
    const device = new Device(this.url, this.config.appOrigin, authenticator);
    device.headers = { "Fly-Client-IP": `198.51.100.${++this.#devices}` };
    return device;
  }

  /** The first account, which is the admin. */
  async owner(): Promise<Device> {
    const device = this.device();
    const { status, text } = await device.join(TOKEN, "Owner");
    if (status !== 201) throw new Error(text);
    return device;
  }

  async invite(owner: Device): Promise<string> {
    const { status, body, text } = await owner.send("POST", "/api/invites", {});
    if (status !== 201) throw new Error(text);
    return codeIn(body.link);
  }

  #friends = 0;
  /** "Friend", "Friend 2" and so on, as no two people may share a name. */
  #friend() {
    return ++this.#friends > 1 ? `Friend ${this.#friends}` : "Friend";
  }
  /** Someone who joined with an invite. */
  async friend(owner: Device, name = this.#friend()): Promise<Device> {
    const device = this.device();
    const { status, text } = await device.join(await this.invite(owner), name);
    if (status !== 201) throw new Error(text);
    return device;
  }

  /** A new device of the same person, whose passkeys sync to it. */
  async another(device: Device): Promise<Device> {
    const second = this.device(device.authenticator);
    const { status, text } = await second.signIn();
    if (status !== 200) throw new Error(text);
    return second;
  }

  count(table: string): number {
    return this.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!
      .n as number;
  }
}
