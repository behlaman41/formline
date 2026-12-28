import { interactions } from "../interactions.mjs";
import { timeAction } from "../timing.mjs";

export default interactions.map((action) => ({
  id: `time-${action.id}`,
  owner: "timing",
  title: `Timed: ${action.id}`,
  timed: true,
  run: (t) => timeAction(t, action),
}));
