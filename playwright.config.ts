import { existsSync } from "node:fs";
import { defineConfig, webkit } from "@playwright/test";

// Run: npx playwright test [--project=chrome]
//
// Global setup builds the app into a temporary folder, never dist. Each test
// serves that build on its own free loopback port and stops it afterwards.
//
// Chrome is the installed browser. WebKit runs when Playwright's own build is
// installed, or when WEBKIT_EXECUTABLE points to another one.
const phone = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
};
const webkitPath = process.env.WEBKIT_EXECUTABLE ?? webkit.executablePath();

export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  outputDir: "test-results/e2e",
  globalSetup: "./tests/support/build.ts",
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  // A retry would hide an unreliable save or resume.
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  expect: { timeout: 7_000 },
  reporter: "list",
  use: {
    ...phone,
    actionTimeout: 7_000,
    reducedMotion: "reduce",
    serviceWorkers: "allow",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chrome", use: { browserName: "chromium", channel: "chrome" } },
    ...(existsSync(webkitPath)
      ? [
          {
            name: "webkit",
            use: {
              browserName: "webkit" as const,
              launchOptions: { executablePath: webkitPath },
            },
          },
        ]
      : []),
  ],
});
