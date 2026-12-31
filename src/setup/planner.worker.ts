import type { Plan, Profile, VolumeLevel } from "../model";
import { generatePlan, keepWorkouts } from "../planner";
import { planWarnings } from "../planning/explain";
import { splitOptions } from "../planning/options";
import { volumeOption, volumeOptions } from "../planning/volume";
import { refresh } from "./refresh";
import { volumeCost } from "./volume-cost";
import { cleanedProfile } from "./volume-meta";

export type WorkerRequest =
  | { id: number; kind: "volumeOptions"; profile: Profile }
  | { id: number; kind: "volumeOption"; profile: Profile; level: VolumeLevel }
  | { id: number; kind: "volumeCost"; profile: Profile }
  | { id: number; kind: "generatePlan"; profile: Profile }
  | {
      id: number;
      kind: "splitOptions";
      profile: Profile;
      template?: readonly string[];
    }
  | { id: number; kind: "keepWorkouts"; plan: Plan; profile: Profile }
  | { id: number; kind: "planWarnings"; plan: Plan };

export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

self.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    let result: unknown;
    switch (req.kind) {
      case "volumeOptions":
        result = volumeOptions(cleanedProfile(req.profile));
        break;
      case "volumeOption":
        result = volumeOption(cleanedProfile(req.profile), req.level);
        break;
      case "volumeCost":
        result = volumeCost(req.profile);
        break;
      case "generatePlan":
        result = generatePlan(cleanedProfile(req.profile));
        break;
      case "splitOptions":
        result = splitOptions(cleanedProfile(req.profile), req.template);
        break;
      case "keepWorkouts":
        result = refresh(req.plan, keepWorkouts(req.plan, req.profile));
        break;
      case "planWarnings":
        result = planWarnings(req.plan);
        break;
    }
    const response: WorkerResponse = { id: req.id, ok: true, result };
    self.postMessage(response);
  } catch (err) {
    const response: WorkerResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(response);
  }
});
