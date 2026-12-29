import type { State } from "../model";
import { createSaver, type SaveStatus } from "./saver";

const state = (name: string) => ({ name }) as unknown as State;

it("never writes what was dropped, also if that write had failed", async () => {
  const written: State[] = [];
  let fail = true;
  const reports: SaveStatus["kind"][] = [];
  const saver = createSaver(
    async (next) => {
      if (fail) throw new Error("Full");
      written.push(next);
    },
    ({ kind }) => reports.push(kind),
  );
  await saver.save(state("ann"));
  expect(saver.idle()).toBe(false);
  saver.drop();
  expect(saver.idle()).toBe(true);
  fail = false;
  await saver.retry();
  await saver.save(state("bob"));
  expect(written).toEqual([state("bob")]);
  expect(reports.at(-1)).toBe("saved");
});

it("does not take a write back that fails after it was dropped", async () => {
  let refuse = () => {};
  const written: State[] = [];
  const saver = createSaver(
    (next) =>
      written.push(next) === 1
        ? new Promise((_, reject) => (refuse = () => reject(new Error())))
        : Promise.resolve(),
    () => {},
  );
  const first = saver.save(state("ann"));
  saver.drop();
  refuse();
  await first;
  expect(saver.idle()).toBe(true);
  await saver.save(state("bob"));
  expect(written).toEqual([state("ann"), state("bob")]);
});
