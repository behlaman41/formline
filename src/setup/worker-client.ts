import type { Plan, Profile, VolumeLevel } from "../model";
import type { VolumeOption } from "../planning/volume";
import type { WorkerRequest, WorkerResponse } from "./planner.worker";
import {
  peekVolumeOption,
  peekVolumeOptions,
  storeVolumeOption,
  storeVolumeOptions,
} from "./volume";
import {
  peekVolumeCost,
  storeVolumeCost,
  type VolumeCost,
} from "./volume-cost";
import { cleanedProfile } from "./volume-meta";

type WorkerPayload =
  | { kind: "volumeOptions"; profile: Profile }
  | { kind: "volumeOption"; profile: Profile; level: VolumeLevel }
  | { kind: "volumeCost"; profile: Profile }
  | { kind: "generatePlan"; profile: Profile }
  | { kind: "splitOptions"; profile: Profile; template?: readonly string[] }
  | { kind: "keepWorkouts"; plan: Plan; profile: Profile }
  | { kind: "planWarnings"; plan: Plan };

export interface WorkerLike {
  postMessage(message: WorkerRequest): void;
  addEventListener(
    type: "message" | "error",
    listener: (event: MessageEvent<WorkerResponse>) => void,
  ): void;
  terminate(): void;
}

type WorkerFactory = () => WorkerLike;

interface PendingEntry {
  req: WorkerRequest;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

let nextId = 1;
let worker: WorkerLike | null = null;
let workerUnavailable = false;
let customFactory: WorkerFactory | null = null;
const pending = new Map<number, PendingEntry>();

/** Yields past one paint frame so visible feedback renders before a sync fallback. */
function afterPaint(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => window.setTimeout(resolve, 0));
    } else {
      window.setTimeout(resolve, 0);
    }
  });
}

async function runFallback(req: WorkerRequest): Promise<unknown> {
  await afterPaint();
  switch (req.kind) {
    case "volumeOptions": {
      const { volumeOptions } = await import("../planning/volume");
      return volumeOptions(cleanedProfile(req.profile));
    }
    case "volumeOption": {
      const { volumeOption } = await import("../planning/volume");
      return volumeOption(cleanedProfile(req.profile), req.level);
    }
    case "volumeCost": {
      const { volumeCost } = await import("./volume-cost");
      return volumeCost(req.profile);
    }
    case "generatePlan": {
      const { generatePlan } = await import("../planner");
      return generatePlan(cleanedProfile(req.profile));
    }
    case "splitOptions": {
      const { splitOptions } = await import("../planning/options");
      return splitOptions(cleanedProfile(req.profile), req.template);
    }
    case "keepWorkouts": {
      const [{ keepWorkouts }, { refresh }] = await Promise.all([
        import("../planner"),
        import("./refresh"),
      ]);
      return refresh(req.plan, keepWorkouts(req.plan, req.profile));
    }
    case "planWarnings": {
      const { planWarnings } = await import("../planning/explain");
      return planWarnings(req.plan);
    }
  }
}

function failWorkerAndFallback(): void {
  workerUnavailable = true;
  if (worker) {
    try {
      worker.terminate();
    } catch {
      // Ignore cleanup errors.
    }
    worker = null;
  }
  const inFlight = [...pending.values()];
  pending.clear();
  for (const entry of inFlight) {
    runFallback(entry.req).then(entry.resolve, entry.reject);
  }
}

function getWorker(): WorkerLike | null {
  if (workerUnavailable) return null;
  if (worker) return worker;
  if (!customFactory && typeof Worker === "undefined") {
    workerUnavailable = true;
    return null;
  }
  try {
    const instance = customFactory
      ? customFactory()
      : new Worker(new URL("./planner.worker.ts", import.meta.url), {
          type: "module",
        });
    instance.addEventListener(
      "message",
      (event: MessageEvent<WorkerResponse>) => {
        const res = event.data;
        const entry = pending.get(res.id);
        if (!entry) return;
        pending.delete(res.id);
        if (res.ok) entry.resolve(res.result);
        else entry.reject(new Error(res.error));
      },
    );
    instance.addEventListener("error", () => {
      failWorkerAndFallback();
    });
    worker = instance;
    return worker;
  } catch {
    workerUnavailable = true;
    return null;
  }
}

function dispatch<T>(req: WorkerPayload): Promise<T> {
  const id = nextId++;
  const fullReq = { ...req, id } as WorkerRequest;
  const activeWorker = getWorker();
  if (!activeWorker) {
    return runFallback(fullReq) as Promise<T>;
  }
  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      req: fullReq,
      resolve: resolve as (v: unknown) => void,
      reject,
    });
    try {
      activeWorker.postMessage(fullReq);
    } catch {
      failWorkerAndFallback();
    }
  });
}

/** Spawns the idle worker thread ahead of Step 4 without running any solver. */
export function warmPlannerWorker(): void {
  getWorker();
}

export async function requestVolumeOptions(
  profile: Profile,
): Promise<VolumeOption[]> {
  const hit = peekVolumeOptions(profile);
  if (hit) return hit;
  const result = await dispatch<VolumeOption[]>({
    kind: "volumeOptions",
    profile: cleanedProfile(profile),
  });
  return storeVolumeOptions(profile, result);
}

export async function requestVolumeOption(
  profile: Profile,
  level: VolumeLevel,
): Promise<VolumeOption> {
  const hit = peekVolumeOption(profile, level);
  if (hit) return hit;
  const result = await dispatch<VolumeOption>({
    kind: "volumeOption",
    profile: cleanedProfile(profile),
    level,
  });
  return storeVolumeOption(profile, level, result);
}

export async function requestVolumeCost(profile: Profile): Promise<VolumeCost> {
  const hit = peekVolumeCost(profile);
  if (hit) return hit;
  const result = await dispatch<VolumeCost>({
    kind: "volumeCost",
    profile,
  });
  return storeVolumeCost(profile, result);
}

export function requestGeneratePlan(profile: Profile): Promise<Plan> {
  return dispatch<Plan>({
    kind: "generatePlan",
    profile: cleanedProfile(profile),
  });
}

/** Two or three different weeks for the same answers, the recommended one first. */
export function requestSplitOptions(
  profile: Profile,
  template?: readonly string[],
): Promise<Plan[]> {
  return dispatch<Plan[]>({
    kind: "splitOptions",
    profile: cleanedProfile(profile),
    template,
  });
}

export function requestKeepWorkouts(
  plan: Plan,
  profile: Profile,
): Promise<Plan> {
  return dispatch<Plan>({
    kind: "keepWorkouts",
    plan,
    profile,
  });
}

/** The notes for a plan as it stands, worked out away from the screen. */
export const requestPlanWarnings = (plan: Plan): Promise<string[]> =>
  dispatch<string[]>({ kind: "planWarnings", plan });

/** Test-only hook to inject a fake/failing worker and reset state. */
export function resetPlannerWorkerForTest(
  factory: WorkerFactory | null = null,
): void {
  if (worker) {
    try {
      worker.terminate();
    } catch {
      // Ignore cleanup errors.
    }
  }
  worker = null;
  workerUnavailable = false;
  customFactory = factory;
  pending.clear();
}
