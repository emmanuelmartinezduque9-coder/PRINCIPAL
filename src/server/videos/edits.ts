import { NO_SONG } from "@/lib/sin-cancion";
import { porTomas } from "@/lib/video-por-tomas";
import { withoutReference } from "./reference-state";
import { dialogueFromShots, requiredDialogue, type RequiredDialogue } from "@/server/videos/dialogue-contract";
import { isClipModel, MUSE_VIDEO, generatesAudio, MOTION_TRANSFER, isWan, replicaLimitMs, resolveVideoClipModel } from "@/lib/clip-models";
import { corregirRotulo, traductorRotulo } from "./rotulo-replica";
import { cardText, allowsLibraryBody, type CardPlan } from "@/server/videos/card-plan";
import { requireBatchRunning, ownerRedoPending } from "@/server/videos/batch-pause";
import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import { getDb, getSetting, schema, setSetting } from "@/db/client";
import { MAX_EDIT_BYTES, MAX_EDIT_TEXT } from "@/db/schema";
import { getActiveUser, type AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getVideoProduct, productIdentity, songProducts, type Product } from "@/server/products";
import { parseRange, songSummaries } from "@/server/songs";
import type { Analysis } from "@/server/videos/analysis";
import { bodiesOfVideo, productBodyIds } from "@/server/videos/bodies";
import { ensurePersonalizedSong } from "@/server/videos/canciones";
import { dubDialogueOf } from "@/server/videos/doblaje";
import { variantName } from "@/server/variants";
import { localizeText, marketOf } from "@/server/videos/localization";
import { getObjectStore, type ObjectStore } from "@/lib/object-store";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import os from "node:os";
import path from "node:path";
import { downloadableClip, servableClipUrl } from "@/server/videos/clip";
import { canChooseSong, effectiveEditReferenceUrl, withProductNotes, getVideoFor, hookTiming, latestDoneAnalysis, type Video } from "@/server/videos/videos";

/**
 * Montaje automático (el paso que sigue a los clips), en la nube: el proceso en segundo plano de
 * Railway monta cada vídeo con el montador (`montador/montar_auto.py`; ver `montaje-nube.ts`).
 * Aquí se hace la «ficha de montaje» (`EditSpec`: los clips, la canción con su drop, los rótulos,
 * la referencia de edición), se pone el montaje en su cola (`edit_runs`) y se guarda el MP4 que
 * sale (`edits`, una versión por montaje; el archivo en el almacén de objetos), que se sirve con
 * un enlace firmado (o con `Range` desde la base de datos, los antiguos).
 *
 * - Al quedar un lote `listo`, se monta cada vídeo suyo (`startBatchEdits`, enganchado con
 *   `onBatchReady` en `src/jobs/video-jobs.ts`). Cuando todos han terminado (bien o con su
 *   motivo), el lote pasa a `montado`.
 * - «Montar» / «Volver a montar» a mano: quien creó el vídeo o el dueño (`canChooseSong`).
 * - El Mac ya no monta (hasta el 23/11/2026 lo hacía): solo trae los enlaces que la nube no
 *   alcanza (`src/server/link-media.ts`). Si falta una referencia necesaria, no se fabrica su edición.
 */
export const NO_CLIP = "El vídeo aún no tiene clip.";
/** Gancho del método Wan aprobado: ~3,5 s que acaban justo al verse la revelación (MuffelGrün 264 y 296). */
export const WAN_HOOK_MS = 3500;
export const CREATOR_GONE = "Quien creó el lote ya no está activo.";
export const CLIP_NOT_SERVABLE = "El clip no se puede descargar.";
export const BODY_NOT_SERVABLE = "Un cuerpo no se puede descargar.";
export const ALREADY_RUNNING = "Este vídeo ya se está montando.";
/** «Desde cero» sin canción: la única pregunta antes de montar. */
export const NO_SONG_FROM_SCRATCH = "¿Qué canción? Elige una canción de la biblioteca en la tarjeta.";
const CANNOT_START = "Solo quien creó este vídeo o el dueño pueden montarlo.";
const CANNOT_EDIT_TEXTS = "Solo quien creó este vídeo o el dueño pueden cambiar sus rótulos.";
const BAD_TEXT = `Cada rótulo tiene que tener entre 1 y ${MAX_EDIT_TEXT} caracteres.`;
const NO_EDIT = "Este vídeo aún no está montado.";
const MAX_ERROR = 300;

export { MAX_EDIT_BYTES };

const videos = schema.videos;
const edits = schema.edits;
type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// ───────────────────────── Ficha de montaje ─────────────────────────

/** Lo que el montador recibe para montar un vídeo (va tal cual en `edit_runs.spec`). */
export interface EditSpec {
  version: 2;
  cardPlan?: CardPlan;
  videoId: number;
  title: string;
  kind: string;
  /** `countries`: dónde se vende (el lugar de los rótulos sin ciudad en la tarjeta, regla 6c); falta en fichas viejas. */
  /** `description`: qué es el producto (resumen, variante elegida y su emoji) para adaptar los emojis de los rótulos. */
  product: { name: string; language: string; countries?: string[]; kind?: "fisico" | "cancion"; description?: string };
  /** Letra original de la canción elegida, con tiempos absolutos desde el segundo 0. */
  lyrics?: { sections: string[]; words: Array<{ word: string; startMs: number; endMs: number }> };
  /**
   * Los clips en orden: con «Solo gancho», el gancho (`hook`) y detrás sus cuerpos (`body`); con los
   * otros tipos, el clip aprobado (`clip`). `jobId` es el trabajo de Higgsfield (su copia en el
   * almacén propio, si ya está); `url`, su dirección de Higgsfield (`servableClipUrl`) por si no.
   */
  clips: Array<{
    role: "hook" | "body" | "clip";
    bodyId?: number;
    jobId: string | null;
    url: string;
    trim?: { fromS: number; toS: number };
    /**
     * «Desde cero» con Wan y tomas verificadas de la referencia: lo que dura su toma (o sus tomas) en la referencia. El
     * montador recorta el clip a esa duración exacta desde que arranca la acción (`tomasReferencia`).
     */
    durationMs?: number;
    /** Una escena del clip de Seedance de varias escenas: sus segundos previstos en el clip (el montaje los ajusta a sus cortes). */
    scene?: { startS: number; endS: number };
    /** Una toma generada con una frase dicha (va hablada sobre la canción, `voces-desde-cero.ts`). */
    speech?: { text: string; gender: "hombre" | "mujer" };
    /**
     * «Desde cero» (`desde-cero.ts`): el clip de cada toma, en orden, con lo que dura en el vídeo. El montaje los
     * empalma (cortando lo que Seedance generó de más) y ese empalme es el clip. `jobId` y `url` son los de la primera.
     */
    parts?: Array<import("./desde-cero").ParteHistoria & { jobId: string | null; url: string; durationMs: number; startMs?: number; speed?: number; slow?: boolean; shotIndex?: number; description?: string; context?: string; speech?: { text: string; gender: "hombre" | "mujer" } }>;
  }>;
  /** «Desde cero»: lo dicho en cada toma (`parts[].speech`) va hablado sobre la canción elegida; nada se dobla. */
  musicOnly?: boolean;
  /** «Sin canción», elegida por el dueño: suena solo el propio clip. */
  noSong?: boolean;
  /**
   * Lámpara de pared: el instante en que se enciende en el clip (`encendido.ts`). El montador acelera los planos y pone
   * ahí el golpe de la canción (`montador/montaje_lampara.py`).
   */
  lampara?: { apagadoMs: number; encendidoMs: number };
  /** Voz obligatoria por segmento; música siempre por debajo. */
  historia?: { tramos: Array<{ desdeS: number; hastaS: number; voz: boolean }>; golpeS?: number };
  dialogueRequired?: RequiredDialogue[];
  preserveClipAudio?: boolean;
  /** Todos los clips tienen pista generada. No sustituirla ni sintetizar voces. */
  nativeAudio?: boolean;
  /** El clip aporta la voz y la referencia aporta la música. */
  originalReplica?: boolean;
  automaticReview?: boolean;
  /** Muestras de la referencia alineada fuera de las frases para revisar el MP4 guardado. */
  referenceFingerprint?: string;
  /** Transferencia íntegra, con la duración de la fuente en lugar de la edición. */
  fullMotionMs?: number;
  /** Biblioteca sin vídeo fuente: el sonido procede del clip generado, nunca de una referencia inexistente. */
  conceptVersion?: string;
  /**
   * «Desde cero» con Wan 3.0 Prime (método aprobado el 07/12/2026): `clips` = gancho + cuerpos enteros y el montador
   * decide los recortes (gancho ~3,5 s hasta la revelación; cada cuerpo, de su movimiento en marcha a la reacción) y
   * mezcla el audio de los clips con la canción más fuerte.
   */
  metodoWan?: boolean;
  /**
   * Método Wan con referencia (regla del dueño del 04/12/2026, «ajustar los mismos segundos»; vídeo 80 de EisWerk): el
   * gancho y cada cuerpo duran lo que su toma de la referencia (`clips[].durationMs`) y el total, lo que la referencia.
   */
  tomasReferencia?: boolean;
  /**
   * Réplica con Wan 3.0 Prime (vídeo 304): la duración y los cortes de la referencia. El montador recorta el clip a esa
   * duración y a esos cortes aunque la referencia no tenga rótulos (antes entraba con el patrón de los virales o entero).
   */
  replicaExacta?: { duracionS: number; cortesS: number[] };
  /** Con «Solo gancho», lo que dura de verdad el gancho (el clip generado puede ser más largo). */
  hookMs: number | null;
  /** El gancho entra entero de 0 a `hookMs` (el tramo replicado de un vídeo con tomas generadas). */
  hookExact?: boolean;
  /**
   * La tarjeta pide GENERAR el gancho (Seedance) y replicar el resto (vídeos 286 y 287): el gancho es el clip generado,
   * de 0 a `hookMs`, y el clip replicado entra detrás desde ese segundo hasta el final de la referencia.
   */
  generatedOpening?: boolean;
  /** La canción de la biblioteca (con su drop). `null`: audio original. */
  song: { id: number; title: string; dropMs: number | null; startMs: number; durationMs: number } | null;
  /**
   * «Audio original» (sin canción): el audio del vídeo de REFERENCIA, desde 0 y recortado a lo que
   * dure el montaje cuando no hay audio nativo. `web`: la pista guardada al preparar la
   * referencia. `enlace`: si no se guardó, el enlace de la referencia (se trae como la referencia de
   * edición: `link-media.ts`). `null`: con canción, o sin ninguna de las dos.
   */
  referenceAudio: { source: "web" } | { source: "enlace"; url: string } | null;
  texts: { main: string; cta: string };
  textOrigins?: Record<"main" | "cta", "manual" | "edicion" | "automatico" | "estandar">;
  approvedCues?: Array<{ startS: number; text: string; cta: boolean }>;
  editReferenceUrl: string | null;
  /**
   * Sin «referencia de edición», la edición se copia del MISMO vídeo que se replicó (regla de Codex:
   * «vacío NO significa sin edición»): el archivo entero del almacén o, en los de antes del 23/11/2026,
   * su enlace. En Motion Transfer completo se conserva también como respaldo de audio.
   */
  replicaReference?: { source: "almacen"; key: string } | { source: "enlace"; url: string } | null;
  /**
   * «Traducir el diálogo al alemán» (`doblaje.ts`): el «Audio original» se dobla (solo la voz; la
   * música y los efectos quedan los originales). Sin canción y con audio de la referencia; si no, aviso.
   */
  dubDialogue?: boolean;
  /** El dueño encendió «Doblar el diálogo» a propósito en la tarjeta (no el valor por defecto): se dobla sin clasificar. */
  dubForced?: boolean;
}

/** El CTA de siempre del dueño, en el idioma del anuncio. */
export function standardCta(productName: string, language: string): string {
  if (language === "it") return `Commenta “${productName}” se ne vuoi uno anche tu! 🤩`;
  if (language === "fr") return `Commente « ${productName} » si tu en veux un aussi ! 🤩`;
  if (language === "en") return `Comment “${productName}” if you want one too! 🤩`;
  return `Kommentiere „${productName}“, wenn du auch eine willst! 🤩`;
}

const cleanText = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > 0 && text.length <= MAX_EDIT_TEXT ? text : null;
};

/** Un rótulo pedido en las indicaciones del vídeo: una línea «Texto: …» o «Rótulo: …». */
function noteText(note: string | null): string | null {
  for (const line of (note ?? "").split("\n")) {
    const match = /^\s*(?:texto|rótulo|rotulo|text)\s*:\s*(.+)$/i.exec(line);
    if (match) return cleanText(match[1]);
  }
  return null;
}

/** Manual por campo, edición adaptada, desglose y, al final, nota o nombre. */
export function editTextsFor(
  video: Pick<Video, "editMainText" | "editCtaText" | "note"> & Partial<Pick<Video, "autoEditTexts">>,
  product: Pick<Product, "name" | "language"> & { countries?: string[] | null },
  analysis: Pick<Analysis, "editTexts" | "localization"> | null,
  reference?: { main?: string; cta?: string },
): { main: string; cta: string } {
  // Los que propone el desglose pasan por la localización al país del producto (regla del dueño,
  // 24/11/2026: Target → Action, «in den USA» → «in Berlin», $ → €); los que escribió él, tal cual.
  const market = marketOf(product);
  const local = (text: string | null) => (text === null ? null : localizeText(text, market, analysis?.localization ?? []));
  const proposed = analysis?.editTexts ?? null;
  const main = reference && video.autoEditTexts?.main === video.editMainText ? null : cleanText(video.editMainText);
  const cta = reference && video.autoEditTexts?.cta === video.editCtaText ? null : cleanText(video.editCtaText);
  return {
    main: main ?? reference?.main ?? local(cleanText(proposed?.main)) ?? noteText(video.note) ?? `${product.name.toUpperCase()} 😍`,
    cta: cta ?? (reference ? reference.cta : local(cleanText(proposed?.cta))) ?? standardCta(product.name, product.language),
  };
}

export function textosManuales(
  video: Pick<Video, "autoEditTexts" | "editMainText" | "editCtaText" | "note" | "editOverride">,
  product: Pick<Product, "name" | "language" | "countries">,
  replicaAnalysis: Pick<Analysis, "editTexts" | "localization"> | null,
) {
  // Antes de 0090 solo podemos reconocer los valores que coinciden con la propuesta automática.
  const automatic = video.autoEditTexts ?? (!video.editOverride?.cambios.length
    ? editTextsFor({ ...video, editMainText: null, editCtaText: null }, product, replicaAnalysis) : {});
  const legacy = video.autoEditTexts === null && !video.editOverride?.cambios.length;
  const manualMain = !!video.editMainText && video.editMainText !== automatic.main &&
    !(legacy && video.editMainText === replicaAnalysis?.editTexts?.main);
  const manualCta = !!video.editCtaText && video.editCtaText !== automatic.cta &&
    !(legacy && video.editCtaText === replicaAnalysis?.editTexts?.cta);
  return { manualMain, manualCta };
}

/** El resultado del último desglose hecho del vídeo, o `null`. */
async function latestAnalysisResult(videoId: number): Promise<Analysis | null> {
  const [row] = await getDb()
    .select({ result: schema.videoAnalyses.result })
    .from(schema.videoAnalyses)
    .where(and(eq(schema.videoAnalyses.videoId, videoId), eq(schema.videoAnalyses.status, "done")))
    .orderBy(desc(schema.videoAnalyses.version))
    .limit(1);
  return (row?.result as Analysis | null) ?? null;
}

/** El audio de la referencia guardado para `videoId`, o `null`. */
export async function readReferenceAudio(videoId: number): Promise<{ mime: string; data: Buffer } | null> {
  const [row] = await getDb()
    .select({ mime: schema.videoReferenceAudio.mime, data: schema.videoReferenceAudio.data })
    .from(schema.videoReferenceAudio)
    .where(eq(schema.videoReferenceAudio.videoId, videoId));
  return row ?? null;
}

/**
 * Los clips del método Wan aprobado (07/12/2026): el de la primera toma como gancho y los demás como cuerpos enteros,
 * uno por generación (una pareja antes/después comparte clip y entra una vez). Los recortes los decide el montador.
 */
export async function wanMethodClips(
  plan: Array<{ index: number; sourceIndex?: number; durationMs?: number; speech?: { text: string; gender: "hombre" | "mujer" } }>,
  find: (index: number) => Promise<{ jobId: string | null; url: string } | null>,
  options: { referenceTakes?: boolean } = {},
): Promise<EditSpec["clips"]> {
  const clips: EditSpec["clips"] = [];
  const bySource = new Map<number, EditSpec["clips"][number]>();
  for (const part of plan) {
    const source = part.sourceIndex ?? part.index;
    const seen = bySource.get(source);
    if (seen) {
      // Con las tomas de la referencia, un clip que cubre varias tomas dura lo que todas ellas.
      if (options.referenceTakes && seen.durationMs !== undefined) seen.durationMs += part.durationMs ?? 0;
      continue;
    }
    const found = await find(source);
    if (!found) throw new HttpError(409, NO_CLIP);
    // `speech`: la toma tiene diálogo; en la mezcla se sube su voz, sin bajar la canción (`montador.wan_mix_graph`).
    const clip: EditSpec["clips"][number] = { role: clips.length === 0 ? "hook" : "body", jobId: found.jobId, url: found.url, ...(options.referenceTakes && part.durationMs ? { durationMs: part.durationMs } : {}), ...(part.speech?.text.trim() ? { speech: part.speech } : {}) };
    bySource.set(source, clip);
    clips.push(clip);
  }
  return clips;
}

/** De dónde sale «Audio original» en la ficha (ver `EditSpec.referenceAudio`); `null` con canción. */
async function referenceAudioSource(video: Video): Promise<"web" | { link: string } | null> {
  if (video.songId !== null) return null;
  const [stored] = await getDb()
    .select({ videoId: schema.videoReferenceAudio.videoId })
    .from(schema.videoReferenceAudio)
    .where(eq(schema.videoReferenceAudio.videoId, video.id));
  if (stored) return "web";
  if (video.referenceSource === "link" && video.referenceUrl) return { link: video.referenceUrl };
  return null;
}

/** Cada clip vigente terminado debe estar representado en el montaje, también cuando usa Topaz. */
export function assertClipCoverage(clips: EditSpec["clips"], active: Array<{ kind: string; clip: { jobId: string } }>): void {
  const included = new Set(clips.flatMap(clip => [clip.jobId, ...(clip.parts ?? []).map(part => part.jobId)]));
  const missing = active.filter(row => !included.has(row.clip.jobId));
  if (missing.length) throw new HttpError(409, `Hay clips terminados fuera del montaje: ${missing.map(row => row.kind).join(", ")}`, "CLIP_OUTSIDE_SPEC");
}

/** Los límites explícitos de una réplica parcial se respetan. */
export function clipPolicy(models: readonly string[], kind: string, segmentMs: number | null, limitMs: number | null, dub: boolean) {
  const nativeAudio = kind === "adaptar_referencia" || (models.length > 0 && models.every(generatesAudio));
  const fullMotionMs = kind === "replicar" && models.length === 1 && models[0] === MOTION_TRANSFER &&
    segmentMs && (limitMs == null || limitMs >= segmentMs) ? segmentMs : undefined;
  return { nativeAudio, ...(nativeAudio ? { preserveClipAudio: true } : {}), fullMotionMs, dubDialogue: !nativeAudio && dub };
}

export function usesOriginalReplica(input: {
  nativeAudio: boolean; songId: number | null; audioMode: string; kind: string;
  personalized: boolean; hasConcept: boolean; hasPlan: boolean;
}) {
  return input.nativeAudio && input.songId === null && input.audioMode === "original" &&
    input.kind === "replicar" && !input.personalized && !input.hasConcept && input.hasPlan;
}

/** Ficha de montaje calculada antes de abrir la transacción. */
async function buildSpec(video: Video, product: Product, alMontar = false): Promise<EditSpec> {
  const currentAnalysis = await latestDoneAnalysis(video);
  if (currentAnalysis?.staleReason) throw new HttpError(409, "Las indicaciones cambiaron: hay que repetir el desglose antes de montar.");
  // Para montar reutilizamos el modelo con el que se hizo el clip, incluso si ya pasó por Topaz.
  const { readClipProvenance } = await import("./card-plan-check");
  const first = await downloadableClip(video);
  if (first) {
    const chain = await readClipProvenance({ clips: [{ role: "clip", ...first }] });
    const stored = chain.find(source => isClipModel(source.model))?.model;
    if (isClipModel(stored)) video = { ...video, clipModel: stored };
  }
  const replicaAnalysis = await latestAnalysisResult(video.id);
  // El plan vigente (el del desglose; si el desglose es anterior al plan, calculado una vez y guardado).
  const { currentCardPlan } = await import("@/server/videos/card-plan-current");
  const cardPlan = (await currentCardPlan(video))?.plan;
  const openingPlan = (await import("./segment-plan")).replicaOpeningPlan(video.kind, cardPlan?.segments ?? [], resolveVideoClipModel(video));
  const limitMs = openingPlan ? (await import("./segment-plan")).replicaRange(video.kind, cardPlan?.segments ?? [], resolveVideoClipModel(video), video.segmentDurationMs!).endMs : replicaLimitMs(replicaAnalysis?.replicarHastaS, video);
  const replicaLimit = limitMs != null ? limitMs / 1000 : null;
  if (replicaLimit != null && Number.isFinite(replicaLimit) && replicaLimit > 0) {
    video = { ...video, editOverride: { pendiente: null, rotulos: null, cambios: [], ...video.editOverride, ganchoHastaS: replicaLimit } };
  }
  const clip = openingPlan ? await downloadableClip(video, 2) : first;
  if (!clip) throw new HttpError(409, NO_CLIP);
  const clips: EditSpec["clips"] = [];
  let wanMethod = false;
  let wanTakes = false;
  // «Desde cero»: la frase exigida en el montaje es la que se pidió al clip de cada toma (una sola fuente).
  let shotDialogue: RequiredDialogue[] | null = null;
  // Cualquier tipo cuya tarjeta pide generar el resto (vídeos 125, 143 y 144): el tramo replicado y detrás sus tomas de
  // Seedance, en su orden y cada una con lo que dura, en lugar de los cuerpos de la biblioteca.
  const { currentShots } = await import("@/server/videos/desde-cero");
  const generated = !porTomas(video.kind) ? await currentShots(video) : null;
  const rest = generated?.[1];
  // Con gancho Seedance aparte del tramo Motion Transfer (`replicaOpeningPlan`, vídeo 85) manda ese plan.
  const openingMs = !openingPlan && generated && rest?.scenes?.length
    ? generatedOpeningMs({ segments: cardPlan?.segments, scenes: rest.scenes, generatedS: rest.endS - rest.startS, segmentMs: video.segmentDurationMs ?? 0, cutsMs: video.cutsMs ?? [], replicaLimited: replicaLimit != null })
    : null;
  if (generated && openingMs != null) {
    // El gancho generado SUSTITUYE su tramo de la referencia (vídeos 286 y 287: se pegaba al final y el vídeo duraba 4 s
    // de más): el clip de Seedance de 0 a `openingMs` y, detrás, el replicado desde ese segundo hasta el final.
    const found = await downloadableClip(video, 1);
    if (!found) throw new HttpError(409, NO_CLIP);
    const said = rest!.scenes!.map((scene) => scene.speech?.trim()).filter(Boolean).join(" ");
    clips.push({ role: "hook", jobId: found.jobId, url: found.url, ...(said ? { speech: { text: said, gender: "hombre" as const } } : {}) });
    clips.push({ role: "body", jobId: clip.jobId, url: clip.url, trim: { fromS: openingMs / 1000, toS: (video.segmentDurationMs ?? 0) / 1000 } });
  } else if (generated || video.kind === "solo_gancho" || (video.kind === "adaptacion_concepto" && video.bodyClipIds.length > 0)) {
    clips.push({ role: "hook", jobId: clip.jobId, url: clip.url, ...(openingPlan ? { trim: { fromS: 0, toS: openingPlan.endMs / 1000 } } : {}) });
    if (openingPlan) {
      const base = await downloadableClip(video);
      if (!base) throw new HttpError(409, NO_CLIP);
      const range = (await import("./segment-plan")).replicaRange(video.kind, cardPlan?.segments ?? [], resolveVideoClipModel(video), video.segmentDurationMs!, limitMs ?? video.segmentDurationMs!);
      clips.push({ role: "body", ...base, trim: { fromS: 0, toS: (range.endMs - range.startMs) / 1000 } });
    }
    if (generated) {
      for (const [index, shot] of generated.entries()) {
        if (shot.disabled || index === 0 || (openingPlan && index === 2)) continue;
        const found = await downloadableClip(video, index);
        if (!found) throw new HttpError(409, NO_CLIP);
        // El único clip de Seedance del resto: cada escena es un cuerpo con su tramo del clip, recortado al ritmo de la
        // referencia (`sceneTrims`); el montador los pega en orden.
        if (shot.scenes?.length) {
          const { sceneTrims } = await import("@/server/videos/tomas");
          const hookS = generated[0].endS;
          for (const trim of sceneTrims(shot.scenes, video.cutsMs ?? [], video.segmentDurationMs ?? 0, hookS, !!openingPlan)) {
            clips.push({ role: "body", jobId: found.jobId, url: found.url, trim: { fromS: trim.fromS, toS: trim.toS }, scene: { startS: trim.sceneStartS, endS: trim.sceneEndS }, ...(trim.speech ? { speech: { text: trim.speech, gender: "hombre" as const } } : {}) });
          }
          continue;
        }
        clips.push({ role: "body", jobId: found.jobId, url: found.url, trim: { fromS: 0, toS: Math.round((shot.endS - shot.startS) * 100) / 100 }, ...(shot.speech ? { speech: { text: shot.speech, gender: "hombre" as const } } : {}) });
      }
    }
    // El plan de la tarjeta pide un cuerpo generado: si el desglose no lo trajo, nunca se rellena con la biblioteca.
    if (!generated && !allowsLibraryBody(cardPlan)) throw new HttpError(409, "El plan de la tarjeta exige un cuerpo generado; no se puede sustituir por clips de biblioteca.");
    // Sin cuerpos elegidos en la tarjeta: los del producto (un «Solo gancho» lleva su cuerpo).
    const chosen = video.bodyClipIds.length > 0 ? video : { ...video, bodyClipIds: await productBodyIds(video.productId) };
    for (const body of generated ? [] : await bodiesOfVideo(chosen, { raw: true })) {
      if (!servableClipUrl(body.videoUrl)) throw new HttpError(409, BODY_NOT_SERVABLE);
      clips.push({ role: "body", bodyId: body.id, jobId: body.jobId, url: body.videoUrl, ...(video.bodyClipTrims?.[body.id] ? { trim: video.bodyClipTrims[body.id] } : {}) });
    }
  } else if (porTomas(video.kind)) {
    // Una toma tras otra, cada una con lo que dura (todas hechas).
    const { splicePlan } = await import("@/server/videos/desde-cero");
    const plan = await splicePlan(video);
    if (!plan) throw new HttpError(409, NO_CLIP);
    shotDialogue = dialogueFromShots(plan, product.language);
    if (!plan[0]?.historia && (video.kind === "adaptar_referencia" || isWan(resolveVideoClipModel(video)))) {
      // Método Wan aprobado (07/12/2026, MuffelGrün 264 y 296): el clip de la primera toma es el gancho y los demás,
      // cuerpos enteros; el montador recorta cada uno a su acción (inicio del movimiento → fin de la reacción) y el
      // gancho a ~3,5 s hasta la revelación (`montar_auto.py`, `metodoWan`).
      wanTakes = !withoutReference(video) && !!video.segmentDurationMs;
      clips.push(...await wanMethodClips(plan, (index) => downloadableClip(video, index), { referenceTakes: wanTakes }));
      wanMethod = true;
    }
    const parts: NonNullable<EditSpec["clips"][number]["parts"]> = [];
    for (const part of wanMethod ? [] : plan) {
      const found = await downloadableClip(video, part.sourceIndex ?? part.index);
      if (!found) throw new HttpError(409, NO_CLIP);
      parts.push({ ...(part.historia ? { historia: true, ventana: part.ventana, golpe: part.golpe } : {}), jobId: found.jobId, url: found.url, durationMs: part.durationMs, startMs: part.startMs, speed: part.speed, ...(part.slow ? { slow: true } : {}), shotIndex: part.index, description: part.description, context: part.context, ...(part.speech ? { speech: part.speech } : {}) });
    }
    if (!wanMethod) clips.push({ role: "clip", jobId: clip.jobId, url: clip.url, parts });
  } else {
    const realMs = limitMs ?? video.segmentDurationMs;
    const trim = video.clipModel === MUSE_VIDEO && realMs && realMs < 4000 ? { fromS: 0, toS: realMs / 1000 } : undefined;
    clips.push({ role: "clip", jobId: clip.jobId, url: clip.url, ...(trim ? { trim } : {}) });
  }
  // Comprobación de cobertura de las generaciones vigentes: versiones corregidas sustituyen a sus anteriores.
  const done = openingPlan ? await getDb().select({ kind: schema.generations.kind }).from(schema.generations)
    .innerJoin(schema.generationResults, eq(schema.generationResults.generationId, schema.generations.id))
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.status, "done"), eq(schema.generationResults.ok, true))) : [];
  const active = await Promise.all([...new Set(done.map(row => row.kind).filter(kind => /^clip(?::\d+)?$/.test(kind) && !generated?.[Number(kind.split(":")[1] ?? 0)]?.disabled))].map(async kind => ({ kind, clip: await downloadableClip(video, kind === "clip" ? 0 : Number(kind.split(":")[1])) })));
  if (active.some(row => !row.clip)) throw new HttpError(409, "Hay un clip terminado fuera del montaje que no se puede descargar.", "CLIP_OUTSIDE_SPEC");
  assertClipCoverage(clips, active.filter((row): row is { kind: string; clip: { jobId: string; url: string } } => !!row.clip));
  const personalized = product.kind === "cancion" && video.audioMode !== NO_SONG;
  if (personalized && video.songId === null) {
    const songId = await ensurePersonalizedSong(video.id);
    if (songId === null) throw new HttpError(409, "La canción personalizada aún no está lista.");
    video = { ...video, songId };
  }
  const song = video.songId === null ? null : ((await songSummaries([video.songId])).get(video.songId) ?? null);
  // Una elección del dueño nunca se degrada a audio original ni a una canción de respaldo.
  if ((video.songId !== null || video.audioMode === "cancion") && !song) {
    throw new HttpError(409, "¿Qué canción quieres usar? La canción elegida ya no está disponible en la biblioteca.");
  }
  if (personalized && !song) throw new HttpError(409, "La canción personalizada aún no está lista.");
  const [lyrics] = song && personalized
    ? await getDb().select({ sections: schema.songLyrics.sections, words: schema.songLyrics.words }).from(schema.songLyrics).where(eq(schema.songLyrics.songId, song.id))
    : [];
  // «Desde cero» (orden de Emmanuel, 29/11/2026): nunca suena el audio de la referencia; la canción la elige él.
  // «Sin canción» también es elegir (19/12/2026): suenan los clips, sin música.
  const noSong = porTomas(video.kind) && !song && video.audioMode === NO_SONG;
  if (porTomas(video.kind) && !song && !noSong) throw new HttpError(409, NO_SONG_FROM_SCRATCH);
  // El modelo del trabajo manda sobre el selector, también tras un escalado de Topaz.
  const sources = await readClipProvenance({ clips });
  const models = clips.flatMap<{ jobId: string | null; bodyId?: number }>(c => c.parts?.length ? c.parts : [c]).map(c => {
    let source = sources.find(s => s.jobId === c.jobId);
    if (source?.model === "topaz_video" && "sourceJobs" in source) {
      const id = source.sourceJobs?.[0];
      source = sources.find(s => s.jobId === id);
    }
    return source?.model ?? (c.bodyId != null ? "library" : resolveVideoClipModel(video));
  });
  const dub = !personalized && !porTomas(video.kind) && await dubDialogueOf(video);
  let policy = clipPolicy(models, video.kind, video.segmentDurationMs, limitMs, dub);
  if (noSong) policy = { ...policy, nativeAudio: true, preserveClipAudio: true };
  const planDialogue = shotDialogue ?? requiredDialogue(cardPlan, product.language);
  const originalReplica = usesOriginalReplica({
    nativeAudio: policy.nativeAudio, kind: video.kind, audioMode: video.audioMode, songId: video.songId,
    personalized, hasConcept: !!video.conceptSnapshot, hasPlan: !!cardPlan,
  });
  const original = (policy.nativeAudio && !originalReplica) || personalized || porTomas(video.kind) ? null : await referenceAudioSource(video);
  // Con diálogo, la pista nativa sirve de voz para la mezcla posterior.
  if (originalReplica && original && !planDialogue.length) policy = clipPolicy([], video.kind, video.segmentDurationMs, limitMs, false);
  const editReference = withoutReference(video) ? null : await effectiveEditReferenceUrl(video);
  const variant = video.variantId ? await variantName(video.variantId) : null;
  const { manualMain, manualCta } = textosManuales(video, product, replicaAnalysis);
  const texts = editTextsFor(editReference ? { ...video, editMainText: manualMain ? video.editMainText : null,
    editCtaText: manualCta ? video.editCtaText : null } : video, product, replicaAnalysis);
  if (alMontar && video.kind === "replicar" && !video.conceptSnapshot && !editReference && !manualMain &&
      replicaAnalysis && !video.editOverride?.rotulos && !video.editOverride?.pendiente) {
    texts.main = await corregirRotulo({
      kind: video.kind, concepto: !!video.conceptSnapshot, editReferenceUrl: editReference,
      main: texts.main, automatico: !manualMain, product,
      tarjeta: cardPlan?.sourceText ?? cardText(await withProductNotes(video)),
      pideTexto: cardPlan?.orders.some(o => o.phases.includes("textos")),
      shots: replicaAnalysis.shots ?? [], localization: replicaAnalysis.localization,
    }, traductorRotulo(product, video.createdBy, video.productId, `video.montaje:${video.id}:rotulo`));
  }
  await requireAdaptedEditTexts(video.id, [texts.main, texts.cta]);
  return {
    version: 2,
    ...(video.conceptSnapshot ? { conceptVersion: video.conceptSnapshot.template.version, preserveClipAudio: true } : {}),
    ...(cardPlan ? { cardPlan, dialogueRequired: planDialogue, preserveClipAudio: !!video.conceptSnapshot || planDialogue.length > 0 } : {}),
    videoId: video.id,
    title: video.title,
    kind: video.kind,
    product: { name: product.name, language: product.language, countries: product.countries, kind: product.kind, description: productDescription(product, variant) },
    clips,
    // Con tomas generadas, el tramo replicado entra entero y exacto (el clip ya viene recortado a él).
    ...(generated ? { hookExact: true } : {}),
    ...(openingMs != null ? { generatedOpening: true } : {}),
    ...(video.kind === "replicar" && !generated && isWan(resolveVideoClipModel(video)) && video.segmentDurationMs
      ? { replicaExacta: replicaTimeline(video.segmentDurationMs, video.cutsMs ?? [], replicaLimit) }
      : {}),
    ...(wanMethod ? { metodoWan: true } : {}),
    ...(wanMethod && wanTakes ? { tomasReferencia: true } : {}),
    hookMs: policy.fullMotionMs ? null : openingPlan ? openingPlan.endMs : wanMethod ? (wanTakes && clips[0]?.durationMs ? clips[0].durationMs : WAN_HOOK_MS) : openingMs != null ? openingMs : generated
      ? (replicaLimit != null ? Math.round(replicaLimit * 1000) : video.kind === "solo_gancho" ? hookTiming(video)?.hookMs ?? null : video.segmentDurationMs)
      : video.kind === "adaptacion_concepto" && clips.some((clip) => clip.role === "body")
      ? (video.editOverride?.ganchoHastaS ? Math.round(video.editOverride.ganchoHastaS * 1000) : video.segmentDurationMs)
      : (replicaLimit != null ? Math.round(replicaLimit * 1000) : hookTiming(video)?.hookMs ?? null),
    song: song ? { id: song.id, title: song.title, dropMs: personalized ? 0 : song.dropMs, startMs: personalized ? 0 : song.startMs, durationMs: song.durationMs } : null,
    ...(lyrics ? { lyrics } : {}),
    ...(originalReplica ? { originalReplica: true } : {}),
    ...(video.editOverride?.pendiente?.automaticReview ? { automaticReview: true } : {}),
    referenceAudio: original === "web" ? { source: "web" } : original ? { source: "enlace", url: original.link } : null,
    texts,
    textOrigins: { main: manualMain ? "manual" : "automatico", cta: manualCta ? "manual" : "automatico" },
    // La del vídeo o, si no tiene, la de su producto en el lote.
    editReferenceUrl: editReference,
    replicaReference: editReference && !policy.fullMotionMs
      ? null
      : video.referenceStorageKey
        ? { source: "almacen", key: video.referenceStorageKey }
        : video.referenceSource === "link" && video.referenceUrl
          ? { source: "enlace", url: video.referenceUrl }
          : null,
    // «Desde cero»: la referencia solo pone la música; su voz no suena ni se dobla.
    ...policy,
    // Con «Traducción» marcada se traduce el diálogo, pero las canciones nunca: siempre se decide habla o canto.
    dubForced: false,
    ...(porTomas(video.kind) ? { musicOnly: true } : {}),
    ...(noSong ? { noSong: true } : {}),
  };
}

/** Qué es el producto, para los rótulos: su resumen, la variante elegida y su emoji (vídeo 172: 🖤 en una máquina rosa). */
export function productDescription(product: { summary: string; emoji?: string | null }, variant: string | null): string {
  return [product.summary.trim(), variant ? `variante elegida: ${variant}` : "", product.emoji ? `su emoji: ${product.emoji}` : ""].filter(Boolean).join("; ");
}

/**
 * ¿El resto generado es en realidad el GANCHO? (vídeos 286 y 287: «el gancho con Seedance 2.5 y el resto con Genjutsu»).
 * El desglose solo sabe «replicar el principio y generar el resto»: sin límite de réplica, el clip replicado cubre la
 * referencia entera y el generado acababa pegado al final. Es el gancho si el plan de la tarjeta tiene un tramo de
 * apertura que pide Seedance (o la escena generada dice que es el gancho) y lo generado dura lo que ese tramo. Devuelve
 * dónde acaba el gancho (ms, en un corte de la referencia si hay uno a ≤ 0,3 s) o `null`.
 */
export function generatedOpeningMs(input: {
  segments?: Array<{ part?: string; startS: number; endS: number; prompt?: string; requirements?: string[]; function?: string; requestedModel?: string | null }> | null;
  scenes: Array<{ description?: string; action?: string }>;
  generatedS: number;
  segmentMs: number;
  cutsMs: number[];
  replicaLimited: boolean;
}): number | null {
  if (input.replicaLimited || !input.segmentMs || !input.scenes.length) return null;
  const opening = (input.segments ?? []).find((s) => s.part === "opening" && s.startS <= 0.05);
  const asksSeedance = !!opening && /seedance/i.test([opening.prompt, opening.function, opening.requestedModel, ...(opening.requirements ?? [])].filter(Boolean).join(" "));
  const sceneIsHook = /(gancho|hook)/i.test(`${input.scenes[0].description ?? ""} ${input.scenes[0].action ?? ""}`);
  if (!asksSeedance && !sceneIsHook) return null;
  const generatedMs = Math.round(input.generatedS * 1000);
  let endMs = opening ? Math.round(opening.endS * 1000) : generatedMs;
  const cut = input.cutsMs.reduce<number | null>((best, c) => (Math.abs(c - endMs) <= 300 && (best === null || Math.abs(c - endMs) < Math.abs(best - endMs)) ? c : best), null);
  if (cut !== null) endMs = cut;
  if (endMs <= 0 || endMs >= input.segmentMs - 500) return null;
  // Lo generado tiene que durar lo que el tramo de apertura: si no, es otra cosa (un resto añadido de verdad).
  return Math.abs(generatedMs - endMs) <= Math.max(750, endMs * 0.3) ? endMs : null;
}

/** Duración y cortes (s) de lo que se replica: la referencia entera o hasta `limitS` si la tarjeta la limita. */
export function replicaTimeline(segmentMs: number, cutsMs: number[], limitS: number | null): { duracionS: number; cortesS: number[] } {
  const endMs = limitS != null && limitS > 0 ? Math.min(segmentMs, Math.round(limitS * 1000)) : segmentMs;
  return { duracionS: endMs / 1000, cortesS: cutsMs.filter((ms) => ms > 0 && ms < endMs).sort((a, b) => a - b).map((ms) => ms / 1000) };
}

/** La ficha de montaje de un vídeo tal como está ahora (tras un cambio de música o doblaje en pleno montaje). */
export async function currentSpec(videoId: number): Promise<EditSpec> {
  const [video] = await getDb().select().from(videos).where(eq(videos.id, videoId));
  const creator = video ? await getActiveUser(video.createdBy) : null;
  if (!video || !creator) throw new HttpError(404, "Vídeo no encontrado.");
  return buildSpec(video, await getVideoProduct(creator, video));
}

/**
 * «Traducción» cambiada en un vídeo ya montado (queja del dueño, 29/11/2026): se rehace SOLO el montaje, con el
 * diálogo doblado con ElevenLabs (o con el audio original si la apaga). Imagen y clip no se tocan ni se pregunta nada.
 * Con un montaje aún en cola, su ficha se pone al día. Sin montaje todavía, el primero ya saldrá con la traducción.
 * Devuelve si quedó un montaje en cola.
 */
export async function remountForTranslation(before: Video, after: Video, now: Date = new Date()): Promise<boolean> {
  if ((before.dubDialogue === true) === (after.dubDialogue === true)) return false;
  // Con audio nativo la traducción no cambia el montaje.
  if (porTomas(after.kind) || generatesAudio(resolveVideoClipModel(after))) return false;
  const [queued] = await getDb()
    .select({ id: schema.editRuns.id })
    .from(schema.editRuns)
    .where(and(eq(schema.editRuns.videoId, after.id), eq(schema.editRuns.status, "queued")));
  if (queued) {
    await getDb().update(schema.editRuns).set({ spec: await currentSpec(after.id) }).where(eq(schema.editRuns.id, queued.id));
    return true;
  }
  if (after.editStatus !== "hecho" && after.editStatus !== "fallido") return false;
  const creator = await getActiveUser(after.createdBy);
  if (!creator) return false;
  try {
    await queueEdit(after, await getVideoProduct(creator, after), creator.id, now);
    console.log(`[montaje] Vídeo ${after.id}: «Traducción» ${after.dubDialogue === true ? "encendida" : "apagada"}; se vuelve a montar (solo el montaje).`);
    return true;
  } catch (error) {
    console.warn(`[montaje] Vídeo ${after.id}: no se pudo volver a montar tras cambiar «Traducción»: ${error instanceof Error ? error.message : error}`);
    return false;
  }
}

/** Bloquea la fila del vídeo hasta el final de la transacción (orden de cerrojos: el vídeo, después la tarea). */
async function lockVideo(tx: Tx, videoId: number): Promise<Video | null> {
  const [row] = await tx.select().from(videos).where(eq(videos.id, videoId)).for("update");
  return row ?? null;
}

/**
 * Pone en cola el montaje de `video` (de `product`), pedido por `requestedBy`, con su ficha. Los
 * rótulos que no estaban guardados quedan guardados en el vídeo (para que se puedan cambiar). 409
 * si ya hay uno en marcha o si falta algún clip.
 */
export async function queueEdit(video: Video, product: Product, requestedBy: number, now: Date, options: { ownerOverride?: boolean; reviewRunId?: number } = {}): Promise<{ runId: number }> {
  if (options.ownerOverride) {
    if (requestedBy !== video.createdBy || !await ownerRedoPending(video.id, "clip")) throw new HttpError(403, "No hay un clip pedido por el dueño.");
  } else await requireBatchRunning(video.id);
  const spec = await buildSpec(video, product, true);
  return getDb().transaction(async (tx) => {
    const locked = await lockVideo(tx, video.id);
    if (!locked) throw new HttpError(404, "Vídeo no encontrado.");
    if (options.reviewRunId !== undefined) {
      if (locked.editRunId !== options.reviewRunId) {
        if (locked.editRunId === null) throw new HttpError(409, "El montaje a reparar ya no está vigente.");
        return { runId: locked.editRunId };
      }
      if (locked.ownerRedo || locked.review?.status !== "reparando") throw new HttpError(409, "La reparación ya no está vigente.");
    }
    const [active] = await tx
      .select({ id: schema.editRuns.id })
      .from(schema.editRuns)
      .where(and(eq(schema.editRuns.videoId, video.id), inArray(schema.editRuns.status, ["queued", "running"])));
    if (active) throw new HttpError(409, ALREADY_RUNNING);
    const corregido = video.kind === "replicar" && !video.conceptSnapshot && !spec.editReferenceUrl &&
      spec.textOrigins?.main === "automatico" && video.editMainText && cleanText(video.editMainText) !== spec.texts.main;
    if (corregido && locked.editMainText !== video.editMainText) throw new HttpError(409, "El rótulo cambió mientras se preparaba el montaje.");
    const main = corregido ? spec.texts.main : locked.editMainText ?? spec.texts.main;
    const [run] = await tx
      .insert(schema.editRuns)
      .values({ videoId: video.id, spec, requestedBy, createdAt: now, availableAt: now })
      .returning({ id: schema.editRuns.id });
    await tx
      .update(videos)
      .set({
        editStatus: "en_marcha",
        editError: null,
        editRunId: run.id,
        autoEditTexts: {
          ...(spec.textOrigins?.main === "automatico" ? { main } : {}),
          ...(spec.textOrigins?.cta === "automatico" ? { cta: locked.editCtaText ?? spec.texts.cta } : {}),
        },
        editMainText: main,
        editCtaText: locked.editCtaText ?? spec.texts.cta,
      })
      .where(eq(videos.id, video.id));
    return { runId: run.id };
  });
}

/**
 * «Montar» / «Volver a montar» un vídeo que `user` ve: quien lo creó o el dueño (403 si no). Hace
 * falta el clip hecho (409). Si ya hay un montaje en marcha, 409. No hace falta el Mac.
 */
export async function startEdit(user: AuthUser, videoId: number, now: Date = new Date()): Promise<{ runId: number }> {
  const video = await getVideoFor(user, videoId);
  if (!canChooseSong(user, video)) throw new HttpError(403, CANNOT_START);
  const product = await getVideoProduct(user, video);
  return queueEdit(video, product, user.id, now);
}

/** El vídeo queda con el montaje fallido y su motivo (sin tocar el montaje anterior, si lo hay). */
async function markFailed(executor: Pick<Db, "update">, videoId: number, reason: string, runId?: number): Promise<void> {
  await executor
    .update(videos)
    .set({ editStatus: "fallido", editError: reason.slice(0, MAX_ERROR) })
    .where(runId === undefined ? eq(videos.id, videoId) : and(eq(videos.id, videoId), eq(videos.editRunId, runId)));
}

/** Los vídeos de un lote que lleva su envío automático: los de quien lo creó, sin «Saltar». */
async function batchVideos(batch: { id: number; createdBy: number }): Promise<Video[]> {
  return getDb()
    .select()
    .from(videos)
    .where(and(eq(videos.batchId, batch.id), eq(videos.createdBy, batch.createdBy), eq(videos.autoSkipped, false)))
    .orderBy(videos.id);
}

/**
 * Enganche de `listo`: pone en cola el montaje de cada vídeo del lote que aún no tiene uno (ni en
 * marcha ni hecho). Si un vídeo no se puede montar (le falta un clip descargable), queda fallido
 * con el motivo. Repetirlo no duplica nada.
 */
export async function startBatchEdits(batchId: number, now: Date = new Date()): Promise<void> {
  const [batch] = await getDb().select().from(schema.batches).where(eq(schema.batches.id, batchId));
  if (!batch || batch.status === "pausado") return;
  const creator = await getActiveUser(batch.createdBy);
  for (const video of await batchVideos(batch)) {
    if (video.ownerRedo) continue;
    if (video.editStatus === "en_marcha" || video.editStatus === "hecho") continue;
    if (creator === null) {
      await markFailed(getDb(), video.id, CREATOR_GONE);
      continue;
    }
    try {
      const product = await getVideoProduct(creator, video);
      await queueEdit(video, product, creator.id, now);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      if (error.message !== ALREADY_RUNNING) await markFailed(getDb(), video.id, error.message);
    }
  }
  await settleBatch(batch.id);
}

export const REDUB_SETTING = "doblaje.relanzado-20261124";
/** Desde cuándo cuentan los montajes «de hoy» de la orden del 24/11/2026 (los lotes del 23 y el 24, hora de Berlín). */
export const REDUB_SINCE = new Date("2026-11-22T23:00:00Z");

/**
 * Orden del dueño (24/11/2026), UNA vez: los vídeos de lote ya montados desde el 23/11 con «Audio original»
 * se vuelven a montar, ahora con el doblaje por defecto (gasto aprobado: ~44 créditos por vídeo de 12 s). Si su
 * referencia no tiene diálogo o ya está en el idioma del anuncio, el montaje no gasta nada. Devuelve cuántos puso
 * en cola; repetirlo no hace nada (marca `doblaje.relanzado-20261124`).
 */
export async function redubTodaysEdits(now: Date = new Date()): Promise<number> {
  if (await getSetting<string>(REDUB_SETTING)) return 0;
  await setSetting(REDUB_SETTING, now.toISOString());
  const rows = await getDb()
    .selectDistinct({ id: videos.id })
    .from(videos)
    .innerJoin(edits, eq(edits.videoId, videos.id))
    .where(
      and(
        sql`${videos.batchId} is not null`,
        sql`${videos.songId} is null`,
        sql`${videos.dubDialogue} = true`,
        eq(videos.editStatus, "hecho"),
        sql`${edits.createdAt} >= ${REDUB_SINCE.toISOString()}::timestamptz`,
      ),
    );
  let queued = 0;
  for (const { id } of rows) {
    const [video] = await getDb().select().from(videos).where(eq(videos.id, id));
    const creator = video ? await getActiveUser(video.createdBy) : null;
    if (!video || !creator) continue;
    try {
      await queueEdit(video, await getVideoProduct(creator, video), creator.id, now);
      queued += 1;
    } catch (error) {
      console.warn(`[montaje] No se pudo volver a montar el vídeo ${id} para doblarlo: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`[montaje] Doblaje por defecto: ${queued} vídeo(s) de los lotes de hoy vuelven a montarse.`);
  return queued;
}

export const RECLASSIFY_SETTING = "doblaje.habla-o-canto-v2-20261124";

/**
 * Una vez (24/11/2026, orden del dueño: «una canción no se traduce nunca»; se dobla solo cuando alguien habla): los
 * vídeos con un doblaje (o una marca de «no doblar») de antes de decidir frase a frase habla o canto se vuelven a
 * montar. Doblado y era canción: se retira y vuelve el audio original; era habla: se reutiliza sin pagar. Marcado
 * «sin diálogo» pero con habla en la música (vídeo 22): ahora se dobla.
 */
export async function reclassifyDubbedEdits(now: Date = new Date()): Promise<number> {
  if (await getSetting<string>(RECLASSIFY_SETTING)) return 0;
  await setSetting(RECLASSIFY_SETTING, now.toISOString());
  const rows = await getDb()
    .selectDistinct({ id: schema.dubs.videoId })
    .from(schema.dubs)
    .where(
      sql`(${schema.dubs.status} = 'done' and coalesce((${schema.dubs.raw}->>'decision')::int, 0) < 2)
        or (${schema.dubs.status} = 'skipped' and coalesce((${schema.dubs.raw}->>'decision')::int, 0) < 2)`,
    );
  let queued = 0;
  for (const { id } of rows) {
    const [video] = await getDb().select().from(videos).where(eq(videos.id, id));
    const creator = video ? await getActiveUser(video.createdBy) : null;
    if (!video || !creator) continue;
    try {
      await queueEdit(video, await getVideoProduct(creator, video), creator.id, now);
      queued += 1;
    } catch (error) {
      console.warn(`[montaje] No se pudo volver a montar el vídeo ${id} para revisar su doblaje: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`[montaje] Doblajes sin decidir habla o canto: ${queued} vídeo(s) vuelven a montarse.`);
  return queued;
}

export const RECHECK_SETTING = "doblaje.comprobado-20261124";

/**
 * Una vez (24/11/2026): los vídeos con un doblaje hecho antes de la comprobación con Whisper (sin `comprobado`; el
 * del vídeo 6 dejó «look at her wings!» en inglés) se vuelven a montar; el doblaje se rehace y se comprueba.
 */
export async function recheckDubbedEdits(now: Date = new Date()): Promise<number> {
  if (await getSetting<string>(RECHECK_SETTING)) return 0;
  await setSetting(RECHECK_SETTING, now.toISOString());
  const rows = await getDb()
    .selectDistinct({ id: schema.dubs.videoId })
    .from(schema.dubs)
    .where(and(eq(schema.dubs.status, "done"), sql`coalesce((${schema.dubs.raw}->>'comprobado')::boolean, false) = false`));
  let queued = 0;
  for (const { id } of rows) {
    const [video] = await getDb().select().from(videos).where(eq(videos.id, id));
    const creator = video ? await getActiveUser(video.createdBy) : null;
    if (!video || !creator || generatesAudio(resolveVideoClipModel(video)) || video.dubDialogue !== true) continue;
    try {
      await queueEdit(video, await getVideoProduct(creator, video), creator.id, now);
      queued += 1;
    } catch (error) {
      console.warn(`[montaje] No se pudo volver a montar el vídeo ${id} para comprobar su doblaje: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`[montaje] Doblajes sin comprobar: ${queued} vídeo(s) vuelven a montarse.`);
  return queued;
}

/**
 * En cada arranque: un vídeo con un doblaje ya hecho y comprobado más nuevo que su último montaje (el montaje se cortó,
 * p. ej. por varias publicaciones seguidas) se vuelve a montar. No gasta: el doblaje se reutiliza del almacén. Si ya
 * hay un montaje en marcha o en cola, no hace nada.
 */
export async function remountDubbedWithoutEdit(now: Date = new Date()): Promise<number> {
  const rows = await getDb().execute<{ video_id: string }>(sql`
    select distinct d.video_id from dubs d
    where d.status = 'done' and coalesce((d.raw->>'comprobado')::boolean, false)
      and not exists (select 1 from edits e where e.video_id = d.video_id and e.created_at > d.updated_at)
      and not exists (select 1 from edit_runs r where r.video_id = d.video_id and r.status in ('queued', 'running'))`);
  let queued = 0;
  for (const { video_id } of rows.rows) {
    const [video] = await getDb().select().from(videos).where(eq(videos.id, Number(video_id)));
    const creator = video ? await getActiveUser(video.createdBy) : null;
    if (!video || !creator || generatesAudio(resolveVideoClipModel(video)) || video.dubDialogue !== true) continue;
    try {
      await queueEdit(video, await getVideoProduct(creator, video), creator.id, now);
      queued += 1;
    } catch (error) {
      console.warn(`[montaje] No se pudo volver a montar el vídeo ${video_id} con su doblaje: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (queued) console.log(`[montaje] ${queued} vídeo(s) con el doblaje hecho y sin montar vuelven a montarse.`);
  return queued;
}

export const RELAUNCH_SETTING = "montaje.relanzado-sin-claude-20261124";
/** Nota que deja un montaje hecho sin poder leer la edición de la referencia (Claude no respondió). */
export const NO_REFERENCE_EDIT_NOTE = "No se pudo leer la edición de la referencia";

/**
 * Una vez (24/11/2026, cuando la API de Claude se quedó sin saldo antes de que el Mac del dueño tuviera
 * Claude Code): los vídeos de los lotes desde el 23/11 cuyo montaje falló, o salió con el patrón de
 * siempre porque Claude no pudo leer la edición de la referencia, se vuelven a montar. No gasta: el
 * doblaje se reutiliza del almacén y Claude va por el Mac. Devuelve cuántos puso en cola.
 */
export async function relaunchEditsWithoutClaude(now: Date = new Date()): Promise<number> {
  if (await getSetting<string>(RELAUNCH_SETTING)) return 0;
  await setSetting(RELAUNCH_SETTING, now.toISOString());
  const rows = await getDb().execute<{ id: string }>(sql`
    select v.id from videos v
    join batches b on b.id = v.batch_id
    left join edit_runs r on r.id = v.edit_run_id
    where b.created_at >= ${REDUB_SINCE.toISOString()}::timestamptz
      and v.auto_skipped = false
      and (v.edit_status = 'fallido'
        or (v.edit_status = 'hecho' and r.status = 'done' and exists (
          select 1 from jsonb_array_elements_text(coalesce(r.notes, '[]'::jsonb)) n where n like ${NO_REFERENCE_EDIT_NOTE + "%"})))
    order by v.id`);
  let queued = 0;
  for (const { id } of rows.rows) {
    const [video] = await getDb().select().from(videos).where(eq(videos.id, Number(id)));
    const creator = video ? await getActiveUser(video.createdBy) : null;
    if (!video || !creator) continue;
    try {
      await queueEdit(video, await getVideoProduct(creator, video), creator.id, now);
      queued += 1;
    } catch (error) {
      console.warn(`[montaje] No se pudo volver a montar el vídeo ${id}: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`[montaje] Montajes fallidos o sin la edición de la referencia (sin Claude): ${queued} vídeo(s) vuelven a montarse.`);
  return queued;
}

/**
 * Una vez por `key`: vuelve a montar los vídeos `videoIds` (estén como estén, salvo con un montaje ya en marcha), p. ej.
 * tras arreglar algo del montador. No gasta: el doblaje hecho se reutiliza.
 */
export async function remountEditsOnce(key: string, videoIds: number[], now: Date = new Date()): Promise<number> {
  if (await getSetting<string>(key)) return 0;
  await setSetting(key, now.toISOString());
  let queued = 0;
  for (const id of videoIds) {
    const [video] = await getDb().select().from(videos).where(eq(videos.id, id));
    const creator = video ? await getActiveUser(video.createdBy) : null;
    if (!video || !creator) continue;
    try {
      await queueEdit(video, await getVideoProduct(creator, video), creator.id, now);
      queued += 1;
    } catch (error) {
      console.warn(`[montaje] No se pudo volver a montar el vídeo ${id}: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`[montaje] Reparación ${key}: ${queued} vídeo(s) vuelven a montarse.`);
  return queued;
}

/**
 * Una vez por `key`: vuelve a poner en cola el montaje de los vídeos `videoIds` que lo tengan fallido
 * (reparaciones puntuales al arrancar, para ver el motivo con el registro de `finishFailed`).
 */
export async function relaunchFailedEditsOnce(key: string, videoIds: number[], now: Date = new Date()): Promise<number> {
  if (await getSetting<string>(key)) return 0;
  await setSetting(key, now.toISOString());
  let queued = 0;
  for (const id of videoIds) {
    const [video] = await getDb().select().from(videos).where(eq(videos.id, id));
    const creator = video ? await getActiveUser(video.createdBy) : null;
    if (!video || !creator || video.editStatus !== "fallido") continue;
    try {
      await queueEdit(video, await getVideoProduct(creator, video), creator.id, now);
      queued += 1;
    } catch (error) {
      console.warn(`[montaje] No se pudo volver a montar el vídeo ${id}: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`[montaje] Reparación ${key}: ${queued} montaje(s) fallido(s) vuelven a la cola.`);
  return queued;
}

/**
 * Un lote `listo` cuyos vídeos han terminado todos su montaje (hecho o fallido con su motivo)
 * pasa a `montado`. Se llama al cerrar cada montaje y en el seguimiento.
 */
export async function settleBatch(batchId: number | null): Promise<void> {
  if (batchId === null) return;
  const [batch] = await getDb().select().from(schema.batches).where(eq(schema.batches.id, batchId));
  if (batch?.status !== "listo") return;
  const list = await getDb().select().from(videos).where(and(eq(videos.batchId, batch.id), eq(videos.createdBy, batch.createdBy)));
  if (list.length === 0 || !list.every((video) => !video.autoSkipped && !video.ownerRedo && video.editStatus === "hecho" && (!video.review || ["ok", "no_cumple"].includes(video.review.status)))) return;
  const generations = await getDb().select().from(schema.generations)
    .where(inArray(schema.generations.videoId, list.map((video) => video.id))).orderBy(schema.generations.id);
  if (list.some((video) => ["frame", "clip"].some((kind) => {
    const last = generations.filter((generation) => generation.videoId === video.id && generation.kind === kind).at(-1);
    return last && (last.rejectReason !== null || last.status !== "done");
  }))) return;
  await getDb()
    .update(schema.batches)
    .set({ status: "montado" })
    .where(and(eq(schema.batches.id, batch.id), eq(schema.batches.status, "listo")));
}

/** Para el seguimiento de cada minuto: los lotes `listo` que ya pueden quedar `montado`. */
export async function settleEditedBatches(): Promise<void> {
  const songProductIds = (await songProducts()).map(product => product.id);
  const ids = await getDb().select({ id: schema.batches.id }).from(schema.batches).where(eq(schema.batches.status, "listo"));
  for (const { id } of ids) {
    // El lote pudo quedar listo mientras `video.cancion` tenía el paso reservado. Su aviso
    // habitual solo despierta lotes en producción; aquí reanuda exclusivamente montajes
    // todavía no iniciados cuya canción acaba de terminar, sin repetir fallos anteriores.
    const pending = await getDb().select({ video: videos }).from(videos)
      .where(and(eq(videos.batchId, id), inArray(videos.productId, songProductIds), sql`${videos.songId} is not null`, sql`${videos.editStatus} is null`, eq(videos.autoSkipped, false)));
    for (const { video } of pending) {
      if (video.ownerRedo) continue;
      const creator = await getActiveUser(video.createdBy);
      if (!creator) continue;
      try {
        await queueEdit(video, await getVideoProduct(creator, video), creator.id, new Date());
      } catch (error) {
        if (!(error instanceof HttpError) || error.message !== ALREADY_RUNNING) throw error;
      }
    }
    await settleBatch(id);
  }
}

// ───────────────────────── Lo que deja el montador ─────────────────────────

/** Lo que se guarda de la autocomprobación del montador (lo demás se descarta). */
export interface EditSelfCheck {
  ok: boolean;
  avisos: string[];
  planos: number | null;
  cortesEnBeat: string | null;
  intentos: number | null;
  referencia: boolean;
  /** Los planos que se ven en este montaje (escenas reales del render): el mapa del próximo «¿Qué quieres cambiar?». */
  mapa?: { duracionS: number; planos: Array<{ n: number; desdeS: number; hastaS: number }> };
}

const asCount = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);

function validMap(value: unknown): value is NonNullable<EditSelfCheck["mapa"]> {
  const map = value as EditSelfCheck["mapa"];
  return !!map && typeof map.duracionS === "number" && Array.isArray(map.planos) && map.planos.length > 0 && map.planos.length <= 200
    && map.planos.every((p) => typeof p.n === "number" && typeof p.desdeS === "number" && typeof p.hastaS === "number");
}

/** La autocomprobación tal como la deja el montador, recortada a lo que se enseña (`null` si no vale). */
export function cleanSelfCheck(value: unknown): EditSelfCheck | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const avisos = Array.isArray(raw.avisos) ? raw.avisos.filter((a): a is string => typeof a === "string").slice(0, 20).map((a) => a.slice(0, 300)) : [];
  return {
    ok: raw.ok === true,
    avisos,
    planos: asCount(raw.planos),
    cortesEnBeat: typeof raw.cortesEnBeat === "string" ? raw.cortesEnBeat.slice(0, 20) : null,
    intentos: asCount(raw.intentos),
    referencia: raw.referencia === true,
    ...(validMap(raw.mapa) ? { mapa: raw.mapa } : {}),
  };
}

/**
 * Guarda un montaje terminado como versión nueva del vídeo y el vídeo queda «hecho» (si ese
 * montaje, `runId`, sigue siendo el suyo). El MP4 ya está en el almacén (`storageKey`) o, sin
 * almacén, va en la base de datos (`bytes`).
 */
export async function saveEdit(
  tx: Tx,
  input: { videoId: number; runId: number; size: number; storageKey: string | null; bytes: Buffer | null; durationMs: number; selfCheck: EditSelfCheck | null },
  now: Date = new Date(),
): Promise<{ version: number }> {
  requireSuccessfulEditCheck(input.selfCheck);
  if (input.size <= 0 || input.size > MAX_EDIT_BYTES || (input.storageKey === null && input.bytes === null)) throw new HttpError(400, "El vídeo montado no es válido.");
  await lockVideo(tx, input.videoId);
  const [{ last }] = await tx.select({ last: max(edits.version) }).from(edits).where(eq(edits.videoId, input.videoId));
  const version = (last ?? 0) + 1;
  await tx.insert(edits).values({
    videoId: input.videoId,
    version,
    size: input.size,
    data: input.storageKey === null ? input.bytes : null,
    storageKey: input.storageKey,
    durationMs: Math.max(1, Math.round(input.durationMs)),
    selfCheck: input.selfCheck,
    taskId: input.runId,
    createdAt: now,
  });
  await tx
    .update(videos)
    .set({ postDescription: null, review: sql`jsonb_build_object('status', 'pendiente', 'checkedEditRunId', ${input.runId}::bigint, 'issues', '[]'::jsonb, 'repairs', coalesce(${videos.review}->'repairs', '0'::jsonb), 'attempts', coalesce(${videos.review}->'attempts', '{}'::jsonb), 'at', ${now.toISOString()}::text)`, editStatus: "hecho", editError: null, editReview: sql`case when exists (select 1 from products where products.id = ${videos.productId} and products.phone_id is not null) then 'pendiente' else null end`, editReviewReason: null })
    .where(and(eq(videos.id, input.videoId), eq(videos.editRunId, input.runId)));
  return { version };
}

/** Sin informe positivo no hay una versión terminada, aunque el render haya producido un MP4. */
export function requireSuccessfulEditCheck(value: unknown): void {
  const check = cleanSelfCheck(value);
  // Los avisos creativos informan; solo bloquean los fallos técnicos y la voz obligatoria ausente.
  const blocking = check?.avisos.filter((a) => EDIT_CHECK_BLOCKING.some((prefix) => a.startsWith(prefix))) ?? [];
  if (!check || (!check.ok && (blocking.length > 0 || check.avisos.length === 0))) throw new HttpError(409, `El montaje no ha superado la autocomprobación; no se puede dar por hecho.${blocking.length ? ` ${blocking.join("; ")}` : ""}`);
}
export const EDIT_CHECK_BLOCKING = ["Falta la voz requerida", "El montador no hizo la autocomprobación", "Fotogramas: esperados", "La duración del render no coincide", "Un rótulo cae fuera"];

/** Solo la identidad comercial del origen; las marcas de terceros siguen permitidas. */
export function checkAdaptedEditTexts(texts: string[], source: { name: string; instagramAccount: string | null; facebookAccount: string | null }, target: { name: string; instagramAccount: string | null; facebookAccount: string | null }): void {
  const retained = new Set([target.name, target.instagramAccount, target.facebookAccount].filter(Boolean).map((v) => v!.toLocaleLowerCase()));
  const forbidden = [source.name, source.instagramAccount, source.facebookAccount].filter((v): v is string => !!v?.trim() && !retained.has(v.toLocaleLowerCase()));
  for (const name of forbidden) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (texts.some((text) => new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "iu").test(text))) {
      throw new HttpError(409, `El texto de la adaptación aún nombra «${name}», del origen. Debe adaptarse al destino.`);
    }
  }
}

export async function requireAdaptedEditTexts(videoId: number, texts: string[]): Promise<void> {
  const { getAdaptationSnapshot } = await import("@/server/videos/adaptacion-cuentas");
  const snapshot = await getAdaptationSnapshot(videoId);
  if (!snapshot) return;
  const [video] = await getDb().select({ productId: videos.productId }).from(videos).where(eq(videos.id, videoId));
  const target = video ? await productIdentity(video.productId) : undefined;
  if (!target) throw new HttpError(404, "Producto de destino no encontrado.");
  checkAdaptedEditTexts(texts, snapshot.sourceProduct, target);
}

/** El montaje `runId` no se pudo hacer: el vídeo lo dice con `reason` (si ese montaje sigue siendo el suyo). */
export async function failEdit(tx: Tx, videoId: number, runId: number, reason: string, automaticReview = false): Promise<void> {
  const video = await lockVideo(tx, videoId);
  if (video?.editRunId === runId && video.editOverride && (video.editOverride.pendiente?.automaticReview === true ||
      (automaticReview && !video.editOverride.pendiente))) {
    const [last] = await tx.select({ id: edits.taskId }).from(edits).where(eq(edits.videoId, videoId)).orderBy(desc(edits.version)).limit(1);
    if (last) {
      const note = "Falló la corrección automática. Se conserva el último montaje.";
      await tx.update(videos).set({
        editStatus: "hecho", editError: null, editRunId: last.id,
        editOverride: { ...video.editOverride, pendiente: null },
        review: video.review ? { ...video.review, status: "no_cumple", action: undefined, notes: [...(video.review.notes ?? []), note] } : null,
      }).where(eq(videos.id, videoId));
      await tx.update(schema.editRuns).set({ notes: sql`coalesce(${schema.editRuns.notes}, '[]'::jsonb) || ${JSON.stringify([note])}::jsonb` }).where(eq(schema.editRuns.id, runId));
      return;
    }
  }
  await markFailed(tx, videoId, reason, runId);
}

/** El lote de un vídeo (para `settleBatch` después de cerrar su montaje). */
export async function batchOfVideo(videoId: number): Promise<number | null> {
  const [row] = await getDb().select({ batchId: videos.batchId }).from(videos).where(eq(videos.id, videoId));
  return row?.batchId ?? null;
}

// ───────────────────────── Nombres y descargas ─────────────────────────

/** Fecha `AAAA-MM-DD` en la hora de Alemania (la del negocio). */
function berlinDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Un nombre de cuenta apto para un archivo (sin barras ni caracteres que el iPhone o el Finder no admiten). */
export function accountFileName(name: string): string {
  return name.replace(/[\\/]/g, "-").replace(/[:*?"<>|\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) || "Producto";
}

/**
 * Nombre del vídeo montado para guardarlo y pasarlo al iPhone: «EisWerk - 03 - 2026-11-23.mp4»
 * (cuenta, número del vídeo en su lote y fecha del montaje). Fuera de un lote, el número es el del vídeo.
 */
export function editFileName(account: string, number: number, date: Date): string {
  return `${accountFileName(account)} - ${String(number).padStart(2, "0")} - ${berlinDate(date)}.mp4`;
}

/** El número de un vídeo dentro de su lote (por orden de creación, como el tablero), o su id si no es de un lote. */
export async function videoNumber(video: Pick<Video, "id" | "batchId">): Promise<number> {
  if (video.batchId === null) return video.id;
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(videos)
    .where(and(eq(videos.batchId, video.batchId), sql`${videos.id} <= ${video.id}`));
  return row?.n ?? video.id;
}

/** Los bytes de un montaje guardado (del almacén o de la base de datos), en flujo. */
export async function openEditStream(edit: { id: number; size: number; storageKey: string | null }): Promise<ReadableStream<Uint8Array>> {
  if (edit.storageKey) {
    const store = getObjectStore();
    if (!store) throw new HttpError(503, "El almacén de archivos no está disponible ahora mismo.");
    const response = await fetch(await store.signedUrl(edit.storageKey, { expiresIn: 3600 }));
    if (!response.ok || !response.body) throw new HttpError(502, "No se pudo leer un vídeo montado del almacén.");
    return response.body;
  }
  return streamEdit(edit.id, 0, edit.size);
}

// ───────────────────────── Lo que ven las pantallas ─────────────────────────

export type EditStatus = "none" | "en_cola" | "montando" | "hecho" | "fallido";

export interface EditView {
  review?: import("./revisor").VideoReview | null;
  status: EditStatus;
  /** Por qué falló el último montaje (apto para la persona), o `null`. */
  error: string | null;
  /** La última versión montada (aunque después falle otro intento), o `null`. */
  latest: { version: number; durationMs: number; size: number; createdAt: Date; selfCheck: EditSelfCheck | null } | null;
  /** Quien mira puede pedir «Montar» / «Volver a montar» (quien lo creó o el dueño, con clip y sin otro en marcha). */
  canStart: boolean;
}

/** El montaje de varios vídeos ya comprobados (`getVideoFor`), por id. `clipReady`: si cada uno tiene clip. */
export async function editViews(user: AuthUser, list: Array<Video & { clipReady: boolean }>): Promise<Map<number, EditView>> {
  const result = new Map<number, EditView>();
  if (list.length === 0) return result;
  const ids = list.map((video) => video.id);
  const latest = await getDb()
    .selectDistinctOn([edits.videoId], {
      videoId: edits.videoId,
      version: edits.version,
      durationMs: edits.durationMs,
      size: edits.size,
      createdAt: edits.createdAt,
      selfCheck: edits.selfCheck,
    })
    .from(edits)
    .where(inArray(edits.videoId, ids))
    .orderBy(edits.videoId, desc(edits.version));
  const latestOf = new Map(latest.map((row) => [row.videoId, row]));
  const runIds = list.flatMap((video) => (video.editStatus === "en_marcha" && video.editRunId !== null ? [video.editRunId] : []));
  const runs = new Map(
    (runIds.length === 0
      ? []
      : await getDb().select({ id: schema.editRuns.id, status: schema.editRuns.status }).from(schema.editRuns).where(inArray(schema.editRuns.id, runIds))
    ).map((run) => [run.id, run.status]),
  );
  for (const video of list) {
    const last = latestOf.get(video.id);
    const status: EditStatus =
      video.editStatus === "en_marcha"
        ? runs.get(video.editRunId ?? 0) === "running"
          ? "montando"
          : "en_cola"
        : video.editStatus === "hecho" || video.editStatus === "fallido"
          ? video.editStatus
          : "none";
    result.set(video.id, {
      review: video.review,
      status,
      error: status === "fallido" ? video.editError : null,
      latest: last
        ? { version: last.version, durationMs: last.durationMs, size: last.size, createdAt: last.createdAt, selfCheck: cleanSelfCheck(last.selfCheck) }
        : null,
      canStart: canChooseSong(user, video) && video.clipReady && status !== "en_cola" && status !== "montando",
    });
  }
  return result;
}

/** Los rótulos del montaje de un vídeo que `user` ve (los guardados o los que llevaría) y si los puede cambiar. */
export async function editTextsView(user: AuthUser, video: Video): Promise<{ main: string; cta: string; editable: boolean }> {
  const product = await getVideoProduct(user, video);
  return { ...editTextsFor(video, product, await latestAnalysisResult(video.id)), editable: canChooseSong(user, video) };
}

/**
 * Cambia los rótulos del montaje (`{ main, cta }`, cada uno de 1 a 200 caracteres): quien creó el
 * vídeo o el dueño (403). Sirven para el siguiente «Montar»; el montaje ya hecho no cambia.
 */
export async function setEditTexts(user: AuthUser, videoId: number, input: { main?: unknown; cta?: unknown }): Promise<{ main: string; cta: string }> {
  const video = await getVideoFor(user, videoId);
  if (!canChooseSong(user, video)) throw new HttpError(403, CANNOT_EDIT_TEXTS);
  const changes: { editMainText?: string; editCtaText?: string } = {};
  if (input.main !== undefined) {
    const main = cleanText(input.main);
    if (main === null) throw new HttpError(400, BAD_TEXT);
    changes.editMainText = main;
  }
  if (input.cta !== undefined) {
    const cta = cleanText(input.cta);
    if (cta === null) throw new HttpError(400, BAD_TEXT);
    changes.editCtaText = cta;
  }
  if (Object.keys(changes).length > 0) {
    const automatic = { ...video.autoEditTexts };
    if (changes.editMainText) delete automatic.main;
    if (changes.editCtaText) delete automatic.cta;
    await getDb().update(videos).set({ ...changes, autoEditTexts: automatic }).where(eq(videos.id, video.id));
  }
  const { main, cta } = await editTextsView(user, { ...video, ...changes });
  return { main, cta };
}

/**
 * El vídeo montado de un vídeo que `user` ve (la última versión, o `version`), entero o el trozo
 * `Range`; con `download`, como adjunto `<producto>-video-<id>-editado.mp4`. Solo se lee de la
 * base de datos el trozo pedido. 404 si no hay.
 */
export async function editVideoResponse(
  user: AuthUser,
  videoId: number,
  rangeHeader: string | null,
  options: { download?: boolean; version?: number | null; passthrough?: boolean } = {},
): Promise<Response> {
  const video = await getVideoFor(user, videoId);
  const where =
    options.version != null
      ? and(eq(edits.videoId, video.id), eq(edits.version, options.version))
      : eq(edits.videoId, video.id);
  const db = getDb();
  const [edit] = await db
    .select({ id: edits.id, version: edits.version, size: edits.size, storageKey: edits.storageKey, createdAt: edits.createdAt })
    .from(edits)
    .where(where)
    .orderBy(desc(edits.version))
    .limit(1);
  if (!edit) throw new HttpError(404, NO_EDIT);
  const common: Record<string, string> = {
    "Accept-Ranges": "bytes",
    // Una versión no cambia nunca de contenido.
    "Cache-Control": "private, max-age=3600",
    ETag: `"edit-${edit.id}"`,
    "X-Content-Type-Options": "nosniff",
  };
  let filename: string | null = null;
  if (options.download) {
    const product = await getVideoProduct(user, video);
    filename = editFileName(product.name, await videoNumber(video), edit.createdAt);
    common["Content-Disposition"] = `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
  }
  // En el almacén: el navegador lo lee directamente de ahí con un enlace firmado (rápido, sin pasar por aquí).
  if (edit.storageKey) {
    const store = getObjectStore();
    if (!store) throw new HttpError(503, "El almacén de archivos no está disponible ahora mismo.");
    const location = await store.signedUrl(edit.storageKey, { expiresIn: 60 * 60, ...(filename ? { downloadName: filename } : {}) });
    // «Guardar en Fotos» del iPhone: la página necesita el archivo entero desde esta misma web (el almacén no deja
    // leerlo desde otra). Se baja a un temporal y se sirve en flujo; el temporal se borra al terminar.
    if (options.passthrough) return await passthroughFromStore(store, edit.storageKey, common);
    return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "private, max-age=600" } });
  }
  // La descarga va entera; el reproductor pide trozos.
  const range = options.download ? null : parseRange(rangeHeader, edit.size);
  if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { ...common, "Content-Range": `bytes */${edit.size}` } });
  const start = range?.start ?? 0;
  const length = (range ? range.end + 1 : edit.size) - start;
  const headers: Record<string, string> = { ...common, "Content-Type": "video/mp4", "Content-Length": String(length) };
  const body = streamEdit(edit.id, start, length);
  if (!range) return new Response(body, { status: 200, headers });
  headers["Content-Range"] = `bytes ${start}-${start + length - 1}/${edit.size}`;
  return new Response(body, { status: 206, headers });
}

/** Trozo que se lee de la base de datos de cada vez al mandar un vídeo montado. */
const STREAM_SLICE = 2 * 1024 * 1024;

/** `length` bytes del vídeo montado `editId` desde `start`, leídos de la base de datos a trozos (nunca entero en memoria). */
function streamEdit(editId: number, start: number, length: number): ReadableStream<Uint8Array> {
  let offset = start;
  const end = start + length;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (offset >= end) {
        controller.close();
        return;
      }
      const size = Math.min(STREAM_SLICE, end - offset);
      const [slice] = await getDb()
        .select({ data: sql<Buffer>`substring(${edits.data} from ${offset + 1} for ${size})` })
        .from(edits)
        .where(eq(edits.id, editId));
      if (!slice || slice.data.length === 0) {
        controller.error(new Error(NO_EDIT));
        return;
      }
      offset += slice.data.length;
      controller.enqueue(new Uint8Array(slice.data));
    },
  });
}

/** Sirve un archivo del almacén desde esta web (para «Guardar en Fotos» del iPhone, que no puede leerlo de otra). */
async function passthroughFromStore(store: ObjectStore, key: string, headers: Record<string, string>): Promise<Response> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "fotos-"));
  const file = path.join(dir, "video.mp4");
  try {
    await store.download(key, file);
  } catch {
    await rm(dir, { recursive: true, force: true });
    throw new HttpError(502, "No se pudo leer el vídeo del almacén.");
  }
  const { size } = await stat(file);
  const stream = createReadStream(file);
  stream.on("close", () => void rm(dir, { recursive: true, force: true }));
  return new Response(Readable.toWeb(stream) as ReadableStream, { status: 200, headers: { ...headers, "Content-Type": "video/mp4", "Content-Length": String(size) } });
}
