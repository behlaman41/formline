const sources = import.meta.glob<string>("./**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/**
 * These came with iOS 16. The build changes syntax for older browsers but adds
 * no missing methods, so on iOS 15 the screen that calls one breaks. Everything
 * else the app needs is in 15.4.
 */
const TOO_NEW = /\.(with|toReversed|toSorted|toSpliced)\s*\(/;

it("uses no array methods that older iPhones lack", () => {
  const app = Object.entries(sources).filter(
    ([path]) => !/\.test\.tsx?$|\/testing\/|^\.\/simulation\//.test(path),
  );
  expect(app.length).toBeGreaterThan(50);
  const found = app.flatMap(([path, text]) =>
    text
      .split("\n")
      .flatMap((line, i) =>
        TOO_NEW.test(line) ? [`${path}:${i + 1}: ${line.trim()}`] : [],
      ),
  );
  expect(found).toEqual([]);
  // A call on its own line counts as well.
  expect("  .with(1, null)").toMatch(TOO_NEW);
});
