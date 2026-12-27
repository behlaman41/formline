import source from "../pwa/sw.js?raw";

const ORIGIN = "https://example.test";
type Listener = (event: any) => void;
type Window = { id: string; url: string };

/** What every worker on one origin shares. */
class Browser {
  stores = new Map<string, Map<string, Response>>();
  windows: Window[] = [];
  open(id: string, url = "/app/") {
    this.windows.push({ id, url: ORIGIN + url });
  }
  names = () => [...this.stores.keys()];
}

/** Runs the real worker source against small in-memory browser fakes. */
function worker(
  revision: string,
  files: Record<string, string>,
  browser: Browser,
  folder = "/app/",
) {
  const { stores } = browser;
  const listeners: Record<string, Listener> = {};
  const network = vi.fn(async (input: Request | string): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const body = files["." + ("/" + url.pathname.slice(folder.length))];
    return new Response(body ?? "missing", {
      status: body === undefined ? 404 : 200,
    });
  });
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        put: async (key: string, value: Response) => void store.set(key, value),
        match: async (key: string) => store.get(key)?.clone(),
      };
    },
    has: async (name: string) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const self = {
    registration: { scope: ORIGIN + folder, installing: null as unknown },
    addEventListener: (type: string, listener: Listener) =>
      (listeners[type] = listener),
    clients: { claim: vi.fn(), matchAll: async () => browser.windows },
  };
  const script = source
    .replace(
      "= __PRECACHE__",
      () => "= " + JSON.stringify(Object.keys(files).map((url) => [url, ""])),
    )
    .replace("__REVISION__", revision);
  new Function("self", "caches", "fetch", script)(self, caches, network);
  return {
    self,
    network,
    async send(type: "install" | "activate") {
      let work: unknown;
      listeners[type]({ waitUntil: (value: unknown) => (work = value) });
      await work;
    },
    /** The page a launch, or a reload of window `reloads`, would show. */
    async launch(reloads?: string) {
      const page = await this.fetch(
        folder,
        { mode: "navigate", cache: reloads ? "no-cache" : "default" },
        reloads,
      );
      return page?.text();
    },
    /** What window `id` hears when it asks to reload into the newest version. */
    async openNewest(id: string) {
      const postMessage = vi.fn();
      let work: unknown;
      listeners.message({
        data: "open-newest",
        source: { id },
        ports: [{ postMessage }],
        waitUntil: (value: unknown) => (work = value),
      });
      await work;
      return postMessage.mock.calls[0]?.[0];
    },
    /** Undefined when the worker leaves the request to the browser. */
    async fetch(
      url: string,
      init: { method?: string; mode?: string; cache?: string } = {},
      clientId = "",
    ) {
      let answer: Promise<Response> | undefined;
      listeners.fetch({
        clientId,
        request: {
          url: new URL(url, ORIGIN).href,
          method: "GET",
          mode: "cors",
          ...init,
        },
        respondWith: (value: Promise<Response>) => (answer = value),
      });
      return answer && (await answer);
    },
  };
}

const v1 = { "./": "shell 1", "./assets/a.js": "code 1" };
const v2 = { "./": "shell 2", "./assets/b.js": "code 2" };

async function installed(browser = new Browser()) {
  const sw = worker("1", v1, browser);
  await sw.send("install");
  await sw.send("activate");
  return { browser, sw };
}

describe("offline worker", () => {
  it("serves the whole app without a network after installing", async () => {
    const { sw } = await installed();
    sw.network.mockRejectedValue(new TypeError("offline"));
    for (const url of ["/app/", "/app/?source=home", "/app/index.html"])
      expect(await (await sw.fetch(url, { mode: "navigate" }))?.text()).toBe(
        "shell 1",
      );
    expect(await (await sw.fetch("/app/assets/a.js"))?.text()).toBe("code 1");
    const stray = await sw.fetch("/app/plan", { mode: "navigate" });
    expect(stray?.headers.get("location")).toBe(ORIGIN + "/app/");
  });

  it("leaves other requests alone", async () => {
    const { sw } = await installed();
    expect(await sw.fetch("https://elsewhere.test/app/")).toBeUndefined();
    expect(await sw.fetch("/other/", { mode: "navigate" })).toBeUndefined();
    expect(await sw.fetch("/app/", { method: "POST" })).toBeUndefined();
    expect((await sw.fetch("/app/unknown.js"))?.status).toBe(404);
  });

  it("falls back to the network if the browser evicted the cache", async () => {
    const { browser, sw } = await installed();
    browser.stores.clear();
    expect(await sw.launch()).toBe("shell 1");
    expect(await (await sw.fetch("/app/assets/a.js"))?.text()).toBe("code 1");
  });

  // Chrome can accept skipWaiting() and still never activate the new worker
  // while a page is open. Here the new worker never activates at all.
  it("opens an update even if the old worker stays active", async () => {
    const { browser, sw } = await installed();
    browser.open("a");
    await worker("2", v2, browser).send("install");
    sw.network.mockRejectedValue(new TypeError("offline"));
    expect(await sw.launch("a")).toBe("shell 2");
    expect(await (await sw.fetch("/app/assets/b.js"))?.text()).toBe("code 2");

    browser.windows = [];
    await worker("3", { "./": "shell 3" }, browser).send("install");
    expect(await sw.launch()).toBe("shell 3");
  });

  it("keeps one version while any other window is open", async () => {
    const { browser, sw } = await installed();
    browser.open("a");
    await worker("2", v2, browser).send("install");
    expect(await sw.launch()).toBe("shell 1");
    browser.open("b");
    expect(await sw.launch("a")).toBe("shell 1");
    expect(await (await sw.fetch("/app/assets/a.js"))?.text()).toBe("code 1");
    // A link from window b opens a new one. Window b itself stays.
    browser.windows = [{ id: "b", url: ORIGIN + "/app/" }];
    const linked = await sw.fetch("/app/", { mode: "navigate" }, "b");
    expect(await linked?.text()).toBe("shell 1");
    expect(await sw.launch("b")).toBe("shell 2");
  });

  // Safari reports a reload as a plain navigation from nowhere.
  it("opens an update on a reload it cannot recognise, once asked", async () => {
    const { browser, sw } = await installed();
    expect(await sw.launch()).toBe("shell 1");
    browser.open("a");
    const next = worker("2", v2, browser);
    await next.send("install");
    expect(await sw.launch()).toBe("shell 1");
    // The new worker answers while the old one still serves the pages.
    browser.open("b");
    expect(await next.openNewest("a")).toBe("busy");
    expect(await sw.launch()).toBe("shell 1");
    browser.windows.pop();
    expect(await next.openNewest("a")).toBe("ready");
    expect(await sw.launch()).toBe("shell 2");
    // Whatever launches before that reload gets the same version.
    browser.open("b");
    expect(await sw.launch()).toBe("shell 2");
  });

  it("does not switch versions under an open window on activation", async () => {
    const { browser, sw } = await installed();
    expect(await sw.launch()).toBe("shell 1");
    browser.open("a");
    const next = worker("2", v2, browser);
    await next.send("install");
    await next.send("activate");
    expect(await (await next.fetch("/app/assets/a.js"))?.text()).toBe("code 1");
    browser.open("b");
    expect(await next.launch("b")).toBe("shell 1");
  });

  it("removes old versions but not newer or unfinished ones", async () => {
    const { browser, sw } = await installed();
    const [first] = browser.names();
    const two = worker("2", v2, browser);
    await two.send("install");
    await worker("3", { "./": "shell 3" }, browser).send("install");
    const downloading = first.replace(/1$/, "4");
    browser.stores.set(downloading, new Map());
    expect(await sw.launch()).toBe("shell 3");
    two.self.registration.installing = {};
    await two.send("activate");
    expect(browser.names()).not.toContain(first);
    expect(browser.names()).toContain(downloading);
    expect(await two.launch()).toBe("shell 3");
    // With no install running, an unfinished download was abandoned.
    two.self.registration.installing = null;
    await two.send("activate");
    expect(browser.names()).not.toContain(downloading);
  });

  it("discards an incomplete update", async () => {
    const { browser, sw } = await installed();
    const before = browser.names();
    const next = worker("2", v2, browser);
    next.network.mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(next.send("install")).rejects.toThrow("503");
    expect(browser.names()).toEqual(before);
    expect(await sw.launch()).toBe("shell 1");
  });

  it("ignores a download that was cut off", async () => {
    const { browser, sw } = await installed();
    const name = browser.names().find((key) => key.endsWith("1"))!;
    browser.stores.set(
      name.replace(/1$/, "2"),
      new Map([[ORIGIN + "/app/", new Response("half")]]),
    );
    expect(await sw.launch()).toBe("shell 1");
  });

  it("can roll back to a version it still holds", async () => {
    const { browser, sw } = await installed();
    await worker("2", v2, browser).send("install");
    expect(await sw.launch()).toBe("shell 2");
    const again = worker("1", v1, browser);
    await again.send("install");
    expect(again.network).not.toHaveBeenCalled();
    expect(await sw.launch()).toBe("shell 1");
  });

  it.each(["/other/", "/app2/", "/"])(
    "is isolated from a copy in %s",
    async (folder) => {
      const { browser, sw } = await installed();
      const other = worker("1", { "./": "other 1" }, browser, folder);
      await other.send("install");
      await other.send("activate");
      browser.stores.set("unrelated", new Map());
      const theirs = browser
        .names()
        .filter((name) => !name.includes(` ${ORIGIN}/app/ `));

      // Their open window does not hold back this copy's update.
      browser.open("theirs", folder);
      browser.open("ours");
      const next = worker("2", v2, browser);
      await next.send("install");
      expect(await sw.launch("ours")).toBe("shell 2");
      await next.send("activate");
      expect(browser.names()).toEqual(expect.arrayContaining(theirs));
      expect(await other.launch("theirs")).toBe("other 1");
    },
  );
});
