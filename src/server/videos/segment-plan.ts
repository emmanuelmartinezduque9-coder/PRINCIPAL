import { z } from "zod";
import { MOTION_TRANSFER, SEEDANCE, resolveClipModel, type ClipModel } from "@/lib/clip-models";
import { HttpError } from "@/server/http";

export const segmentAudioSchema = z.object({
  dialogue: z.array(z.object({ speaker: z.string(), silent: z.boolean(), language: z.string(), text: z.string() })),
  ambience: z.string(), music: z.string(),
});
export const narrativeSegmentSchema = z.object({
  id: z.string(), function: z.string(), startS: z.number().nonnegative(), endS: z.number().positive(),
  requirementIds: z.array(z.number().int().positive()), requirements: z.array(z.string()),
  requestedModel: z.string().nullable().optional(),
  references: z.array(z.string()), evidence: z.array(z.string()), dependencies: z.array(z.string()),
  visibleResult: z.string(), verification: z.string(), prompt: z.string(), audio: segmentAudioSchema,
  part: z.enum(["opening", "body", "whole"]),
  effectiveModel: z.string().optional(), modelReason: z.string().optional(),
  variantId: z.number().nullable().optional(), reuse: z.boolean().optional(),
});
export type NarrativeSegment = z.infer<typeof narrativeSegmentSchema>;

/** Decisión del motor, nunca del redactor del prompt. Un cuerpo manual no se envía al proveedor. */
export function segmentModel(input: { kind: string; choice?: string | null; requestedModel?: string | null; part: string; bodySource: string; manualBody?: boolean; durationMs?: number }): { model: ClipModel | null; reason: string } {
  // «Desde cero» va siempre con Seedance: ni el selector ni lo que escriba el plan pueden pedir otro modelo, así que no
  // hay contradicción posible (lote 47, vídeo 13: seis desgloses fallidos por «la selección y el segmento se contradicen»).
  if (input.kind === "desde_cero") return { model: SEEDANCE, reason: "Desde cero: siempre Seedance" };
  if (input.part === "body" && input.manualBody) return { model: null, reason: "Cuerpo elegido a mano: reutilizar sin regenerar" };
  const scopedChoice = input.kind === "solo_gancho" && input.part === "body" ? null : input.choice;
  if (scopedChoice && scopedChoice !== "auto" && input.requestedModel && scopedChoice !== input.requestedModel) {
    throw new HttpError(409, "La selección de modelo y la instrucción del segmento se contradicen. ¿Qué modelo debe usarse?", "SEGMENT_MODEL_CONFLICT");
  }
  const explicit = input.requestedModel || (scopedChoice !== "auto" ? scopedChoice : null);
  if (explicit) return { model: resolveClipModel(explicit, null), reason: "Selección expresa para este segmento" };
  if (input.kind === "adaptacion_concepto" || input.kind === "desde_cero" || (input.part === "body" && input.bodySource === "generated")) {
    return { model: SEEDANCE, reason: "Adaptación sin elección expresa o cuerpo nuevo descrito: Seedance" };
  }
  return { model: resolveClipModel(input.choice ?? MOTION_TRANSFER, input.durationMs), reason: "Modelo del gancho o réplica" };
}

export function segmentAudioProblem(segments: NarrativeSegment[]): string | null {
  const incompatible = segments.find(s => !s.reuse && s.effectiveModel === MOTION_TRANSFER && s.audio.dialogue.some(d => !d.silent));
  return incompatible ? `El segmento «${incompatible.function}» exige diálogo y Motion Transfer no genera voz. ¿Lo hago con Seedance?` : null;
}

export function segmentPrompt(segments: NarrativeSegment[], part?: "opening" | "body"): string {
  return segments.filter(s => !s.reuse && (!part || s.part === part || s.part === "whole")).map(s =>
    `Segment ${s.id}, ${s.startS}–${s.endS}s: ${s.function}. Requirements (literal): ${s.requirements.join("; ")}. ${s.prompt} Visible result: ${s.visibleResult}. Selected variant ${s.variantId ?? "of the supplied product"} throughout this shot; keep product identity and geometry. Evidence: ${s.evidence.join("; ")}.\nAudio: ${s.audio.dialogue.map(d => d.silent ? `${d.speaker} remains silent (only this speaker).` : `${d.speaker} speaks audibly in ${d.language}: ${d.text}`).join(" ")} Ambience: ${s.audio.ambience}. Music: ${s.audio.music}.`
  ).join("\n\n");
}

export function resolveSegments(segments: NarrativeSegment[], input: {kind: string; choice?: string | null; bodySource: string; manualBody?: boolean; variantId?: number | null}): NarrativeSegment[] {
  return segments.map(s => {
    if (s.endS <= s.startS) throw new HttpError(409, "Plan de segmento con duración inválida");
    const effective = segmentModel({ ...input, choice: s.requestedModel || input.choice, part: s.part, requestedModel: s.requestedModel, durationMs: (s.endS-s.startS)*1000 });
    return { ...s, effectiveModel: effective.model ?? undefined, modelReason: effective.reason, reuse: effective.model === null, variantId: input.variantId ?? null };
  });
}

/** Una llamada cubre todas las tomas de una misma parte: nunca cambia de modelo a escondidas. */
export function modelForPart(segments: NarrativeSegment[], part: "opening" | "body", fallback: ClipModel): ClipModel {
  const models = [...new Set(segments.filter(s => !s.reuse && (s.part === part || s.part === "whole")).map(s => s.effectiveModel).filter(Boolean))];
  if (models.length > 1) throw new HttpError(409, "Hay dos modelos expresos para la misma parte del vídeo. ¿Cuál debe usarse?", "SEGMENT_MODEL_CONFLICT");
  return models[0] as ClipModel ?? fallback;
}
