import { expect, test } from "vitest";
import {
  claimOpening,
  consumeAccountArrived,
  consumeFirstPlanArrival,
  markAccountArrived,
  markFirstPlanArrival,
  skipOpening,
} from "./motion";

test("opening can only be claimed once per launch", () => {
  expect(claimOpening()).toBe(true);
  expect(claimOpening()).toBe(false);
  skipOpening();
  expect(claimOpening()).toBe(false);
});

test("account arrival handoff is consumed once", () => {
  expect(consumeAccountArrived()).toBe(false);
  markAccountArrived();
  expect(consumeAccountArrived()).toBe(true);
  expect(consumeAccountArrived()).toBe(false);
});

test("first plan arrival handoff is consumed once", () => {
  expect(consumeFirstPlanArrival()).toBe(false);
  markFirstPlanArrival();
  expect(consumeFirstPlanArrival()).toBe(true);
  expect(consumeFirstPlanArrival()).toBe(false);
});
