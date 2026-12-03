import { z } from "zod";

/** A countdown is detected from the actual approved prompt, never the concept's title. */
export function isCountdownAdaptation(prompts: readonly string[]): boolean {
  return prompts.some((prompt) => /\bEins\b[\s\S]*\bZwei\b[\s\S]*\bDrei\b/i.test(prompt) || /\b(?:one|uno)\b[\s\S]*\b(?:two|dos)\b[\s\S]*\b(?:three|tres)\b[\s\S]*\b(?:sheet|cover|reveal|tela|revel)/i.test(prompt));
}

export function countdownOpeningConstraint(): string {
  return "Opening state: the exact target product and its packaging are completely covered by the physical cover, with no visible edge, silhouette, shadow or reflection revealing them. This is the instant BEFORE any reveal; the image must not show the uncovered product or packaging.";
}

export function countdownClipConstraint(language: string, revealInstruction: string | null): string {
  const german = /alem[aá]n|german|deutsch|^de(?:-|$)/i.test(language);
  return `Countdown mechanics: ${german ? 'say the complete dialogue “Eins… Zwei… Drei…” then “Mal sehen, wie es geworden ist.”' : 'speak all three numbers then the complete final sentence in the target language'}. For EACH number perform one complete up-and-down cover motion, keeping the exact target product and packaging fully hidden throughout all three motions (no revealing edge, shadow or reflection). ${revealInstruction ? `Reveal timing requested by the owner: ${revealInstruction}. Complete the dialogue without truncation.` : "Only after the COMPLETE final sentence ends, lift the cover fully and reveal the exact target article or packaging; never reveal early or cut the dialogue."} Maintain physical continuity from the approved target opening. The countdown hook is at most 6 seconds; this cap applies only to this countdown, never to the rest of the video.`;
}

export const adaptationMechanicsSchema = z.object({
  atencion: z.string(), expectativa: z.string(), problema: z.string(), quienProblema: z.string(),
  quienSolucion: z.string(), oculto: z.string(), accionRevelado: z.string(), resultadoVisible: z.string(),
  ordenImprescindible: z.array(z.string()), simultaneidad: z.string(), circunstancial: z.array(z.string()),
  mapaPorToma: z.array(z.object({
    tramo: z.string(), origen: z.string(), funcion: z.string(), equivalenteDestino: z.string(),
    estadoInicial: z.string(), accion: z.string(), resultadoVisible: z.string(),
  })).min(1),
  requisitos: z.array(z.object({
    requisito: z.string(), procedencia: z.enum(["expreso", "inferido"]), citaLiteral: z.string().nullable(),
    tramo: z.string(), referencia: z.string(), prompt: z.enum(["imagen", "video", "edicion"]), comprobacion: z.string(),
  }).refine((r) => r.procedencia !== "expreso" || Boolean(r.citaLiteral?.trim()), "Un requisito expreso necesita su cita literal")),
  movimientoCompatible: z.boolean().describe("Si las acciones del vídeo fuente sirven físicamente al producto de destino sin conservar una demostración incompatible."),
});
export type AdaptationMechanics = z.infer<typeof adaptationMechanicsSchema>;


/** Coverage and provenance are checked in code, rather than trusting a prose promise. */
export function validateAdaptationMechanics(mechanics: AdaptationMechanics | undefined, sourceKinds: readonly string[], literalNotes: string): string[] {
  if (!mechanics) return ["Falta la mecánica de la adaptación."];
  const errors: string[] = [];
  for (const kind of sourceKinds) if (!mechanics.mapaPorToma.some((t) => t.tramo === kind)) errors.push(`El mapa de adaptación no cubre ${kind}.`);
  for (const take of mechanics.mapaPorToma) if (!sourceKinds.includes(take.tramo)) errors.push(`El mapa añade un tramo no elegido: ${take.tramo}.`);
  for (const requirement of mechanics.requisitos) {
    if (!sourceKinds.includes(requirement.tramo)) errors.push(`Requisito con tramo inexistente: ${requirement.tramo}.`);
    if (requirement.procedencia === "expreso" && (!requirement.citaLiteral || !literalNotes.includes(requirement.citaLiteral))) errors.push("Un requisito expreso no cita literalmente la nota del dueño.");
    if (requirement.procedencia === "inferido" && requirement.citaLiteral !== null) errors.push("Una inferencia no puede atribuirse una cita del dueño.");
  }
  return errors;
}
