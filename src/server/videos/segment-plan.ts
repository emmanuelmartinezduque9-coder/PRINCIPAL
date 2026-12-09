import { z } from "zod";
import { MOTION_TRANSFER, OBJECT_SWAP, SEEDANCE, resolveVideoClipModel, resolveClipModel, type ClipModel } from "@/lib/clip-models";
import { spokenText } from "@/server/videos/dialogue-contract";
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

/** En «desde cero» la voz la pone el montaje (la del clip o ElevenLabs): un tramo con Genjutsu no pregunta por la voz. */
export const DESDE_CERO_GENJUTSU = "Genjutsu pedido en la tarjeta para este tramo (desde cero: la voz la pone el montaje)";

/** Decisión del motor, nunca del redactor del prompt. Un cuerpo manual no se envía al proveedor. */
export function segmentModel(input: { kind: string; choice?: string | null; requestedModel?: string | null; part: string; bodySource: string; manualBody?: boolean; durationMs?: number }): { model: ClipModel | null; reason: string } {
  // La selección de la tarjeta manda también sobre los planes antiguos.
  // Genjutsu pedido en la tarjeta para un tramo («el gancho con Seedance y el resto con Genjutsu», vídeos 286 y 287): ese
  // tramo copia el movimiento de la referencia; los demás, el modelo de la tarjeta. Nunca pregunta por la contradicción.
  if (input.kind === "desde_cero" && (input.requestedModel === MOTION_TRANSFER || input.requestedModel === OBJECT_SWAP)) return { model: input.requestedModel, reason: DESDE_CERO_GENJUTSU };
  if (input.kind === "desde_cero") return { model: resolveVideoClipModel({ kind: input.kind, clipModel: input.choice }), reason: "Modelo de desde cero elegido en la tarjeta" };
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
  const incompatible = segments.find(s => !s.reuse && s.effectiveModel === MOTION_TRANSFER && s.modelReason !== DESDE_CERO_GENJUTSU && s.audio.dialogue.some(d => !d.silent && spokenText(d.text)));
  return incompatible ? `El segmento «${incompatible.function}» exige diálogo y Motion Transfer no genera voz. ¿Lo hago con Seedance?` : null;
}

export const NO_MUSIC_SONG_IN_EDIT = "None: no music in this clip; the selected song is added in the edit";

/**
 * El bloque de cada tramo para el prompt del clip. `songInEdit`: la canción la pone el montaje (canción elegida o «desde
 * cero»), así que el clip va sin música, nunca «la misma música de la referencia» (vídeo 299). `spokenByShot`: la frase la
 * dicta la toma del desglose (una sola fuente, «desde cero»), así que aquí no se repite otra redacción del diálogo.
 */
export function segmentPrompt(segments: NarrativeSegment[], part?: "opening" | "body", options: { songInEdit?: boolean; spokenByShot?: boolean } = {}): string {
  const line = (d: NarrativeSegment["audio"]["dialogue"][number]) => {
    if (d.silent) return `${d.speaker} remains silent (only this speaker).`;
    if (options.spokenByShot) return `${d.speaker} may speak only the shot's spoken line given above, never other words.`;
    const text = spokenText(d.text);
    return text ? `${d.speaker} speaks audibly in ${d.language}: ${text}` : `${d.speaker} reacts audibly without words (no spoken words).`;
  };
  const music = (s: NarrativeSegment) => options.songInEdit ? NO_MUSIC_SONG_IN_EDIT : s.audio.music;
  return segments.filter(s => !s.reuse && (!part || s.part === part || s.part === "whole")).map(s =>
    `Segment ${s.id}, ${s.startS}–${s.endS}s: ${s.function}. Requirements (literal): ${s.requirements.join("; ")}. ${s.prompt} Visible result: ${s.visibleResult}. Selected variant ${s.variantId ?? "of the supplied product"} throughout this shot; keep product identity and geometry. Evidence: ${s.evidence.join("; ")}.\nAudio: ${s.audio.dialogue.map(line).join(" ")} Ambience: ${s.audio.ambience}. Music: ${music(s)}.`
  ).join("\n\n");
}

export function resolveSegments(segments: NarrativeSegment[], input: {kind: string; choice?: string | null; bodySource: string; manualBody?: boolean; variantId?: number | null}): NarrativeSegment[] {
  return segments.map(s => {
    if (s.endS <= s.startS) throw new HttpError(409, "Plan de segmento con duración inválida");
    const effective = segmentModel({ ...input, choice: input.kind === "desde_cero" ? input.choice : s.requestedModel || input.choice, part: s.part, requestedModel: s.requestedModel, durationMs: (s.endS-s.startS)*1000 });
    return { ...s, effectiveModel: effective.model ?? undefined, modelReason: effective.reason, reuse: effective.model === null, variantId: input.variantId ?? null };
  });
}

/** Una llamada cubre todas las tomas de una misma parte: nunca cambia de modelo a escondidas. */
export function modelForPart(segments: NarrativeSegment[], part: "opening" | "body", fallback: ClipModel): ClipModel {
  const models = [...new Set(segments.filter(s => !s.reuse && (s.part === part || s.part === "whole")).map(s => s.effectiveModel).filter(Boolean))];
  if (models.length > 1) throw new HttpError(409, "Hay dos modelos expresos para la misma parte del vídeo. ¿Cuál debe usarse?", "SEGMENT_MODEL_CONFLICT");
  return models[0] as ClipModel ?? fallback;
}
