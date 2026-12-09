import { z } from "zod";
import type { ProductPhysicalFacts } from "@/lib/product-physical-facts";
import type { PromptIssue } from "@/server/videos/prompt-check";

/** Shared with the functional-knowledge step: unknown facts stay null, never guessed from the source product. */
export const analysisPhysicalFactsSchema = z.object({
  lengthCm: z.number().positive().nullable(), widthCm: z.number().positive().nullable(), heightCm: z.number().positive().nullable(),
  comparisonObject: z.string().nullable(), mountingPoint: z.string().nullable(), source: z.string().nullable(),
});
export const installationShotSchema = z.object({
  startS: z.number().nonnegative(), endS: z.number().positive(),
  referenceMountingPoint: z.string().nullable().describe("Punto de montaje del producto ORIGINAL en inglés, solo si se ve; no es el del destino."),
});
export type InstallationShot = z.infer<typeof installationShotSchema>;
export interface PhysicalAnalysis {
  productPhysicalFacts?: ProductPhysicalFacts | null;
  installationShots?: InstallationShot[];
}

/** The editable product sheet wins; analysis can fill only gaps backed by functional evidence. */
export function physicalFactsFor(product: { physicalFacts?: ProductPhysicalFacts | null }, analysis?: PhysicalAnalysis | null): ProductPhysicalFacts | null {
  const evidence = analysis?.productPhysicalFacts?.source ? analysis.productPhysicalFacts : null;
  if (!product.physicalFacts && !evidence) return null;
  return {
    lengthCm: product.physicalFacts?.lengthCm ?? evidence?.lengthCm ?? null,
    widthCm: product.physicalFacts?.widthCm ?? evidence?.widthCm ?? null,
    heightCm: product.physicalFacts?.heightCm ?? evidence?.heightCm ?? null,
    comparisonObject: product.physicalFacts?.comparisonObject ?? evidence?.comparisonObject ?? null,
    mountingPoint: product.physicalFacts?.mountingPoint ?? evidence?.mountingPoint ?? null,
    source: product.physicalFacts?.source ?? evidence?.source ?? null,
  };
}

export function productPhysicsPrompt(facts: ProductPhysicalFacts | null, phase: "image" | "clip", installations: InstallationShot[] = []): string {
  const dimensions = ([['lengthCm', 'length'], ['widthCm', 'width'], ['heightCm', 'height']] as const)
    .flatMap(([key, label]) => facts?.[key] != null ? [`${label} ${facts[key]} cm`] : []);
  const scale = dimensions.length ? `Real product dimensions: ${dimensions.join(', ')}.` : "Real product dimensions: unknown (tamaño desconocido); do not invent centimetres or enlarge the product.";
  const comparison = facts?.comparisonObject ? ` Real-world size comparison: ${facts.comparisonObject}.` : "";
  const mounting = facts?.mountingPoint ? ` The target product's real mounting point is: ${facts.mountingPoint}. Every installation and installed view uses this target mounting point, even if the source installs its product elsewhere; adapt the hand trajectory and contact to this real attachment.` : " The target mounting point is unknown; do not invent an attachment point from the source product.";
  const shots = phase === "clip" && facts?.mountingPoint ? installations.map(shot => ` From ${shot.startS}s to ${shot.endS}s, install the target product at: ${facts.mountingPoint}.`).join("") : "";
  return `\n\n${scale}${comparison} In ${phase === "image" ? "this image, whenever visible" : "every appearance after every cut, including unboxing, installation and operation"}, keep the physical product at this real scale relative to the hand, fingers, wheel and retail box whenever present. Preserve these real proportions; framing may change but the product never grows to match the source object's size.${mounting}${shots}`;
}

/**
 * El punto de montaje de la referencia viene en inglés y el del producto suele estar en español: «centre-console cup
 * holder» y «el portavasos de la consola central» son el MISMO sitio. Sin esto, la comprobación lo daba por copiado y
 * reescribía el prompt del clip sin fin (BecherWacht, vídeo 1 del lote 69, 09/12/2026).
 */
const MOUNT_PLACES: Array<[string, RegExp]> = [
  ["portavasos", /cup[\s-]*holders?|cupholders?|bottle[\s-]*holders?|portavasos|portabotellas|getr[aä]nkehalter|becherhalter/i],
  ["salpicadero", /dashboard|dash\b|salpicadero|tablero|armaturenbrett/i],
  ["parabrisas", /windshield|windscreen|parabrisas|windschutzscheibe/i],
  ["rejilla", /air[\s-]*vents?|\bvents?\b|rejillas?|salidas? de aire|l[uü]ftung/i],
  ["volante", /steering[\s-]*wheel|volante|lenkrad/i],
  ["reposacabezas", /head[\s-]*rests?|reposacabezas|kopfst[uü]tze/i],
  ["parasol", /sun[\s-]*visors?|parasol|sonnenblende/i],
  ["consola", /cent(?:re|er)[\s-]*console|consola central|mittelkonsole/i],
  ["pared", /\bwalls?\b|pared|wand/i],
  ["techo", /ceiling|techo|decke/i],
  ["nevera", /fridge|refrigerator|nevera|frigor[ií]fico|k[uü]hlschrank/i],
  ["escritorio", /\bdesk\b|escritorio|schreibtisch/i],
  ["puerta", /\bdoors?\b|puerta|t[uü]r\b/i],
  ["espejo", /mirror|espejo|spiegel/i],
];
const placesIn = (text: string) => new Set(MOUNT_PLACES.filter(([, re]) => re.test(text)).map(([name]) => name));
/** El sitio de la referencia es el mismo que el real del producto (en cualquier idioma). */
export function sameMountingPlace(source: string, target: string): boolean {
  const a = placesIn(source);
  if (a.size === 0) return false;
  const affirmative = target.split(/\b(?:not|never|no|without|nunca|sin)\b/i)[0];
  const b = placesIn(affirmative);
  return [...a].every((place) => b.has(place));
}

/** Checks the written installation actions, not merely the presence of a correct appended rule. */
export function checkProductPhysicsPrompt(prompt: string, facts: ProductPhysicalFacts | null, installations: InstallationShot[] = []): PromptIssue[] {
  const issues: PromptIssue[] = [];
  const target = facts?.mountingPoint?.toLocaleLowerCase();
  if (!target) return issues;
  if (!prompt.toLocaleLowerCase().includes(target)) issues.push({ level: "error", message: "Falta el punto de montaje real del producto en el prompt." });
  for (const shot of installations) {
    const source = shot.referenceMountingPoint?.toLocaleLowerCase().trim();
    const affirmativeTarget = target.split(/\b(?:not|never|no|without)\b/i)[0];
    if (!source || source === target || affirmativeTarget.includes(source) || sameMountingPlace(source, target)) continue;
    for (const sentence of prompt.split(/[.!?;\n]+/)) {
      if (!sentence.toLocaleLowerCase().includes(source)) continue;
      const beforeSource = sentence.slice(0, sentence.toLocaleLowerCase().indexOf(source));
      if (/\b(?:not|never|no|without|rather than)\s+(?:(?:on|at|to|the)\s+)*$/i.test(beforeSource)) continue;
      const action = /\b(?:install\w*|mount\w*|attach\w*|fasten\w*|screw\w*|fix\w*|place\w*)\b/i.exec(beforeSource);
      if (action && !/\b(?:not|never|no|without|do not|don't)\s*$/i.test(beforeSource.slice(0, action.index))) {
        issues.push({ level: "error", message: `La toma ${shot.startS}–${shot.endS}s conserva el montaje de la referencia (${shot.referenceMountingPoint}); debe usar el punto real del producto (${facts!.mountingPoint}).` });
        break;
      }
    }
  }
  return issues;
}
