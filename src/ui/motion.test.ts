import { expect, test } from "vitest";
import {
  accountJustArrived,
  claimOpening,
  consumeFirstPlanArrival,
  forgetAccountArrived,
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

test("an account that arrived is known until Shell forgets it", () => {
  expect(accountJustArrived()).toBe(false);
  markAccountArrived();
  expect(accountJustArrived()).toBe(true);
  expect(accountJustArrived()).toBe(true);
  forgetAccountArrived();
  expect(accountJustArrived()).toBe(false);
});

test("first plan arrival handoff is consumed once", () => {
  expect(consumeFirstPlanArrival()).toBe(false);
  markFirstPlanArrival();
  expect(consumeFirstPlanArrival()).toBe(true);
  expect(consumeFirstPlanArrival()).toBe(false);
});
