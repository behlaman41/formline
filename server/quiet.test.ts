import { createServer, get, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAUSE_MS, Quiet, VISITOR_MS } from "./quiet.ts";

/** What comes through Fly's proxy says who it is from. */
const PERSON = { "Fly-Client-IP": "203.0.113.7" };
const TICK = "/api/push/tick";

describe("stopping after the hourly visit", () => {
  let server: Server;
  let url: string;
  let busy: () => boolean;
  let stop: ReturnType<typeof vi.fn<() => void>>;
  let time: number;
  /** Ends the answer to /slow. */
  let finish: () => void;

  beforeEach(async () => {
    // Only the pause is faked. Requests are real.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    busy = () => false;
    stop = vi.fn<() => void>();
    time = 1e12;
    server = createServer((request, response) => {
      response.statusCode = request.url === `${TICK}?wrong` ? 401 : 200;
      if (request.url === "/slow") finish = () => response.end();
      else response.end();
    });
    new Quiet({ busy: () => busy(), stop, now: () => time }).watch(server);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => {
    vi.useRealTimers();
    server.closeAllConnections();
    server.close();
  });

  /** Until the server, too, knows that its answer is out. */
  const settle = () => new Promise((done) => setImmediate(done));
  const visit = (path: string, headers = {}) =>
    new Promise<void>((done, fail) => {
      get(url + path, { headers, agent: false }, (response) =>
        response.resume().on("end", async () => {
          for (let n = 0; n < 20; n++) await settle();
          done();
        }),
      ).on("error", fail);
    });
  const wait = (ms = PAUSE_MS) => {
    time += ms;
    vi.advanceTimersByTime(ms);
  };

  it("happens a moment after a visit to a server that nobody uses", async () => {
    await visit("/healthz");
    await visit(TICK);
    wait(PAUSE_MS - 1);
    expect(stop).not.toHaveBeenCalled();
    // Fly's own check does not count.
    await visit("/healthz");
    wait(1);
    expect(stop).toHaveBeenCalledOnce();
  });

  it("never happens without a visit", async () => {
    await visit("/", PERSON);
    await visit("/healthz");
    wait(24 * 60 * 60_000);
    expect(stop).not.toHaveBeenCalled();
  });

  it("does not happen while someone was here a short while ago", async () => {
    await visit("/api/session", PERSON);
    wait(VISITOR_MS - PAUSE_MS - 1);
    await visit(TICK);
    wait();
    expect(stop).not.toHaveBeenCalled();
    // By the next visit they are long gone.
    wait(60 * 60_000);
    await visit(TICK);
    wait();
    expect(stop).toHaveBeenCalledOnce();
  });

  it.each([
    ["opens the app", "/", PERSON],
    ["has an app that asks whether the site is there", "/healthz", PERSON],
    ["tries a wrong token", `${TICK}?wrong`, PERSON],
  ])(
    "does not happen when someone %s right after",
    async (_, path, headers) => {
      await visit(TICK);
      wait(PAUSE_MS - 1);
      await visit(path, headers);
      wait(60_000);
      expect(stop).not.toHaveBeenCalled();
    },
  );

  it("does not cut off an answer, however long it takes", async () => {
    const slow = visit("/slow", PERSON);
    await vi.waitFor(() => expect(finish).toBeDefined());
    wait(VISITOR_MS * 2);
    await visit(TICK);
    wait();
    expect(stop).not.toHaveBeenCalled();
    finish();
    await slow;
  });

  it("does not happen while a rest runs or something is being sent", async () => {
    busy = () => true;
    await visit(TICK);
    wait();
    expect(stop).not.toHaveBeenCalled();
    busy = () => {
      throw new Error("The database is gone");
    };
    await visit(TICK);
    wait();
    expect(stop).not.toHaveBeenCalled();
  });
});
