import { resolveSegments, type NarrativeSegment } from "@/server/videos/segment-plan";
import { MOTION_TRANSFER, SEEDANCE } from "@/lib/clip-models";

const segment = (part: "opening" | "body" | "tail", startS: number, endS: number, requestedModel: string): NarrativeSegment => ({
  id: part, function: part, part, startS, endS, requestedModel,
  requirementIds: [part === "opening" ? 1 : 2], requirements: [part === "opening" ? "gancho con Seedance" : part === "tail" ? "último clip con Seedance" : "resto con Motion Transfer"],
  references: [], evidence: [], dependencies: [], visibleResult: "acción completa", verification: "cumple", prompt: "The woman holds her child beside her partner in Lidl.",
  audio: { dialogue: [], ambience: "store ambience", music: "" },
});
export function replica329Analysis() {
  return {
    replicarHastaS: 12.583,
    cardPlan: { version: 1 as const, bodySource: "generated" as const, orders: [], segments: resolveSegments([
      segment("opening", 0, 6.042, SEEDANCE), segment("body", 6.042, 12.583, MOTION_TRANSFER), segment("tail", 12.583, 15.75, SEEDANCE),
    ], { kind: "replicar", choice: MOTION_TRANSFER, bodySource: "generated" }) },
    generatedBody: [{ durationS: 3.167, description: "La madre da una cucharada de helado al niño", place: "Lidl supermarket", action: "Mother feeds her child ice cream", keepObjects: [], peopleIds: [], productVisible: true, packagingVisible: false, workingVisible: false, search: "Lidl supermarket", videoPrompt: "The mother feeds her child one spoonful of ice cream in Lidl. {ARTICLE} is the product." }],
  };
}
