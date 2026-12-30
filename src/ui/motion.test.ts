import { expect, test } from "vitest";
import {
  claimOpening,
  clearAccountArrived,
  consumeAccountArrived,
  consumeAccountShellArrival,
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

test("account arrival handoffs are consumed once and cleared together", () => {
  expect(consumeAccountShellArrival()).toBe(false);
  expect(consumeAccountArrived()).toBe(false);
  markAccountArrived();
  expect(consumeAccountShellArrival()).toBe(true);
  expect(consumeAccountShellArrival()).toBe(false);
  expect(consumeAccountArrived()).toBe(true);
  expect(consumeAccountArrived()).toBe(false);

  markAccountArrived();
  clearAccountArrived();
  expect(consumeAccountShellArrival()).toBe(false);
  expect(consumeAccountArrived()).toBe(false);
});

test("first plan arrival handoff is consumed once", () => {
  expect(consumeFirstPlanArrival()).toBe(false);
  markFirstPlanArrival();
  expect(consumeFirstPlanArrival()).toBe(true);
  expect(consumeFirstPlanArrival()).toBe(false);
});
