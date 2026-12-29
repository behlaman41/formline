import { expect, test } from "vitest";
import { glance, glanceAt } from "./glance";

const remote = (revision: string, data: unknown) =>
  ({
    storeId: "store",
    revision,
    updatedAt: "2026-12-28T10:00:00.000Z",
    deviceLabel: "iPhone · Safari",
    data,
  }) as Parameters<typeof glanceAt>[0];

test("a log that is not there has nothing to show", () => {
  expect(glance(null)).toBeNull();
});

test("the account's log is read once for a revision", () => {
  let reads = 0;
  const data = new Proxy(
    {},
    {
      get() {
        reads++;
        return undefined;
      },
    },
  );
  expect(glanceAt(remote("one", data))).toBeNull();
  const first = reads;
  expect(first).toBeGreaterThan(0);
  glanceAt(remote("one", data));
  expect(reads).toBe(first);
  glanceAt(remote("two", data));
  expect(reads).toBeGreaterThan(first);
});
