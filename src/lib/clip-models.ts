/**
 * Cómo se genera la réplica en Higgsfield (regla 6 del motor). Copiado del motor de Codex
 * (`EDITOR/genjutsu.py`, `genjutsu_defaults.py`, `reference_hook_policy.py` y el panel
 * `local-lotes.js`, paquete activo `test-hook-selection-20261102`):
 *
 * - IDs reales del proveedor, los mismos que enviaba Codex (comprobados en el catálogo de
 *   Higgsfield el 23/11/2026: `hf_mult_motion_control`, `hf_mult_replace_object`, `wan3_0_prime`).
 * - Solo las opciones que Emmanuel usó de verdad en sus últimos lotes (pedidos 46, 54, 81… del
 *   7 al 21/11/2026): Motion Transfer (casi todos), Object Swap y Wan 3.0 Prime, más Seedance (los
 *   clips de imagen inicial). Genjutsu Lite (último uso 25/10) y Wan 3.0 sin Prime (último uso
 *   11/10) no se ponen.
 * - Muse Video 2.0 por defecto. Seedance 2.5 requiere confirmación por vídeo.
 * Sin dependencias de servidor: lo usan también las pantallas.
 */

export const SEEDANCE = "seedance_2_5";
export const SEEDANCE_26 = "seedance_2_6";
export type SeedanceModel = typeof SEEDANCE | typeof SEEDANCE_26;
export const isSeedance = (model: unknown): model is SeedanceModel => model === SEEDANCE || model === SEEDANCE_26;
export const SEEDANCE_26_NAME = /\bseedance[\s_-]*2[.,_]6\b/i;
export const SEEDANCE_25_NAME = /\bseedance(?![\s_-]*2[.,_]6\b)(?:\b|_2_5\b)/i;
export function clipResolutionFor<T extends string>(model: unknown, resolution: T): T | "720p" {
  return model === SEEDANCE_26 && resolution === "480p" ? "720p" : resolution;
}
export const MOTION_TRANSFER = "hf_mult_motion_control";
export const OBJECT_SWAP = "hf_mult_replace_object";
export const WAN_PRIME = "wan3_0_prime";
/** Happy Wan Prime (Falcon): mismas entradas que Wan 3.0 Prime, hasta 45 s (pruebas del 10/12/2026, GrummelBall). */
export const HAPPY_WAN = "happy_wan_prime";
/**
 * Muse Video 2.0 (Meta): mismas entradas que Happy Wan (vídeo fuente + imagen aprobada y fotos como referencias; solo
 * imágenes en «desde cero»), sin `start_image`, de 4 a 30 s, 720p y en 9:16 (prueba del 17/12/2026, GrummelBall).
 */
export const MUSE_VIDEO = "muse_video_2_0";
export const DESDE_CERO_CLIP_MODELS = [MUSE_VIDEO, WAN_PRIME, HAPPY_WAN, SEEDANCE_26, SEEDANCE] as const;

/** Un modelo real del proveedor. */
export const CLIP_MODELS = [MUSE_VIDEO, MOTION_TRANSFER, OBJECT_SWAP, WAN_PRIME, HAPPY_WAN, SEEDANCE_26, SEEDANCE] as const;
export type ClipModel = (typeof CLIP_MODELS)[number];

export const CLIP_MODEL_CHOICES = ["auto", MOTION_TRANSFER, OBJECT_SWAP, WAN_PRIME, HAPPY_WAN, MUSE_VIDEO, SEEDANCE_26, SEEDANCE] as const;
export type ClipModelChoice = (typeof CLIP_MODEL_CHOICES)[number];

/** Lo que se elige en la tarjeta y en el grupo (orden de Emmanuel, 24/11/2026: sin «Automático»). */
export const CLIP_MODEL_OPTIONS = [MOTION_TRANSFER, OBJECT_SWAP, WAN_PRIME, HAPPY_WAN, MUSE_VIDEO, SEEDANCE_26, SEEDANCE] as const;

export const DEFAULT_CLIP_MODEL_CHOICE: ClipModelChoice = MUSE_VIDEO;
export const AUTO_DEFAULT_MODEL: ClipModel = MUSE_VIDEO;

export const isClipModel = (value: unknown): value is ClipModel => CLIP_MODELS.includes(value as ClipModel);
export const isClipModelChoice = (value: unknown): value is ClipModelChoice => CLIP_MODEL_CHOICES.includes(value as ClipModelChoice);

/** Etiquetas del selector, como en el panel de Codex. */
export const CLIP_MODEL_LABEL: Record<ClipModelChoice, string> = {
  auto: "Muse Video 2.0",
  [MOTION_TRANSFER]: "Genjutsu · Motion Transfer",
  [OBJECT_SWAP]: "Genjutsu · Object Swap",
  [WAN_PRIME]: "Wan 3.0 Prime",
  [HAPPY_WAN]: "Happy Wan Prime",
  [MUSE_VIDEO]: "Muse Video 2.0",
  [SEEDANCE_26]: "Seedance 2.6",
  [SEEDANCE]: "Seedance 2.5 · solo emergencias",
};

/** Una línea bajo el selector (textos del panel de Codex). */
export const CLIP_MODEL_HINT: Record<ClipModelChoice, string> = {
  auto: "Muse Video 2.0 por defecto.",
  [MOTION_TRANSFER]: "Recrea la escena usando el movimiento del original (Muse si el tramo dura menos de 3 s).",
  [OBJECT_SWAP]: "Adapta producto, avatar y entorno sobre el vídeo original.",
  [WAN_PRIME]: "Wan 3.0 Prime usa el vídeo original y la imagen aprobada como referencias, con audio propio.",
  [HAPPY_WAN]: "Happy Wan Prime: como Wan 3.0 Prime (vídeo original e imagen aprobada como referencias, audio propio), más fiel al producto y hasta 45 s.",
  [MUSE_VIDEO]: "Muse Video 2.0 (Meta): como Happy Wan (vídeo original e imagen aprobada como referencias, audio propio), de 4 a 30 s en 720p.",
  [SEEDANCE_26]: "Genera el clip desde la imagen aprobada, con el sonido de la escena.",
  [SEEDANCE]: "Genera el clip desde la imagen aprobada, con el sonido de la escena.",
};

/** ¿Es un modelo Genjutsu (edita el vídeo original y conserva su audio)? */
export const isGenjutsu = (model: ClipModel) => model === MOTION_TRANSFER || model === OBJECT_SWAP;

/** Los modelos que se envían y se montan como Wan: vídeo fuente e imágenes como referencias, audio propio. */
export type WanFamily = typeof WAN_PRIME | typeof HAPPY_WAN | typeof MUSE_VIDEO;

/** ¿Es de la familia Wan (Wan 3.0 Prime, Happy Wan Prime o Muse Video 2.0)? Se envían y se montan igual. */
export const isWan = (model: unknown): model is WanFamily => model === WAN_PRIME || model === HAPPY_WAN || model === MUSE_VIDEO;

/**
 * Duración del vídeo fuente que admite cada modelo, en segundos (Codex: `source_duration_limits`
 * y `parametros`). Seedance y Wan van de 4 a 30 s; Motion Transfer de 3 a 30; Object Swap, de 4 a 30
 * (catálogo de Higgsfield).
 */
export const SOURCE_LIMITS: Record<ClipModel, { min: number; max: number }> = {
  [SEEDANCE_26]: { min: 0, max: 30 },
  [SEEDANCE]: { min: 0, max: 30 },
  [MOTION_TRANSFER]: { min: 3, max: 30 },
  [OBJECT_SWAP]: { min: 4, max: 30 },
  [WAN_PRIME]: { min: 4, max: 30 },
  [HAPPY_WAN]: { min: 2, max: 45 },
  // Muse Video 2.0: cada vídeo de referencia de 4 s como mínimo y 30 s en total (catálogo de Higgsfield, 17/12/2026).
  [MUSE_VIDEO]: { min: 4, max: 30 },
};

/** Solo para nuevas peticiones. Los trabajos hechos conservan request.model. */
export function resolveClipModel(choice: string | null | undefined, segmentDurationMs: number | null | undefined): ClipModel {
  if (choice === MOTION_TRANSFER && segmentDurationMs != null && segmentDurationMs < 3000) return MUSE_VIDEO;
  return isClipModel(choice) ? choice : MUSE_VIDEO;
}

/**
 * El final real de la réplica que pide la tarjeta, en ms (o `null` si no la limita). Con el modelo que él eligió
 * (Genjutsu, Wan), una réplica más corta que su mínimo se alarga hasta el siguiente corte de la referencia si cae en el
 * segundo siguiente, o hasta el mínimo y un margen, sin pasar del tramo: así se mantiene su modelo y no se cambia solo
 * a Seedance (lote 20, vídeo 167: «el gancho con Genjutsu» de 2,683 s salía con Seedance). Seedance no tiene mínimo.
 */
export function replicaLimitMs(limitS: unknown, video: { clipModel: string | null | undefined; cutsMs?: number[] | null; segmentDurationMs: number | null | undefined }): number | null {
  const limit = Number(limitS);
  const segment = video.segmentDurationMs ?? 0;
  if (!Number.isFinite(limit) || limit <= 0 || segment <= 0) return null;
  const ms = Math.min(segment, Math.round(limit * 1000));
  const choice = resolveClipModel(video.clipModel, segment);
  if (!choice || !isClipModel(choice) || isSeedance(choice) || choice === MUSE_VIDEO) return ms;
  const min = SOURCE_LIMITS[choice].min * 1000;
  if (ms >= min || segment < min) return ms;
  const cut = [...(video.cutsMs ?? [])].sort((a, b) => a - b).find((c) => c >= min && c <= min + 1000 && c <= segment);
  return Math.min(segment, cut ?? min + 100);
}

/**
 * Lo más largo que Higgsfield genera de verdad con Wan 3.0 Prime. El catálogo dice 30 s, pero 16 s falla siempre
 * a los pocos segundos con «Algo salió mal» (lote 83, vídeo 361: tres intentos de 16 s fallidos y el de 15 s sí).
 */
export const WAN_MAX_REQUEST_S = 15;

/**
 * Segundos que se piden a Wan: el tramo entero redondeado hacia arriba (Codex: 12,4 s → 13); Wan 3.0 Prime hasta 15 s
 * Happy Wan Prime hasta 45 s y Muse Video 2.0 de 4 a 30 s (sus catálogos).
 */
export function wanDurationSeconds(segmentDurationMs: number, model: WanFamily = WAN_PRIME): number {
  const max = model === WAN_PRIME ? Math.min(WAN_MAX_REQUEST_S, SOURCE_LIMITS[model].max) : SOURCE_LIMITS[model].max;
  return Math.max(SOURCE_LIMITS[model].min, Math.min(max, Math.ceil(Math.round(segmentDurationMs) / 1000)));
}

/** Solo se alarga el archivo fuente, nunca la ventana del montaje. */
export function musePadding(model: ClipModel, durationMs: number) {
  return model === MUSE_VIDEO && durationMs < 4000 ? 4200 : undefined;
}

/** Por qué el tramo no sirve para el modelo elegido (una pregunta para el dueño), o `null`. */
export function sourceProblem(model: ClipModel, segmentDurationMs: number): string | null {
  const { min, max } = SOURCE_LIMITS[model];
  if (model === MUSE_VIDEO && segmentDurationMs > 0 && segmentDurationMs < 4000) return null;
  const seconds = segmentDurationMs / 1000;
  if (seconds + 1e-9 >= min && seconds <= max + 0.5) return null;
  const shown = (Math.round(seconds * 10) / 10).toString().replace(".", ",");
  return `${CLIP_MODEL_LABEL[model]} necesita una referencia de ${min} a ${max} s y este tramo dura ${shown} s. ¿Lo hago con otro modelo?`;
}

/** La ausencia de elección se conserva en DB; el tipo decide solo el valor implícito. */
export function resolveVideoClipModel(video: { kind?: string; clipModel?: string | null; segmentDurationMs?: number | null }): ClipModel {
  if (video.kind === "adaptar_referencia" || video.kind === "desde_cero") {
    return isWan(video.clipModel) || isSeedance(video.clipModel) ? video.clipModel : MUSE_VIDEO;
  }
  return resolveClipModel(video.clipModel, video.segmentDurationMs);
}

/** Higgsfield no admite generateAudio en Genjutsu (Motion Transfer ni Object Swap). */
export function generatesAudio(model: unknown): boolean {
  return isWan(model) || isSeedance(model);
}

/**
 * «Traducción» tal como vale en una tarjeta (Emmanuel, 18/12/2026: con Muse no salía la opción). Los modelos que generan
 * su voz dicen el diálogo en el idioma del producto salvo que él la apague; en Genjutsu se dobla solo si él la marca.
 */
export function translationOn(model: unknown, value: boolean | null | undefined): boolean {
  return generatesAudio(model) ? value !== false : value === true;
}

export const SEEDANCE_QUESTION = "¿Uso Seedance 2.5 en este vídeo o lo hago con Muse Video 2.0?";

export function emergencyQuestion(video: { clipModel: string | null; seedanceConfirmed?: boolean | null; note?: string | null; adaptation?: string | null }, segments: { requestedModel?: string | null; effectiveModel?: string }[] = []) {
  if (video.seedanceConfirmed === true || (video.seedanceConfirmed === false && video.clipModel !== SEEDANCE)) return null;
  const text = [video.note, video.adaptation].join(" ");
  const asks25 = video.clipModel === SEEDANCE_26 ? /\bseedance[\s_-]*2[.,_]5\b/i.test(text) : SEEDANCE_25_NAME.test(text);
  if (video.clipModel !== SEEDANCE && !asks25 &&
      !segments.some(s => (s.requestedModel ?? s.effectiveModel) === SEEDANCE)) return null;
  return {
    key: "sys:seedance", kind: "cumplimiento" as const, text: SEEDANCE_QUESTION,
    options: ([MUSE_VIDEO, SEEDANCE] as const).map(value => ({ value, label: CLIP_MODEL_LABEL[value] })),
    freeText: false, href: null,
  };
}

export function emergencyAnswer(value: string) {
  if (value !== SEEDANCE && value !== MUSE_VIDEO) return null;
  return { clipModel: value, seedanceConfirmed: value === SEEDANCE } as const;
}
