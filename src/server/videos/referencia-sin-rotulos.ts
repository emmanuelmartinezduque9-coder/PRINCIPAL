import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { imagePart, textPart } from "@/llm/content";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { getObjectStore, type ObjectStore } from "@/lib/object-store";
import { extractFrames, normalizeClip, probeVideo, spliceVideoRanges, type TextBand } from "@/server/media/ffmpeg";
import { ensureMedia } from "@/server/higgsfield";
import { referenceInAnotherAccount } from "./referencia-cuenta";
import { HttpError } from "@/server/http";
import type { GenDeps } from "./generations";
import type { ReferenceTake } from "./tomas";
import type { Video } from "./videos";

/**
 * La referencia SIN sus rótulos, antes de subirla a Higgsfield (auditoría de textos, 08/12/2026: 22 vídeos con los
 * rótulos de la referencia copiados dentro del clip, y nuestro rótulo encima de otro texto). Motion Transfer, Wan y
 * Seedance copian el píxel aunque el prompt diga «no text»: la frase `NO_SOURCE_TEXT` no basta.
 *
 * Es la ÚNICA puerta por la que el vídeo de referencia (entero o un tramo) sale hacia Higgsfield: replicar con
 * Genjutsu, Wan y Seedance, «solo gancho», correcciones por tramo, las tomas de Wan en «desde cero» y su corrección con
 * Genjutsu. `tests/referencia-sin-rotulos.test.ts` falla si otro archivo sube la referencia por su cuenta.
 *
 * Las franjas salen de mirar la referencia una vez (2 fotogramas por segundo, con su tiempo) y quedan guardadas en el
 * almacén por referencia: volver a generar no vuelve a gastar. En «desde cero» se suman las del desglose verificado
 * (`referenceTakes[].rotulos`). Cada franja se difumina solo mientras está en pantalla.
 */

/** Lo más que se mira de la referencia (las réplicas no pasan de aquí). */
const MAX_LOOK_MS = 60_000;
/** Una muestra cada medio segundo, como la edición de la referencia (`edicion-referencia.ts`). */
const STEP_MS = 500;
const MAX_SAMPLES = 120;
/** Margen de tiempo a cada lado: el rótulo puede entrar o salir entre dos muestras. */
const TIME_MARGIN_MS = STEP_MS / 2;
const CACHE_VERSION = "v1";

const answerSchema = z.object({
  rotulos: z.array(z.object({
    desde_s: z.number().min(0),
    hasta_s: z.number().min(0),
    top: z.number().min(0).max(1),
    bottom: z.number().min(0).max(1),
  })).max(24).default([]),
});

export const CAPTION_BANDS_INSTRUCTIONS = "Te paso un vídeo de referencia en fotogramas, cada uno con su tiempo. Di dónde hay TEXTO SUPERPUESTO EN EDICIÓN: rótulos, títulos, subtítulos, llamadas a la acción («Comment…», «Kommentiere…», «Link in bio»), stickers de texto y emojis puestos encima del vídeo, también si están en el centro o abajo. NO cuentes el texto que es parte de la escena (envases, etiquetas del producto, carteles, pantallas, ropa) ni la interfaz de TikTok/Instagram. Para cada texto superpuesto: desde_s (primer fotograma en el que se ve), hasta_s (último fotograma en el que se ve) y la franja de alto que ocupa, top y bottom (0 arriba del fotograma y 1 abajo), cubriendo todas sus líneas y emojis. Si un rótulo cambia de sitio, es otra entrada. Lista vacía si no hay ninguno.";

export interface CaptionDeps {
  gateway?: LlmGateway;
  store?: ObjectStore | null;
}

type ReferenceVideo = Pick<Video, "id" | "createdBy" | "productId" | "referenceStorageKey">;

/** La clave en el almacén de las franjas de una referencia (la clave de la referencia es única por subida). */
export function captionCacheKey(storageKey: string): string {
  return `rotulos-referencia/${CACHE_VERSION}/${crypto.createHash("sha256").update(storageKey).digest("hex")}.json`;
}

/** Las franjas del desglose verificado de «desde cero», cada una en la ventana de su toma. */
export function takeBands(takes: ReferenceTake[] | undefined): TextBand[] {
  return (takes ?? []).flatMap((take) => (take.rotulos ?? [])
    .filter((band) => band.bottom > band.top)
    .map((band) => ({ top: band.top, bottom: band.bottom, fromMs: Math.round(take.desdeS * 1000), toMs: Math.round(take.hastaS * 1000) })));
}

/** Respuesta de la visión → franjas con ventana (con margen); la que llega a la última muestra queda abierta. */
export function bandsFromAnswer(rows: z.infer<typeof answerSchema>["rotulos"], lastSampleMs: number): TextBand[] {
  return rows
    .filter((row) => row.bottom > row.top && row.hasta_s >= row.desde_s)
    .map((row) => {
      const band: TextBand = { top: row.top, bottom: row.bottom };
      const from = Math.round(row.desde_s * 1000) - TIME_MARGIN_MS;
      if (from > 0) band.fromMs = from;
      if (Math.round(row.hasta_s * 1000) < lastSampleMs) band.toMs = Math.round(row.hasta_s * 1000) + TIME_MARGIN_MS;
      return band;
    });
}

/**
 * Las franjas con rótulos de la referencia guardada (tiempos de la referencia). Se miran una vez y se guardan.
 * `file`: la referencia ya descargada, si la hay (si no, se descarga aquí cuando no están guardadas).
 */
export async function referenceCaptionBands(video: ReferenceVideo, file: string | null = null, deps: CaptionDeps = {}): Promise<TextBand[]> {
  const store = deps.store === undefined ? getObjectStore() : deps.store;
  if (!store || !video.referenceStorageKey) return [];
  const key = captionCacheKey(video.referenceStorageKey);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "rotulos-referencia-"));
  try {
    if ((await store.head(key).catch(() => null)) !== null) {
      const saved = path.join(dir, "franjas.json");
      await store.download(key, saved);
      return (JSON.parse(await fs.readFile(saved, "utf8")) as { bands: TextBand[] }).bands;
    }
    let source = file;
    if (!source) {
      source = path.join(dir, "referencia.mp4");
      await store.download(video.referenceStorageKey, source);
    }
    const { durationMs } = await probeVideo(source);
    const span = Math.min(durationMs, MAX_LOOK_MS);
    const step = Math.max(STEP_MS, Math.ceil(span / MAX_SAMPLES));
    const times = Array.from({ length: Math.max(1, Math.ceil(span / step)) }, (_, i) => i * step).filter((ms) => ms < durationMs);
    const frames = await extractFrames(source, times);
    const answer = await (deps.gateway ?? getGateway()).call({
      tier: "medium",
      stepKey: `clip:${video.id}:rotulos-referencia`,
      userId: video.createdBy,
      productId: video.productId,
      rules: [],
      instructions: CAPTION_BANDS_INSTRUCTIONS,
      content: [textPart(`La referencia dura ${(durationMs / 1000).toFixed(2)} s.`), ...frames.flatMap((f) => [textPart(`t = ${(f.timeMs / 1000).toFixed(2)} s`), imagePart(f.jpeg, "image/jpeg")])],
      maxTokens: 3_000,
      schema: answerSchema,
    });
    const bands = bandsFromAnswer(answer.data?.rotulos ?? [], times.at(-1) ?? 0);
    const out = path.join(dir, "franjas.json");
    await fs.writeFile(out, JSON.stringify({ bands }));
    await store.putFile(key, out, { contentType: "application/json" }).catch(() => {});
    return bands;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export interface CleanReferenceOptions {
  /** Solo este tramo de la referencia (correcciones por tramo, tomas de «desde cero»). Sin él, de 0 al tramo del vídeo. */
  range?: { startMs: number; endMs: number };
  /** El principio recortado («solo gancho», réplica hasta un segundo): nunca vale la subida entera de la tarjeta. */
  prefix?: boolean;
  /** Mínimo del proveedor: se rellena congelando el final del tramo. */
  padToMs?: number;
  /** Sin el sonido de la referencia. */
  silent?: boolean;
  /** El desglose verificado de «desde cero»: sus franjas se suman a las vistas. */
  takes?: ReferenceTake[];
  captions?: CaptionDeps;
}

/** La referencia entera en la cuenta en uso: la subida de la tarjeta o, si se hizo en otra cuenta, una nueva del original. */
async function wholeReference(video: Video, store: ObjectStore | null, deps: GenDeps): Promise<string> {
  if (video.referenceMediaId && !(await referenceInAnotherAccount(video))) return video.referenceMediaId;
  if (!store || !video.referenceStorageKey) throw new HttpError(409, "Falta el original para llevar la referencia a la cuenta de Higgsfield en uso. Vuelve a subir la referencia.");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "referencia-cuenta-"));
  try {
    const source = path.join(dir, "source.mp4"), target = path.join(dir, "entera.mp4");
    await store.download(video.referenceStorageKey, source);
    await normalizeClip(source, target, video.segmentDurationMs!);
    return await ensureMedia(video.createdBy, { bytes: await fs.readFile(target), filename: `referencia-${video.id}-hasta-${video.segmentDurationMs}.mp4`, contentType: "video/mp4", type: "video" }, deps);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** El original guardado de otro vídeo con la misma referencia. */
async function originalOf(mediaId: string): Promise<string | null> {
  const v = schema.videos;
  const [row] = await getDb().select({ key: v.referenceStorageKey }).from(v)
    .where(and(eq(v.referenceMediaId, mediaId), isNotNull(v.referenceStorageKey))).orderBy(asc(v.id)).limit(1);
  return row?.key ?? null;
}

/**
 * El `media_id` en Higgsfield de la referencia (entera o un tramo) con sus rótulos difuminados. La referencia entera
 * sin rótulos ni cambio de cuenta se queda con la que se subió al crear la tarjeta (no se vuelve a subir).
 */
export async function referenceWithoutCaptions(video: Video, deps: GenDeps, options: CleanReferenceOptions = {}): Promise<string> {
  const store = options.captions?.store === undefined ? getObjectStore() : options.captions.store;
  const whole = !options.range && !options.prefix;
  // Una copia antigua puede no llevar el original: se usa el del vídeo del que salió (mismo medio, mismo archivo).
  if (!video.referenceStorageKey && video.referenceMediaId) video = { ...video, referenceStorageKey: await originalOf(video.referenceMediaId) };
  // Wan con la referencia entera: sus rótulos quemados se borran antes (`referencia-limpia.ts`), sin franjas.
  if (whole && !options.silent) {
    const { cleanReferenceForWan } = await import("./referencia-limpia");
    const clean = await cleanReferenceForWan(video, {
      store, higgsfield: deps.higgsfield,
      bands: () => referenceCaptionBands(video, null, { store, gateway: options.captions?.gateway }),
      account: async () => (await import("./medios-cuenta")).cleanAccountFor(video, { higgsfield: deps.higgsfield, reference: () => wholeReference(video, store, deps) }),
    }).catch((error: unknown) => {
      if (error instanceof HttpError && error.status === 409) throw error;
      console.warn(`[referencia-limpia] Vídeo ${video.id}: ${error instanceof Error ? error.message : error}; va la referencia tal cual.`);
      return null;
    });
    if (clean) return clean;
  }
  // Vídeos antiguos sin el original guardado: no hay de dónde tapar nada; va la subida de la tarjeta.
  if (whole && (!store || !video.referenceStorageKey) && video.referenceMediaId) return video.referenceMediaId;
  if (!store || !video.referenceStorageKey) throw new HttpError(409, "Falta el original para recortar la réplica. Vuelve a subir la referencia.");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "replica-parcial-"));
  try {
    const source = path.join(dir, "source.mp4");
    let downloaded = false;
    const download = async () => { if (!downloaded) { await store.download(video.referenceStorageKey!, source); downloaded = true; } };
    if (options.range) await download();
    // Orden de Emmanuel (10/12/2026): la referencia va a Higgsfield limpia, sin franjas difuminadas sobre sus rótulos
    // («quita esa banda que estás haciendo para tapar los textos»). Solo se recorta el tramo; no se mira ni se tapa nada.
    const bands: TextBand[] = [];
    if (whole) return await wholeReference(video, store, deps);
    await download();
    const target = path.join(dir, "prefix.mp4");
    if (options.range) await spliceVideoRanges(source, target, [options.range], { padToMs: options.padToMs, ...(bands.length ? { blurBands: bands } : {}), ...(options.silent ? { silent: true } : {}) });
    else await normalizeClip(source, target, video.segmentDurationMs!, bands.length ? { blurBands: bands } : {});
    return await ensureMedia(video.createdBy, { bytes: await fs.readFile(target), filename: `referencia-${video.id}-hasta-${video.segmentDurationMs}.mp4`, contentType: "video/mp4", type: "video" }, deps);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/**
 * El fotograma de la referencia que va a la imagen inicial, con los rótulos que se ven en `timeMs` difuminados (vídeo
 * 306: el rótulo seguía en la imagen inicial aunque el prompt pedía quitarlo, y luego Genjutsu lo arrastraba).
 */
export async function referenceFrameWithoutCaptions(video: Video, frame: { mime: string; data: Buffer }, timeMs = 0, captions: CaptionDeps = {}): Promise<{ mime: string; data: Buffer }> {
  // Orden de Emmanuel (10/12/2026): sin franjas difuminadas también en el fotograma de la referencia.
  void video; void timeMs; void captions;
  return frame;
}
