import { afterEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "../model";
import { defaultProfile, generatePlan } from "../planner";
import { volumeOption, volumeOptions } from "../planning/volume";
import type { WorkerRequest, WorkerResponse } from "./planner.worker";
import { clearVolumeCaches } from "./volume";
import {
  clearVolumeCostCache,
  volumeCost,
  volumeCostCacheKey,
} from "./volume-cost";
import { cleanedProfile } from "./volume-meta";
import {
  requestGeneratePlan,
  requestSplitOptions,
  requestVolumeCost,
  requestVolumeOption,
  requestVolumeOptions,
  resetPlannerWorkerForTest,
  type WorkerLike,
} from "./worker-client";

// The engine is its own module's business. Here only the way to it is tested.
vi.mock("../planning/options", () => ({
  splitOptions: vi.fn((profile: Profile, template?: readonly string[]) => [
    {
      name: template?.join("/") ?? "none",
      profile,
      days: [],
      reasons: [],
      warnings: [],
    },
  ]),
}));

function specializeProfile(changes: Partial<Profile> = {}): Profile {
  const base = defaultProfile();
  return {
    ...base,
    goal: "specialize",
    splitStyle: "focused",
    ...changes,
    priorities: {
      ...base.priorities,
      side_delts: "emphasize",
      biceps: "emphasize",
      ...changes.priorities,
    },
  };
}

class MockWorker implements WorkerLike {
  messages: WorkerRequest[] = [];
  terminated = false;
  private onMessage: ((event: MessageEvent<WorkerResponse>) => void)[] = [];
  private onError: (() => void)[] = [];

  postMessage(message: WorkerRequest): void {
    this.messages.push(message);
  }

  addEventListener(
    type: "message" | "error",
    listener: (event: MessageEvent<WorkerResponse>) => void,
  ): void {
    if (type === "message") this.onMessage.push(listener);
    else this.onError.push(() => listener(new MessageEvent("error")));
  }

  respond(res: WorkerResponse): void {
    const event = { data: res } as MessageEvent<WorkerResponse>;
    for (const fn of this.onMessage) fn(event);
  }

  triggerError(): void {
    for (const fn of this.onError) fn();
  }

  terminate(): void {
    this.terminated = true;
  }
}

afterEach(() => {
  resetPlannerWorkerForTest(null);
  clearVolumeCaches();
  clearVolumeCostCache();
});

describe("setup planner worker client", () => {
  it("dispatches to the worker, caches results, and handles out-of-order responses by request ID", async () => {
    const mock = new MockWorker();
    resetPlannerWorkerForTest(() => mock);

    const p60 = specializeProfile({ minutes: 60 });
    const p75 = specializeProfile({ minutes: 75 });
    const expected60 = volumeOptions(cleanedProfile(p60));
    const expected75 = volumeOptions(cleanedProfile(p75));

    const reqA = requestVolumeOptions(p60);
    const reqB = requestVolumeOptions(p75);
    expect(mock.messages).toHaveLength(2);
    const [msgA, msgB] = mock.messages;
    expect(msgB.id).toBeGreaterThan(msgA.id);

    // Respond out of order: B arrives before A.
    mock.respond({ id: msgB.id, ok: true, result: expected75 });
    mock.respond({ id: msgA.id, ok: true, result: expected60 });

    expect(await reqB).toEqual(expected75);
    expect(await reqA).toEqual(expected60);

    // Second call for p60 is a cache hit and does not post to the worker.
    const hit = await requestVolumeOptions(p60);
    expect(hit).toEqual(expected60);
    expect(mock.messages).toHaveLength(2);
  });

  it("falls back to pure main-thread calculations when worker fails to start", async () => {
    resetPlannerWorkerForTest(() => {
      throw new Error("Worker blocked");
    });

    const p = specializeProfile({ minutes: 60 });
    const opts = await requestVolumeOptions(p);
    expect(opts).toEqual(volumeOptions(cleanedProfile(p)));

    const single = await requestVolumeOption(p, "high");
    expect(single).toEqual(volumeOption(cleanedProfile(p), "high"));

    const cost = await requestVolumeCost(p);
    expect(cost).toEqual(volumeCost(p));

    const plan = await requestGeneratePlan(p);
    expect(plan.days.map((d) => d.name)).toEqual(
      generatePlan(cleanedProfile(p)).days.map((d) => d.name),
    );
  });

  it("recovers in-flight requests via pure fallback if the worker errors mid-flight", async () => {
    const mock = new MockWorker();
    resetPlannerWorkerForTest(() => mock);

    const p = specializeProfile({ minutes: 65 });
    const pendingOpts = requestVolumeOptions(p);
    expect(mock.messages).toHaveLength(1);

    // Worker crashes before responding.
    mock.triggerError();
    expect(mock.terminated).toBe(true);

    const resolved = await pendingOpts;
    expect(resolved).toEqual(volumeOptions(cleanedProfile(p)));
  });

  it("distinguishes volume levels in volumeCostCacheKey while ignoring keepOtherVolume", () => {
    const a = specializeProfile({ volume: "standard" });
    const b = specializeProfile({ volume: "standard", keepOtherVolume: true });
    const c = specializeProfile({ volume: "high" });
    expect(volumeCostCacheKey(a)).toBe(volumeCostCacheKey(b));
    expect(volumeCostCacheKey(a)).not.toBe(volumeCostCacheKey(c));
  });

  it("asks the worker for split options with the template, and falls back to the same engine", async () => {
    const mock = new MockWorker();
    resetPlannerWorkerForTest(() => mock);
    const p = specializeProfile({ recent: { chest: 10 } });
    const asked = requestSplitOptions(p, ["Push", "Pull", "Legs"]);
    expect(mock.messages).toHaveLength(1);
    const [msg] = mock.messages;
    expect(msg).toMatchObject({
      kind: "splitOptions",
      template: ["Push", "Pull", "Legs"],
      profile: cleanedProfile(p),
    });
    mock.respond({ id: msg.id, ok: true, result: ["from worker"] });
    expect(await asked).toEqual(["from worker"]);

    resetPlannerWorkerForTest(() => {
      throw new Error("Worker blocked");
    });
    const fallback = await requestSplitOptions(p);
    expect(fallback).toHaveLength(1);
    expect(fallback[0].name).toBe("none");
    expect(fallback[0].profile).toEqual(cleanedProfile(p));
  });
});
