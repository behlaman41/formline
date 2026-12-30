import { defineConfig } from "vitest/config";
import { offline } from "./pwa/plugin";

export default defineConfig({
  // Relative URLs let the build run from a domain root or any subfolder.
  base: "./",
  plugins: [offline()],
  build: {
    // iOS 15.4 and the Chrome of that month are the oldest the app is for. Vite
    // would build for Safari 16 by itself, and a later one for newer still. This
    // is about syntax only. It adds no missing methods, see src/compat.test.ts,
    // and the stylesheets have their own ways round what came later.
    target: ["safari15.4", "chrome99"],
    // Never inline small .woff2 subsets (e.g. cyrillic-ext) into CSS as data URLs;
    // keep them as precached files loaded on demand via unicode-range.
    assetsInlineLimit: 0,
    // Keep one stylesheet in the exact entry import order so lazy JS chunks
    // cannot reorder CSS rules.
    cssCodeSplit: false,
    // One script file, on purpose. Splitting it made the first visit about
    // 0.3 s quicker on a slow connection and nothing else measurably faster,
    // and it added a way to fail: a part that does not download leaves a
    // screen that cannot open, which Safari does not recover from without a
    // reload. The `import()` calls in the source stay, and resolve at once.
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
  test: {
    globals: true,
    include: ["src/**/*.test.{ts,tsx}", "server/**/*.test.ts"],
  },
});
