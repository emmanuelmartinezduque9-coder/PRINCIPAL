import { expect, it } from "vitest";
import { HAPPY_WAN, WAN_PRIME } from "@/lib/clip-models";
import { replicaOpeningPlan, replicaRange } from "@/server/videos/segment-plan";
import { multiShotsOf } from "@/server/videos/tomas";
import { replica335Analysis } from "./helpers/replica-335";

it.each([HAPPY_WAN, WAN_PRIME] as const)("separa la apertura nueva del cuerpo con %s", model => {
  const analysis = replica335Analysis();
  analysis.cardPlan.segments[0].endS = 4.033;
  analysis.cardPlan.segments[1].startS = 4.033;
  const segments = analysis.cardPlan.segments.map(s => ({
    ...s, requestedModel: s.part === "opening" ? model : null, effectiveModel: model, reuse: false,
  }));
  expect(replicaOpeningPlan("replicar", segments, model)).toEqual({ startMs: 0, endMs: 4033, model, bodyModel: model });
  expect(replicaRange("replicar", segments, model, 12750)).toEqual({ startMs: 4033, endMs: 12750 });
  const shots = multiShotsOf("replicar", { ...analysis, cardPlan: { ...analysis.cardPlan, segments } }, 12750, { clipModel: model });
  expect(shots).toMatchObject([{ startS: 4.033, endS: 12.75 }, { disabled: true }, { startS: 0, endS: 4.033 }]);
  expect(replicaOpeningPlan("replicar", segments.slice(1), model)).toBeNull();
  expect(replicaOpeningPlan("replicar", [{ ...segments[0], reuse: true }, ...segments.slice(1)], model)).toBeNull();
});
