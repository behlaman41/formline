import { type ChildProcess, execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  request as forward,
  type Server,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { App } from "./app";
import { root } from "./build";

const TOKEN = "bootstrap-token-for-e2e-tests-0123456789";

/** What can go wrong between a browser and the server. */
export type Fault =
  | { status: number; body?: object; headers?: Record<string, string> }
  /** The request never arrives. */
  | "drop"
  /** The request arrives and is carried out, but its answer is lost. */
  | "lose answer"
  /** The request arrives once this is over. */
  | Promise<void>;

/**
 * The real server with an empty database. A small proxy stands in front of it,
 * so that tests can lose requests without the server having hooks for that.
 */
export class AccountServer {
  /** Asked about every request. */
  fault: (request: IncomingMessage) => Fault | undefined = () => undefined;
  /** Method, path and answer of every API request that arrived here. */
  seen: { method: string; path: string; status: number }[] = [];
  /** The headers of every upload that arrived, about what it takes over. */
  uploads: { base?: string; replaces?: string }[] = [];
  /** Settings for the server, from its next start. */
  env: Record<string, string> = {};
  #dir = mkdtempSync(join(tmpdir(), "formline-e2e-accounts-"));
  #proxy: Server | null = null;
  #port = 0;
  #child: ChildProcess | null = null;
  #childPort = 0;

  get origin() {
    return `http://localhost:${this.#port}`;
  }
  get url() {
    return `${this.origin}/`;
  }
  /** The link with which the first person, the admin, joins. */
  get firstLink() {
    return `${this.url}#/join/${TOKEN}`;
  }

  /** Makes the site reachable. The address stays the same after `stop`. */
  async start() {
    this.#proxy = createServer(async (request, response) => {
      const path = request.url!;
      const note = (status: number) => {
        if (path.startsWith("/api"))
          this.seen.push({ method: request.method!, path, status });
      };
      if (request.method === "PUT")
        this.uploads.push({
          base: request.headers["if-match"],
          replaces: request.headers["formline-replaces"] as string | undefined,
        });
      const chosen = this.fault(request);
      const fault = chosen instanceof Promise ? void (await chosen) : chosen;
      if (fault === "drop") {
        note(0);
        request.socket.destroy();
        return;
      }
      if (typeof fault === "object") {
        note(fault.status);
        request.resume();
        response.writeHead(fault.status, {
          "Content-Type": "application/json",
          ...fault.headers,
        });
        response.end(JSON.stringify(fault.body ?? {}));
        return;
      }
      const passed = forward(
        {
          host: "127.0.0.1",
          port: this.#childPort,
          path,
          method: request.method,
          headers: request.headers,
        },
        (answer) => {
          if (fault === "lose answer") {
            answer.resume().on("end", () => {
              note(0);
              request.socket.destroy();
            });
            return;
          }
          note(answer.statusCode!);
          response.writeHead(answer.statusCode!, answer.headers);
          answer.pipe(response);
        },
      );
      passed.on("error", () => request.socket.destroy());
      request.pipe(passed);
    });
    this.#proxy.listen(this.#port, "localhost");
    await once(this.#proxy, "listening");
    this.#port = (this.#proxy.address() as AddressInfo).port;
    if (!this.#child) await this.#startServer();
  }

  /** Nothing is reachable afterwards. The server keeps its data. */
  async stop() {
    const proxy = this.#proxy;
    this.#proxy = null;
    if (!proxy) return;
    proxy.closeAllConnections();
    proxy.close();
    await once(proxy, "close");
  }

  async destroy() {
    await this.stop();
    await this.#stopServer();
    rmSync(this.#dir, { recursive: true, force: true });
  }

  get #env() {
    return {
      HOST: "127.0.0.1",
      PORT: "0",
      APP_ORIGIN: this.origin,
      DEV_INSECURE_COOKIES: "1",
      BOOTSTRAP_TOKEN: TOKEN,
      DIST_DIR: process.env.FORMLINE_E2E_BUILD,
      DATABASE_PATH: join(this.#dir, "formline.sqlite"),
      ...this.env,
    };
  }

  async #startServer() {
    const child = spawn(process.execPath, [join(root, "server/main.ts")], {
      env: this.#env,
      stdio: ["ignore", "pipe", "inherit"],
    });
    this.#child = child;
    this.#childPort = await new Promise<number>((resolve, reject) => {
      let output = "";
      child.stdout!.on("data", (chunk) => {
        output += chunk;
        const [, found] = /listening on .*:(\d+)\n/.exec(output) ?? [];
        if (found) resolve(Number(found));
      });
      child.once("exit", () => reject(new Error("The server exited early.")));
    });
  }

  async #stopServer() {
    const child = this.#child;
    this.#child = null;
    if (!child) return;
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    await exited;
  }

  /** The operator's command line. */
  async ops(...args: string[]): Promise<string> {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [join(root, "server/ops.ts"), ...args],
      { env: this.#env },
    );
    return stdout;
  }

  backup(name: string) {
    return this.ops("backup", join(this.#dir, name));
  }
  /** As docs/DEPLOY.md describes it, with the restart it asks for. */
  async restore(name: string) {
    await this.ops("restore", join(this.#dir, name));
    await this.restart();
  }
  async restart() {
    await this.#stopServer();
    await this.#startServer();
  }

  /** What is stored for the person signed in on this page, oldest first. */
  async stored(page: Page): Promise<{ history: { name: string }[] }[]> {
    const id = await accountId(page);
    const { revisions } = JSON.parse(await this.ops("export", id)) as {
      revisions: { data: { state: { history: { name: string }[] } } }[];
    };
    return revisions.map(({ data }) => data.state);
  }
}

export const accountId = (page: Page): Promise<string> =>
  page.evaluate(async () => {
    const answer = await fetch("/api/session");
    return (await answer.json()).account.id;
  });

/** The passkeys of one page, in Chrome's own test authenticator. */
export class Passkeys {
  private constructor(
    private readonly session: Awaited<
      ReturnType<BrowserContext["newCDPSession"]>
    >,
    private readonly id: string,
  ) {}

  static async on(page: Page) {
    const session = await page.context().newCDPSession(page);
    await session.send("WebAuthn.enable");
    const { authenticatorId } = await session.send(
      "WebAuthn.addVirtualAuthenticator",
      {
        options: {
          protocol: "ctap2",
          ctap2Version: "ctap2_1",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      },
    );
    return new Passkeys(session, authenticatorId);
  }

  async list() {
    const { credentials } = await this.session.send("WebAuthn.getCredentials", {
      authenticatorId: this.id,
    });
    return credentials;
  }
  /** What a passkey provider does when it syncs to another device. */
  async copyTo(other: Passkeys) {
    await other.replace(await this.list());
  }
  async replace(credentials: Awaited<ReturnType<Passkeys["list"]>>) {
    const { session, id: authenticatorId } = this;
    await session.send("WebAuthn.clearCredentials", { authenticatorId });
    for (const credential of credentials)
      await session.send("WebAuthn.addCredential", {
        authenticatorId,
        credential,
      });
  }
  /** Whether the person passes the check of their screen lock. */
  async verified(isUserVerified: boolean) {
    await this.session.send("WebAuthn.setUserVerified", {
      authenticatorId: this.id,
      isUserVerified,
    });
  }
}

/** A person's browser with the app open in it. */
export class Device extends App {
  passkeys!: Passkeys;

  get status() {
    return this.page.getByTestId("sync-status");
  }
  /** Opens Settings and waits for the sync status there. */
  async expectStatus(text: string | RegExp) {
    await this.tab("Settings");
    await expect(this.status).toHaveText(text, { timeout: 15_000 });
  }
  get welcome() {
    return this.heading("Plan and log your workouts");
  }
  /** What a device shows once someone signed out: its log waits for them. */
  get closed() {
    return this.heading("Sign in");
  }
  /** Creates an account from there, or where someone signed out. */
  async signUp(name: string) {
    await expect(this.welcome.or(this.closed)).toBeVisible();
    if (await this.closed.isVisible())
      await this.button("Create account").click();
    const field = this.page.getByRole("textbox", { name: "Your name" });
    await field.fill(name);
    await this.button("Create account").click();
    await expect(field).toBeHidden();
  }
  /** Signs in from there, or on a device where someone signed out. */
  async signIn() {
    await expect(this.welcome.or(this.closed)).toBeVisible();
    if (await this.welcome.isVisible()) await this.button("Sign in").click();
    await expect(this.heading("Sign in")).toBeVisible();
    await this.button("Sign in with a passkey").click();
    await expect(this.heading("Sign in")).toBeHidden({ timeout: 20_000 });
  }
  /** Signs in from Settings, where someone was signed out by the server. */
  async signInFromSettings() {
    await this.region("Account")
      .getByRole("button", { name: "Sign in" })
      .click();
    await expect(this.heading("Sign in")).toBeVisible();
    await this.button("Sign in with a passkey").click();
  }
  /** Signs out from the account page. */
  async signOut() {
    await this.manage();
    await this.button("Sign out").click();
    await this.confirm("Sign out?", "Sign out");
    await expect(this.closed).toBeVisible();
  }
  /** Opens the app as it was before this site had accounts. */
  async openWithoutAccounts() {
    await this.page.goto(`${this.url}healthz`);
    await this.page.evaluate(() =>
      localStorage.setItem(
        "formline-accounts",
        JSON.stringify({ found: false, at: Date.now() }),
      ),
    );
    await this.open();
  }
  /** The site gets accounts. The next launch finds out. */
  async forgetNoAccounts() {
    await this.page.evaluate(() =>
      localStorage.removeItem("formline-accounts"),
    );
  }
  async join(link: string, name: string) {
    await this.page.goto(link);
    await this.page.getByRole("textbox", { name: "Your name" }).fill(name);
    await this.button("Create passkey and join").click();
    // The form stays, busy, until the log is open.
    await expect(this.page.getByLabel("Your name")).toBeHidden();
    expect(new URL(this.page.url()).hash).not.toContain("join");
  }
  /** Logs every set of the next workout and finishes it. */
  async train(day: { name: string; lifts: { sets: number }[] }, kg = "60") {
    await this.tab("Today");
    await this.start(day.name);
    for (const lift of day.lifts)
      for (let n = 1; n <= lift.sets; n++)
        await this.workout.log(n, { kg, reps: "10", rir: "2" });
    await this.workout.finish();
    await expect(this.workout.summary(day.name)).toBeVisible();
    await this.button("Done").click();
  }
  /** The number of finished workouts, from Settings. */
  async workouts(): Promise<number> {
    await this.tab("Settings");
    const text = await this.region("Your data").innerText();
    return Number(/(\d+) workouts?/.exec(text)![1]);
  }
  async manage() {
    await this.tab("Settings");
    await this.button("Manage account").click();
    await expect(this.heading("Account")).toBeVisible();
  }
  /** A sheet that closes takes its step out of the browser's history. */
  async sheetsClosed() {
    await expect(this.page.getByRole("dialog")).toHaveCount(0);
    await expect
      .poll(() => this.page.evaluate(() => history.state?.formline?.layer))
      .toBe(0);
  }
  /** Opens the sheet for an invite and makes its link, which it returns. */
  async invite() {
    await this.button("Create invite").click();
    await this.button("Create link").click();
    return this.page.getByTestId("secret-link").innerText();
  }
  /** Copies the link that is open, so nobody asks what becomes of it. */
  async handOver() {
    // The clipboard is not what these tests are about.
    await this.page.getByTestId("secret-link").dispatchEvent("copy");
    await this.button("Close").click();
  }
  /** Presses the button of the confirmation that is open. */
  async confirm(title: string | RegExp, action: string) {
    await this.sheet(title).getByRole("button", { name: action }).click();
  }
  /** Runs something that downloads a file first, and returns its content. */
  async downloading(work: () => Promise<void>) {
    const waiting = this.page.waitForEvent("download");
    await work();
    const download = await waiting;
    const { readFile } = await import("node:fs/promises");
    return {
      name: download.suggestedFilename(),
      data: JSON.parse(await readFile(await download.path(), "utf8")),
    };
  }
}

interface Fixtures {
  site: AccountServer;
  /** Opens Formline in a separate browser profile with no data. */
  device: () => Promise<Device>;
}

export const test = base.extend<Fixtures>({
  site: async ({}, use) => {
    const site = new AccountServer();
    await site.start();
    await use(site);
    await site.destroy();
  },
  device: async ({ browser, contextOptions, site, browserName }, use) => {
    const contexts: BrowserContext[] = [];
    const problems: string[] = [];
    await use(async () => {
      const context = await browser.newContext(contextOptions);
      contexts.push(context);
      context.on("weberror", (e) => problems.push(`page: ${e.error().stack}`));
      context.on("console", (m) => {
        // Browsers report every 401 and 412 this way, expected or not.
        if (m.type() === "error" && !/Failed to load resource/.test(m.text()))
          problems.push(`console: ${m.text()}`);
      });
      const page = await context.newPage();
      const device = new Device(page, site.url);
      if (browserName === "chromium") device.passkeys = await Passkeys.on(page);
      return device;
    });
    for (const context of contexts) await context.close();
    expect(problems).toEqual([]);
  },
});
export { expect };
