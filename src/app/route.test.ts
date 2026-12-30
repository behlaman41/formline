import { expect, test } from "vitest";
import { moveBetween, parseRoute } from "./route";

test.each([
  ["", { page: "today", id: "" }],
  ["#/history", { page: "history", id: "" }],
  ["#/session/a%2Fb", { page: "session", id: "a/b" }],
  ["#/session/%E0%A4%A", { page: "session", id: "" }],
])("an address %j leads to its screen", (hash, route) => {
  expect(parseRoute(hash)).toEqual(route);
});

test.each([
  ["today", "plan", "peer"],
  ["history", "exercises", "peer"],
  ["history", "session", "push"],
  ["settings", "account", "push"],
  ["today", "workout", "task"],
  ["workout", "today", "return"],
  ["edit", "plan", "return"],
  ["signin", "today", "return"],
  ["create", "signin", "push"],
  ["signin", "create", "back"],
])("from %s to %s is a %s", (from, to, move) => {
  expect(moveBetween(from, to)).toBe(move);
});
