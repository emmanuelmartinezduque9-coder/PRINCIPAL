import { mercadoDe } from "@/lib/mercados";
import { NO_SONG } from "@/lib/sin-cancion";
import { porTomas } from "@/lib/video-por-tomas";
import { variantProductMap } from "@/server/variants";
import { selectConceptSnapshot } from "@/server/concept-library/selection";
import { referenceReady } from "./reference-state";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getObjectStore } from "@/lib/object-store";
import { accountKey, higgsfieldAccountFor } from "@/connectors/higgsfield/account";
import { ensureMedia } from "@/server/higgsfield";
import { normalizeClip } from "@/server/media/ffmpeg";
import { adaptationShotSource, selectAdaptationShotSnapshot, prepareAdaptationReference, saveAdaptationReference } from "./adaptation-reference";
import { adaptationSource, adaptationProvenance, operacionDeAdaptacion, resolveAdaptationProductPhotos } from "@/server/videos/adaptacion-cuentas";
import { captureBatchSignals, captureVideoSignals } from "@/server/videos/aprendizaje/senales";
import { pinterestView, type PinterestView } from "@/server/videos/pinterest";
import { checkReferences, listReferences, writeReferences } from "@/server/videos/referencias";
import { isSeedance, SEEDANCE_26, MUSE_VIDEO, SEEDANCE, generatesAudio, resolveVideoClipModel, translationOn, type ClipModel } from "@/lib/clip-models";
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { createVideoFromLink } from "@/server/agent";
import { linkStatesOf, type LinkState } from "@/server/agent-tasks";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { coverPhotoIds, listProductPhotos } from "@/server/photos";
import { listProductsFor, productDisplayName, productMarketsByIds } from "@/server/products";
import { accountFileName, editFileName, editViews, openEditStream, type EditView } from "@/server/videos/edits";
import { downloadableClipUrl, servableClipUrl } from "@/server/videos/clip";
import { bodiesOfVideos, checkVideoBodies, checkVideoBodyTrims, productBodyIds } from "@/server/videos/bodies";
import { costsOfVideo, type VideoCosts } from "@/server/videos/costs";
import { generationLock, generationView, pollVideoGenerations, type GenerationView } from "@/server/videos/generations";
import { analysisLock, type Analysis } from "@/server/videos/analysis";
import { checkKindInput, cleanNote, cleanProductNotes, isAvatarMode, type AvatarMode, type VideoKind } from "@/server/videos/brief";
import { songSummaries, type SongSummary } from "@/server/songs";
import { avatarSummaries, isChoosableAvatar } from "@/server/avatars";
import { placeFrameViews, type PlaceFrameView } from "@/server/videos/tramos";
import {
  audioColumns,
  canChooseSong,
  checkClipModel,
  checkEditReferenceUrl,
  checkSongChoice,
  checkVariantChoice,
  createVideo,
  DEFAULT_FRAME_COUNT,
  getVideoFor,
  isFrameCount,
  isClipResolution,
  MAX_FRAME_COUNT,
  insertVideo,
  productNotesOf,
  referenceOutdated,
  staleness,
  type Video,
} from "@/server/videos/videos";

/**
 * Lotes: muchos vídeos a la vez encima del flujo de cada vídeo. Un lote es solo una lista con
 * nombre; cada vídeo sigue siendo un vídeo normal (su producto, su acceso, su dinero). Lo ve quien
 * lo creó y el dueño (todos); otro colaborador recibe el mismo 404 que si no existiera. Dentro de
 * un lote, cada persona solo ve los vídeos de los productos que ve. Añadir vídeos: solo quien lo creó.
 */

export type Batch = typeof schema.batches.$inferSelect;

const MAX_NAME = 100;

const NOT_FOUND = "Lote no encontrado.";
const NOT_CREATOR = "Solo quien creó el lote puede añadirle vídeos.";
const ONLY_CREATOR = "Solo quien creó el lote puede cambiarlo.";
const VIDEO_NOT_IN_BATCH = "Vídeo no encontrado.";
const HAS_GENERATIONS = "Este vídeo ya tiene imágenes o clips: no se puede quitar.";
const NEED_AVATAR = "Elige un avatar, «Sin sustitución» o «No aparece nadie».";
const BAD_AVATAR = "Elige una foto con papel «Avatar» de este producto.";
const BAD_LIBRARY_AVATAR = "Elige un avatar de la biblioteca.";

const batches = schema.batches;
const videos = schema.videos;

/** Ids de los productos que ve `user`: el mismo ámbito que el resto de la aplicación. */
async function visibleProducts(user: AuthUser): Promise<Map<number, string>> {
  return new Map((await listProductsFor(user, "todos")).map((product) => [product.id, productDisplayName(product)]));
}

/**
 * Crea un lote vacío con nombre (1–100 caracteres; la pantalla pone uno automático si se deja
 * vacío) y «Desglosar al subir» (encendido si no se dice).
 */
export async function createBatch(user: AuthUser, name: string, options: { autoAnalyze?: unknown; frameCount?: unknown; dubDialogue?: unknown; autoConfirm?: unknown; budgetCredits?: unknown } = {}, db = getDb()): Promise<Batch> {
  const clean = typeof name === "string" ? name.trim() : "";
  if (!clean) throw new HttpError(400, "Escribe el nombre del lote.");
  if (clean.length > MAX_NAME) throw new HttpError(400, `El nombre no puede tener más de ${MAX_NAME} caracteres.`);
  if (options.autoAnalyze !== undefined && typeof options.autoAnalyze !== "boolean") throw new HttpError(400, "Valor no válido.");
  if (options.frameCount !== undefined && !isFrameCount(options.frameCount)) throw new HttpError(400, BAD_FRAME_COUNT);
  if (options.dubDialogue !== undefined && typeof options.dubDialogue !== "boolean") throw new HttpError(400, "Valor no válido.");
  checkBatchSettings(options);
  const [batch] = await db
    .insert(batches)
    .values({ name: clean, createdBy: user.id, autoAnalyze: options.autoAnalyze ?? true, frameCount: options.frameCount ?? DEFAULT_FRAME_COUNT, dubDialogue: options.dubDialogue === true, autoConfirm: options.autoConfirm as boolean | undefined, budgetCredits: options.budgetCredits as number | null | undefined })
    .returning();
  return batch;
}

/** Ajustes editables del lote, compartidos por web y Muse. */
function checkBatchSettings(input: { autoConfirm?: unknown; budgetCredits?: unknown }) {
  if (input.autoConfirm !== undefined && typeof input.autoConfirm !== "boolean") throw new HttpError(400, "autoConfirm debe ser booleano.");
  if (input.budgetCredits !== undefined && input.budgetCredits !== null && (!Number.isSafeInteger(input.budgetCredits) || (input.budgetCredits as number) < 0)) throw new HttpError(400, "Presupuesto no válido.");
}
export async function updateBatchSettings(user: AuthUser, batchId: number, input: { name?: unknown; autoAnalyze?: unknown; frameCount?: unknown; dubDialogue?: unknown; autoConfirm?: unknown; budgetCredits?: unknown }): Promise<Batch> {
  const batch = await ownBatch(user, batchId);
  checkBatchSettings(input);
  if (input.name !== undefined && (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > MAX_NAME)) throw new HttpError(400, "Nombre del lote no válido.");
  if (input.frameCount !== undefined && !isFrameCount(input.frameCount)) throw new HttpError(400, BAD_FRAME_COUNT);
  for (const key of ["autoAnalyze", "dubDialogue"] as const) if (input[key] !== undefined && typeof input[key] !== "boolean") throw new HttpError(400, "Valor no válido.");
  const changes = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as Partial<typeof batches.$inferInsert>;
  if (typeof changes.name === "string") changes.name = changes.name.trim();
  if (!Object.keys(changes).length) return batch;
  const [updated] = await getDb().update(batches).set(changes).where(eq(batches.id, batch.id)).returning();
  return updated;
}

/** Un lote de `user` (404 si no lo ve, 403 si lo ve pero no lo creó: el dueño en uno ajeno). */
async function ownBatch(user: AuthUser, batchId: number, message = ONLY_CREATOR): Promise<Batch> {
  const batch = await getBatchFor(user, batchId);
  if (batch.createdBy !== user.id) throw new HttpError(403, message);
  return batch;
}

/** Enciende o apaga «Desglosar al subir». Solo quien creó el lote. */
/** Borra un lote recién creado que se quedó sin vídeos (p. ej. «Testear producto» con el Mac desconectado). */
export async function discardEmptyBatch(batchId: number): Promise<void> {
  const [video] = await getDb().select({ id: schema.videos.id }).from(schema.videos).where(eq(schema.videos.batchId, batchId)).limit(1);
  if (!video) await getDb().delete(schema.batches).where(eq(schema.batches.id, batchId));
}

export async function setBatchAutoAnalyze(user: AuthUser, batchId: number, autoAnalyze: unknown): Promise<Batch> {
  const batch = await ownBatch(user, batchId);
  if (typeof autoAnalyze !== "boolean") throw new HttpError(400, "Valor no válido.");
  const [updated] = await getDb().update(batches).set({ autoAnalyze }).where(eq(batches.id, batch.id)).returning();
  return updated;
}

const BAD_FRAME_COUNT = `Elige entre 1 y ${MAX_FRAME_COUNT} imágenes por vídeo.`;

/** Imágenes por vídeo del lote (1–4; por defecto 1). Solo quien creó el lote. */
export async function setBatchFrameCount(user: AuthUser, batchId: number, frameCount: unknown): Promise<Batch> {
  const batch = await ownBatch(user, batchId);
  if (!isFrameCount(frameCount)) throw new HttpError(400, BAD_FRAME_COUNT);
  const [updated] = await getDb().update(batches).set({ frameCount }).where(eq(batches.id, batch.id)).returning();
  return updated;
}

/**
 * Guarda las «Indicaciones para los vídeos de {producto}» del lote (hasta 4.000 caracteres; vacío
 * las quita). Llegan al desglose de cada vídeo de ese producto en el lote, y cambiarlas deja sus
 * desgloses por repetir. Solo quien creó el lote y con un producto que ve.
 */
export async function setBatchProductNotes(user: AuthUser, batchId: number, productId: number, notes: unknown): Promise<string | null> {
  const batch = await ownBatch(user, batchId);
  const clean = cleanProductNotes(notes);
  // También comprueba que el producto es visible (404 «Producto no encontrado.» si no).
  await listProductPhotos(user, productId);
  const db = getDb();
  const where = and(eq(schema.batchProducts.batchId, batch.id), eq(schema.batchProducts.productId, productId));
  if (clean === null) {
    // Sin indicaciones: la fila sigue solo si guarda la «Edición de referencia» del grupo.
    await db.delete(schema.batchProducts).where(and(where, isNull(schema.batchProducts.editReferenceUrl), isNull(schema.batchProducts.clipModel)));
    await db.update(schema.batchProducts).set({ notes: null, updatedAt: new Date() }).where(where);
    return null;
  }
  await db
    .insert(schema.batchProducts)
    .values({ batchId: batch.id, productId, notes: clean })
    .onConflictDoUpdate({ target: [schema.batchProducts.batchId, schema.batchProducts.productId], set: { notes: clean, updatedAt: new Date() } });
  await captureBatchSignals(batchId);
  return clean;
}

/**
 * Guarda la «Edición de referencia» de un producto del lote (un enlace admitido; `null` o vacío la
 * quita) y la aplica a los vídeos de ese producto en el lote que no tienen una propia: los que no
 * tienen ninguna o tienen la que tenía el grupo hasta ahora. Un vídeo con su propio enlace no se
 * toca. Solo quien creó el lote y con un producto que ve.
 */
export async function setBatchProductEditReference(user: AuthUser, batchId: number, productId: number, url: unknown): Promise<string | null> {
  const batch = await ownBatch(user, batchId);
  const clean = checkEditReferenceUrl(url ?? null) ?? null;
  await listProductPhotos(user, productId);
  const table = schema.batchProducts;
  const where = and(eq(table.batchId, batch.id), eq(table.productId, productId));
  return getDb().transaction(async (tx) => {
    const [before] = await tx.select({ url: table.editReferenceUrl }).from(table).where(where).for("update");
    const previous = before?.url ?? null;
    if (clean === null) {
      await tx.delete(table).where(and(where, isNull(table.notes), isNull(table.clipModel)));
      await tx.update(table).set({ editReferenceUrl: null, updatedAt: new Date() }).where(where);
    } else {
      await tx
        .insert(table)
        .values({ batchId: batch.id, productId, editReferenceUrl: clean })
        .onConflictDoUpdate({ target: [table.batchId, table.productId], set: { editReferenceUrl: clean, updatedAt: new Date() } });
    }
    const inherits = previous === null ? isNull(videos.editReferenceUrl) : or(isNull(videos.editReferenceUrl), eq(videos.editReferenceUrl, previous));
    await tx
      .update(videos)
      .set({ editReferenceUrl: clean, updatedAt: new Date() })
      .where(and(eq(videos.batchId, batch.id), eq(videos.productId, productId), inherits));
    return clean;
  });
}

/**
 * Guarda cómo se genera la réplica en un producto del lote (`auto`, un modelo o `null`: sin elección
 * del grupo) y lo aplica, como la «Edición de referencia» del grupo, a los vídeos de ese producto en
 * el lote que no tienen uno propio: los que están en «Automático» o en el que tenía el grupo hasta
 * ahora. Un vídeo con su propio modelo no se toca, ni uno que ya tiene clip pedido (lo hecho no se
 * reinterpreta). Solo quien creó el lote y con un producto que ve.
 */
export async function setBatchProductClipModel(user: AuthUser, batchId: number, productId: number, value: unknown): Promise<string | null> {
  const batch = await ownBatch(user, batchId);
  const clean = value === null || value === undefined ? null : checkClipModel(value);
  await listProductPhotos(user, productId);
  const table = schema.batchProducts;
  const where = and(eq(table.batchId, batch.id), eq(table.productId, productId));
  return getDb().transaction(async (tx) => {
    if (clean === null) {
      await tx.delete(table).where(and(where, isNull(table.notes), isNull(table.editReferenceUrl)));
      await tx.update(table).set({ clipModel: null, updatedAt: new Date() }).where(where);
    } else {
      await tx
        .insert(table)
        .values({ batchId: batch.id, productId, clipModel: clean })
        .onConflictDoUpdate({ target: [table.batchId, table.productId], set: { clipModel: clean, updatedAt: new Date() } });
    }
    // Elección expresa del grupo: solo tarjetas sin modelo propio y sin trabajo de clip aceptado.
    // Nunca deducir "herencia" comparando valores iguales: una tarjeta pudo elegir ese modelo.
    if (clean !== null) {
      const videos = schema.videos;
      const generations = schema.generations;
      await tx.update(videos).set({ clipModel: clean, updatedAt: new Date() }).where(and(
        eq(videos.batchId, batch.id), eq(videos.productId, productId), eq(videos.kind, "adaptacion_concepto"), isNull(videos.clipModel),
        sql`not exists (select 1 from ${generations} where ${generations.videoId} = ${videos.id}
          and ${generations.kind} like 'clip%' and ${generations.status} in ('intent', 'submitting', 'submitted', 'unknown', 'done'))`,
      ));
    }
    return clean;
  });
}

const BUDGET_CONFIRMED = "El presupuesto de este lote ya está confirmado: crea otro lote para más vídeos.";

/** Con el presupuesto ya confirmado («Enviar lote»), el lote no admite vídeos nuevos: no tendrían precio previsto. */
function requireOpen(batch: Batch): void {
  if (batch.status !== "borrador" && batch.status !== "preguntas") throw new HttpError(409, BUDGET_CONFIRMED);
}

/** Un lote que `user` puede ver (suyo, o cualquiera si es el dueño). Si no: 404 «Lote no encontrado.». */
export async function getBatchFor(user: AuthUser, batchId: number): Promise<Batch> {
  if (!Number.isSafeInteger(batchId) || batchId <= 0) throw new HttpError(404, NOT_FOUND);
  const [batch] = await getDb().select().from(batches).where(eq(batches.id, batchId));
  if (!batch || (user.role !== "dueno" && batch.createdBy !== user.id)) throw new HttpError(404, NOT_FOUND);
  return batch;
}

export interface BatchSummary {
  id: number;
  name: string;
  createdAt: Date;
  createdBy: number;
  creatorName: string | null;
  mine: boolean;
  /** Vídeos que `user` ve dentro del lote. */
  videos: number;
  /** De esos, cuántos tienen ya un clip terminado. */
  done: number;
  /** De esos, cuántos están montados (vídeos terminados, listos para descargar). */
  edited: number;
  /** Portadas de sus productos (como mucho 4, en el orden de su primer vídeo): para la lista. */
  covers: number[];
}

/** Los lotes que ve `user` (los suyos; el dueño, todos), los más recientes primero, con sus cuentas. */
export async function listBatchesFor(user: AuthUser): Promise<BatchSummary[]> {
  const db = getDb();
  const rows = await db
    .select({ id: batches.id, name: batches.name, createdAt: batches.createdAt, createdBy: batches.createdBy, creatorName: schema.users.name })
    .from(batches)
    .leftJoin(schema.users, eq(schema.users.id, batches.createdBy))
    .where(user.role === "dueno" ? undefined : eq(batches.createdBy, user.id))
    .orderBy(desc(batches.createdAt), desc(batches.id));
  if (rows.length === 0) return [];

  const products = [...(await visibleProducts(user)).keys()];
  const inScope = and(inArray(videos.batchId, rows.map((row) => row.id)), inArray(videos.productId, products));
  const counts =
    products.length === 0
      ? []
      : await db.select({ batchId: videos.batchId, total: count() }).from(videos).where(inScope).groupBy(videos.batchId);
  // «Hecho» = tiene un clip que se puede descargar: la misma regla que `clipReady` (`downloadableClipUrl`).
  const clips =
    products.length === 0
      ? []
      : await db
          .select({ batchId: videos.batchId, videoId: videos.id, url: schema.generationResults.url })
          .from(schema.generationResults)
          .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
          .innerJoin(videos, eq(videos.id, schema.generations.videoId))
          .where(
            and(
              inScope,
              eq(schema.generations.kind, "clip"),
              eq(schema.generations.status, "done"),
              eq(schema.generationResults.ok, true),
            ),
          );
  const doneVideos = new Map<number, Set<number>>();
  for (const clip of clips) {
    if (clip.batchId === null || !servableClipUrl(clip.url)) continue;
    const set = doneVideos.get(clip.batchId) ?? new Set<number>();
    set.add(clip.videoId);
    doneVideos.set(clip.batchId, set);
  }
  const byBatch = new Map(counts.map((row) => [row.batchId, { total: row.total, done: doneVideos.get(row.batchId ?? 0)?.size ?? 0 }]));
  // Vídeos montados (al menos una versión en `edits`).
  const editedRows =
    products.length === 0
      ? []
      : await db
          .select({ batchId: videos.batchId, n: sql<number>`count(distinct ${videos.id})::int` })
          .from(videos)
          .innerJoin(schema.edits, eq(schema.edits.videoId, videos.id))
          .where(inScope)
          .groupBy(videos.batchId);
  const editedOf = new Map(editedRows.map((row) => [row.batchId, row.n]));
  // Los productos de cada lote, en el orden de su primer vídeo, y sus portadas.
  const pairs =
    products.length === 0
      ? []
      : await db
          .select({ batchId: videos.batchId, productId: videos.productId, first: sql<number>`min(${videos.id})` })
          .from(videos)
          .where(inScope)
          .groupBy(videos.batchId, videos.productId)
          .orderBy(sql`min(${videos.id})`);
  const covers = await coverPhotoIds(user, pairs.map((pair) => pair.productId));
  const coversOf = new Map<number, number[]>();
  for (const pair of pairs) {
    const cover = covers.get(pair.productId);
    if (pair.batchId === null || cover === undefined) continue;
    const list = coversOf.get(pair.batchId) ?? [];
    if (list.length < 4) list.push(cover);
    coversOf.set(pair.batchId, list);
  }
  return rows.map((row) => ({
    ...row,
    mine: row.createdBy === user.id,
    videos: byBatch.get(row.id)?.total ?? 0,
    done: byBatch.get(row.id)?.done ?? 0,
    edited: editedOf.get(row.id) ?? 0,
    covers: coversOf.get(row.id) ?? [],
  }));
}

/**
 * Crea un vídeo en el lote por el camino normal (`createVideo`: producto visible, «Vídeo N»), con
 * quién sale (un avatar, una foto con papel «avatar» de ese producto; «sin sustitución»; o
 * «nadie»), su tipo (con su adaptación si es «Adaptación de concepto»; con la duración del gancho y
 * sus cuerpos, de ese mismo producto, si es «Solo gancho») y sus cambios específicos opcionales. Solo quien creó el lote. Valores que no valen: 400.
 * Con `linkUrl`, la referencia del vídeo es ese enlace pegado y su descarga queda en la cola del
 * Mac de quien lo crea (`createVideoFromLink`): el enlace, su Higgsfield y su Mac se comprueban
 * antes de crear el vídeo, así que un enlace que no vale (400) o un Mac desconectado (409) no
 * dejan nada a medias.
 */
export async function addVideoToBatch(
  user: AuthUser,
  batchId: number,
  input: {
    productId: number;
    source?: unknown;
    environmentPhotoId?: unknown;
    frameCount?: unknown;
    clipResolution?: unknown;
    editMainText?: unknown;
    editCtaText?: unknown;
    conceptVersion?: unknown;
    conceptScope?: unknown;
    avatarPhotoId: number | null;
    /** Con `biblioteca`: el avatar de la biblioteca (no retirado). */
    avatarLibraryId?: unknown;
    avatarMode: unknown;
    /** Una variante de este producto o `null` / sin enviar (las fotos de siempre). */
    variantId?: unknown;
    kind?: unknown;
    adaptation?: unknown;
    hookSeconds?: unknown;
    bodyClipIds?: unknown;
  bodyClipTrims?: unknown;
    note?: unknown;
    linkUrl?: unknown;
    /** «Música»: una canción de la biblioteca o `null` / sin enviar («Audio original»). */
    songId?: unknown;
    /** «Referencia de edición»: un enlace admitido, o `null` / sin enviar. */
    editReferenceUrl?: unknown;
    /** Cómo se genera la réplica: `auto` (por defecto) o un modelo. */
    clipModel?: unknown;
    seedanceConfirmed?: unknown;
    /** «Traducción» (29/11/2026): `true` dobla el diálogo al idioma del producto desde el primer montaje; sin enviar, apagada. */
    dubDialogue?: unknown;
    /** País de la «Traducción» (`lib/mercados.ts`); sin enviar o `null`, el del producto. */
    targetCountry?: unknown;
    /** Referencias de imagen subidas a mano (`{ sha256, role }[]`, ya subidas con `/api/referencias`). */
    references?: unknown;
    /**
     * «Regenerar un vídeo»: un vídeo anterior de este producto (que quien pide ve) cuya referencia ya
     * preparada, fotogramas, audio y desglose se reutilizan. Se generan imagen, clip y montaje nuevos.
     */
    regenerateFrom?: unknown;
    adaptFrom?: unknown;
    adaptationTramos?: unknown;
    adaptationShots?: unknown;
    adaptationOperation?: unknown;
    adaptationSnapshotSha256?: unknown;
    preserveSourceSong?: unknown;
  },
): Promise<Video> {
  const batch = await ownBatch(user, batchId, NOT_CREATOR);
  requireOpen(batch);
  const concept = input.conceptVersion != null ? await selectConceptSnapshot(user, input.productId, input.conceptVersion, input.conceptScope) : null;
  if (!concept && input.conceptScope != null) throw new HttpError(400, "Elige una plantilla para ese alcance.");
  if (concept && (input.source != null || input.linkUrl != null || input.regenerateFrom != null || input.adaptFrom != null)) throw new HttpError(400, "Una plantilla no lleva otra referencia de vídeo.");
  if (concept && input.kind !== (concept.scope === "solo_gancho" ? "solo_gancho" : "adaptacion_concepto")) throw new HttpError(400, "El tipo no corresponde al alcance de la plantilla.");
  const scratch = input.source != null && typeof input.source === "object" && (input.source as { type?: unknown }).type === "scratch";
  if (input.source != null && !scratch) throw new HttpError(400, "Fuente no válida.");
  if (scratch && (input.kind !== "desde_cero" || input.linkUrl != null || input.regenerateFrom != null || input.adaptFrom != null || input.editReferenceUrl)) throw new HttpError(400, "Crear desde cero no lleva referencia.");
  if (scratch && (typeof input.adaptation !== "string" || !input.adaptation.trim())) throw new HttpError(400, "Escribe tu idea de principio a fin.");
  const adapting = input.adaptFrom !== undefined && input.adaptFrom !== null;
  if (!adapting && input.adaptationShots !== undefined) throw new HttpError(400, "Elige un vídeo de origen para seleccionar sus clips.");
  if (adapting && input.regenerateFrom != null) throw new HttpError(400, "Elige adaptar o regenerar.");
  if (input.adaptationShots !== undefined && input.adaptationTramos !== undefined) throw new HttpError(400, "Elige clips del montaje o tramos antiguos, no ambos.");
  const shotSnapshot = adapting && input.adaptationShots !== undefined ? await adaptationShotSource(user, input.adaptFrom as number) : null;
  const snapshot = adapting ? shotSnapshot
    ? selectAdaptationShotSnapshot(shotSnapshot, input.adaptationShots)
    : await adaptationSource(user, input.adaptFrom as number, input.adaptationTramos) : null;
  const completeSnapshot = shotSnapshot ?? (snapshot && input.adaptationTramos !== undefined ? await adaptationSource(user, input.adaptFrom as number) : snapshot);
  if (snapshot && input.adaptationSnapshotSha256 !== undefined && input.adaptationSnapshotSha256 !== completeSnapshot!.snapshotSha256) throw new HttpError(409, "El origen ha cambiado desde que lo elegiste. Vuelve a seleccionar su versión aprobada.");
  if (snapshot?.shots && snapshot.sourceVideo.productId === input.productId) throw new HttpError(400, "Elige un producto de destino de otra cuenta.");
  const selectedOnly = snapshot && completeSnapshot && snapshot.tramos.length !== completeSnapshot.tramos.length;
  const source = snapshot?.sourceVideo ?? (input.regenerateFrom === undefined || input.regenerateFrom === null ? null : await regenerationSource(user, input.productId, input.regenerateFrom));
  // Solo se trasladan los medios si la conexión de destino es distinta.
  const referenceMediaId = source && !snapshot?.shots ? await reusableReferenceMedia(user, source) : null;
  if (source && input.linkUrl != null) throw new HttpError(400, "Un vídeo que se regenera no lleva enlace.");

  const note = cleanNote(input.note);
  const editReferenceUrl = checkEditReferenceUrl(input.editReferenceUrl) ?? null;
  const [groupModel] = await getDb().select({ clipModel: schema.batchProducts.clipModel }).from(schema.batchProducts)
    .where(and(eq(schema.batchProducts.batchId, batch.id), eq(schema.batchProducts.productId, input.productId)));
  const clipModel = typeof input.kind === "string" && porTomas(input.kind) ? resolveVideoClipModel({ kind: input.kind, clipModel: input.clipModel == null ? null : checkClipModel(input.clipModel) }) : input.clipModel === undefined || input.clipModel === null
    ? concept ? MUSE_VIDEO : (snapshot || input.kind === "adaptacion_concepto") && groupModel?.clipModel != null ? checkClipModel(groupModel.clipModel) : null
    : checkClipModel(input.clipModel);
  if (concept && clipModel !== MUSE_VIDEO && !isSeedance(clipModel)) throw new HttpError(400, "Esta plantilla no tiene un vídeo de movimiento accesible: elige Muse Video 2.0. Genjutsu y Wan necesitan una referencia real.");
  if (selectedOnly && snapshot && clipModel != null && !["auto", MUSE_VIDEO, SEEDANCE_26, SEEDANCE].includes(clipModel)) throw new HttpError(409, "Para adaptar solo algunos tramos elige Muse Video 2.0. Este modelo usa el vídeo fuente entero y aún no hay un recorte seguro de su referencia, audio y montaje; no se enviarán tomas que no has elegido.");
  const references = await checkReferences(input.references);
  if (input.dubDialogue !== undefined && input.dubDialogue !== null && typeof input.dubDialogue !== "boolean") throw new HttpError(400, "Elige si se traduce el diálogo.");
  if (input.targetCountry != null && !mercadoDe(input.targetCountry)) throw new HttpError(400, "Ese país no está disponible.");
  const targetCountry = input.dubDialogue === false ? null : (input.targetCountry as string | null | undefined) ?? null;
  const { kind, adaptation, hookSeconds } = checkKindInput(concept?.scope === "completo" ? { ...input, adaptation: input.adaptation || "Adaptar el prompt literal seleccionado conservando su mecánica al producto, variante y mercado de destino." } : snapshot ? { ...input, kind: "adaptacion_concepto", adaptation: input.adaptation || input.note || "Adaptar la mecánica del vídeo de origen al producto, variante y mercado de destino." } : input);
  if (!isAvatarMode(input.avatarMode)) throw new HttpError(400, "Valor no válido.");
  const avatarMode = input.avatarMode;
  if (avatarMode !== "elegido" && input.avatarPhotoId !== null) {
    throw new HttpError(400, "Con «Sin sustitución» o «No aparece nadie» no se elige avatar.");
  }
  if (avatarMode === "elegido" && input.avatarPhotoId === null) throw new HttpError(400, NEED_AVATAR);
  const avatarLibraryId = input.avatarLibraryId ?? null;
  if (avatarMode === "biblioteca") {
    if (!(Number.isSafeInteger(avatarLibraryId) && (await isChoosableAvatar(avatarLibraryId as number)))) throw new HttpError(400, BAD_LIBRARY_AVATAR);
  } else if (avatarLibraryId !== null) {
    throw new HttpError(400, "Con ese modo no se elige un avatar de la biblioteca.");
  }

  // También comprueba que el producto es visible (404 «Producto no encontrado.» si no).
  const photos = await listProductPhotos(user, input.productId);
  if (input.avatarPhotoId !== null && !photos.some((photo) => photo.id === input.avatarPhotoId && photo.role === "avatar")) {
    throw new HttpError(400, BAD_AVATAR);
  }
  const environmentPhotoId = input.environmentPhotoId ?? null;
  if (environmentPhotoId !== null && (typeof environmentPhotoId !== "number" || !photos.some(p => p.id === environmentPhotoId && p.role === "entorno"))) {
    throw new HttpError(400, "Elige una foto de entorno del producto.");
  }
  if (input.frameCount != null && !isFrameCount(input.frameCount)) throw new HttpError(400, BAD_FRAME_COUNT);
  if (input.clipResolution !== undefined && !isClipResolution(input.clipResolution)) throw new HttpError(400, "Resolución no válida.");
  function caption(value: unknown) {
    if (value == null) return null;
    if (typeof value !== "string" || value.length > schema.MAX_EDIT_TEXT) throw new HttpError(400, "Rótulo no válido.");
    return value;
  }
  let bodyClipIds = input.bodyClipIds === undefined ? undefined : await checkVideoBodies(input.productId, input.bodyClipIds);
  if (snapshot && !snapshot.shots && snapshot.bodyClipIds.length > 0 && !bodyClipIds?.length) bodyClipIds = await productBodyIds(input.productId);
  const songId = (await checkSongChoice(input.songId == null && snapshot && input.preserveSourceSong === true ? snapshot.songId : input.songId)) ?? null;
  let variantId = input.variantId === undefined || input.variantId === null ? null : await checkVariantChoice(user, input.productId, input.variantId);
  // Una adaptación ya preparada conserva la selección congelada, sin reconstruir el montaje.
  const [savedAdaptation] = !snapshot && source?.adaptedFrom && input.kind === "adaptacion_concepto"
    ? await getDb().select().from(schema.videoAdaptationSources).where(eq(schema.videoAdaptationSources.videoId, source.id))
    : [];
  const selection = snapshot ?? savedAdaptation?.snapshot;
  const targetPhotos = selection ? await resolveAdaptationProductPhotos(user, input.productId, variantId) : null;
  if (targetPhotos) variantId = targetPhotos.variantId;
  const bodyClipTrims = await checkVideoBodyTrims(input.productId, bodyClipIds ?? [], input.bodyClipTrims ?? {});
  const adaptedFrom = selection ? adaptationProvenance(selection, operacionDeAdaptacion(
    { productId: selection.sourceVideo.productId, variantId: selection.sourceVariantId },
    { productId: input.productId, variantId, operation: input.adaptationOperation ?? savedAdaptation?.operation },
  ), targetPhotos!) : null;
  const extras = {
    environmentPhotoId,
    frameCount: input.frameCount ?? null,
    clipResolution: input.clipResolution,
    editMainText: caption(input.editMainText),
    editCtaText: caption(input.editCtaText),
    ...(adaptedFrom ? { adaptedFrom } : {}),
    ...(scratch || concept ? { referenceStatus: "not_required" } : {}),
    ...(concept ? { conceptSnapshot: concept, segmentDurationMs: concept.scope === "solo_gancho" ? (hookSeconds ?? (concept.template.family === "1,2,3" ? 6 : 4)) * 1000 : 15000 } : {}),
    bodyClipTrims,
    batchId: batch.id,
    note,
    avatarPhotoId: input.avatarPhotoId,
    avatarLibraryId: avatarLibraryId as number | null,
    avatarMode,
    variantId,
    kind: kind ?? "replicar",
    adaptation: adaptation ?? null,
    ...(hookSeconds === undefined ? concept?.scope === "solo_gancho" && concept.template.family === "1,2,3" ? { hookSeconds: 6 } : {} : { hookSeconds }),
    ...(bodyClipIds === undefined ? {} : { bodyClipIds }),
    // «Sin canción» solo existe en los vídeos por tomas; en los demás, el audio original.
    ...audioColumns(songId === NO_SONG && !porTomas(input.kind) ? null : songId),
    editReferenceUrl,
    targetCountry,
    ...(input.clipModel === SEEDANCE && input.seedanceConfirmed === true ? { seedanceConfirmed: true } : {}),
    ...(clipModel !== null || kind === "adaptacion_concepto" ? { clipModel } : {}),
    // `false` solo se guarda con un modelo con voz propia: ahí es una elección suya (por defecto sale traducido).
    ...(input.dubDialogue === true || (input.dubDialogue === false && generatesAudio(resolveVideoClipModel({ kind, clipModel, segmentDurationMs: null }))) ? { dubDialogue: input.dubDialogue } : {}),
  };
  // Los fondos y la operación no forman parte de analysisStaleness, pero sí afectan al prompt.
  const copyAnalysis = source && !snapshot && source.productId === input.productId && source.variantId === variantId && source.targetCountry === targetCountry
    && source.environmentPhotoId === environmentPhotoId
    && source.adaptedFrom?.operation === adaptedFrom?.operation
    && JSON.stringify(await listReferences(source.id)) === JSON.stringify(references);
  const preparedReference = snapshot?.shots ? await prepareAdaptationReference(user, snapshot) : null;
  let video = input.linkUrl == null ? await createVideo(user, input.productId, extras, selection && adaptedFrom ? async (tx, created) => {
    await tx.insert(schema.videoAdaptationSources).values({ videoId: created.id, sourceVideoId: selection.sourceVideo.id, operation: adaptedFrom.operation, snapshot: selection, snapshotSha256: selection.snapshotSha256 });
  } : undefined) : await createVideoFromLink(user, input.productId, input.linkUrl, extras);
  if (references.length > 0) await getDb().transaction((tx) => writeReferences(tx, video.id, references));
  if (preparedReference) video = await saveAdaptationReference(video.id, preparedReference);
  else if (source) video = await reuseReference(user, source, video, { copyAnalysis: !!copyAnalysis, referenceMediaId: referenceMediaId!, ...(selectedOnly && snapshot ? { selectedDurationMs: snapshot.tramos.reduce((total, tramo) => {
    const start = Number(tramo.scene?.startS);
    const end = Number(tramo.scene?.endS);
    const seconds = Number.isFinite(start) && Number.isFinite(end) && end > start ? end - start : Number(tramo.params.duration);
    return total + (Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0);
  }, 0) || source.segmentDurationMs! } : {}) });
  return video;
}

const NOT_REGENERABLE = "Ese vídeo no se puede regenerar: su referencia no está preparada.";

/**
 * El vídeo que se regenera: visible para quien pide y con la referencia preparada. Puede ser de otro
 * producto (orden del dueño, 14/12/2026): su referencia sirve para generar el vídeo con el producto de la
 * tarjeta; en ese caso su desglose no se copia (ver `copyAnalysis`).
 */
export async function regenerationSource(user: AuthUser, _productId: number | null, value: unknown): Promise<Video> {
  if (!Number.isSafeInteger(value) || (value as number) <= 0) throw new HttpError(400, "Elige el vídeo que quieres regenerar.");
  const source = await getVideoFor(user, value as number);
  if (source.referenceStatus !== "ready" || !source.referenceMediaId) throw new HttpError(400, NOT_REGENERABLE);
  return source;
}

/** El media_id pertenece a una conexión; se reutiliza también si ambos creadores comparten cuenta. */
async function reusableReferenceMedia(user: AuthUser, source: Video): Promise<string> {
  if (source.createdBy === user.id) return source.referenceMediaId!;
  const [origin, target] = await Promise.all([higgsfieldAccountFor(source.createdBy), higgsfieldAccountFor(user.id)]);
  if (accountKey(origin) === accountKey(target)) return source.referenceMediaId!;
  const store = getObjectStore();
  if (!store || !source.referenceStorageKey) throw new HttpError(409, "Falta el original para trasladar la referencia a tu cuenta.");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "adaptacion-referencia-"));
  try {
    const original = path.join(dir, "original.mp4");
    const normalized = path.join(dir, "referencia.mp4");
    await store.download(source.referenceStorageKey, original);
    await normalizeClip(original, normalized, source.segmentDurationMs!);
    return await ensureMedia(user.id, { bytes: await fs.readFile(normalized), filename: `referencia-${source.id}.mp4`, contentType: "video/mp4", type: "video" });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/**
 * «Regenerar»: el vídeo nuevo reutiliza la referencia ya preparada del anterior (el mismo recorte en
 * Higgsfield, sus fotogramas y su audio), sin volver a subirla ni a traerla. Si el desglose del
 * anterior sigue valiendo con lo que pide la tarjeta (mismo tipo, cambios, quién sale…), se copia
 * con sus prompts, sin cargo; si no, el lote lo vuelve a hacer. Nunca copia generaciones: imagen,
 * clip y montaje son nuevos.
 */
export async function reuseReference(user: AuthUser, source: Video, video: Video, options: { copyAnalysis?: boolean; referenceMediaId?: string; selectedDurationMs?: number } = {}): Promise<Video> {
  const db = getDb();
  const copied = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(schema.videos)
      .set({
        referenceStatus: "ready",
        referenceSource: source.referenceSource,
        referenceUrl: source.referenceUrl,
        referenceDurationMs: source.referenceDurationMs,
        referenceWidth: source.referenceWidth,
        referenceHeight: source.referenceHeight,
        referenceMediaId: options.referenceMediaId ?? source.referenceMediaId,
        referenceStorageKey: source.referenceStorageKey,
        segmentDurationMs: options.selectedDurationMs ?? source.segmentDurationMs,
        cutsMs: options.selectedDurationMs ? [] : source.cutsMs,
        updatedAt: new Date(),
      })
      .where(eq(schema.videos.id, video.id))
      .returning();
    await tx.execute(sql`insert into video_frames (video_id, index, time_ms, mime, size, data)
      select ${video.id}, index, time_ms, mime, size, data from video_frames where video_id = ${source.id}`);
    await tx.execute(sql`insert into video_reference_audio (video_id, mime, size, duration_ms, data)
      select ${video.id}, mime, size, duration_ms, data from video_reference_audio where video_id = ${source.id}`);
    return updated;
  });
  if (options.copyAnalysis === false) return copied;
  const [done] = await db
    .select()
    .from(schema.videoAnalyses)
    .where(and(eq(schema.videoAnalyses.videoId, source.id), eq(schema.videoAnalyses.status, "done")))
    .orderBy(desc(schema.videoAnalyses.version))
    .limit(1);
  if (!done || done.referenceMediaId !== source.referenceMediaId) return copied;
  if (staleness(done, { ...copied, productNotes: await productNotesOf(copied) }).staleReason !== null) return copied;
  return db.transaction(async (tx) => {
    await tx.insert(schema.videoAnalyses).values({
      videoId: copied.id,
      version: 1,
      status: "done",
      result: done.result,
      referenceMediaId: done.referenceMediaId,
      ruleVersions: done.ruleVersions,
      kind: done.kind,
      avatarMode: done.avatarMode,
      avatarPhotoId: done.avatarPhotoId,
      avatarLibraryId: done.avatarLibraryId,
      variantId: done.variantId,
      autoAvatarId: done.autoAvatarId,
      note: done.note,
      adaptation: done.adaptation,
      hookSeconds: done.hookSeconds,
      productNotes: done.productNotes,
      clipModel: done.clipModel,
      answers: done.answers,
      // Sin cargo: lo que costó ya cuenta en el original.
      spendEntryId: null,
      createdBy: user.id,
    });
    const [withPrompts] = await tx
      .update(schema.videos)
      .set({ imagePrompt: source.imagePrompt, videoPrompt: source.videoPrompt, frameUse: source.frameUse })
      .where(eq(schema.videos.id, copied.id))
      .returning();
    return withPrompts;
  });
}

export interface BatchRow {
  frameCount: number | null;
  clipResolution: string;
  audioMode: string;
  songId: number | null;
  avatarLibraryId: number | null;
  environmentPhotoId: number | null;
  dubDialogue: boolean;
  translationLanguage: string;
  id: number;
  title: string;
  productId: number;
  productName: string;
  /** «Cambios específicos». */
  note: string | null;
  /** La idea a adaptar («Adaptación de concepto» y «Desde cero»), tal cual la escribió en la tarjeta. */
  adaptation: string | null;
  /** «Referencia de edición»: el enlace cuyo montaje se quiere imitar, o `null`. */
  editReferenceUrl: string | null;
  /** Cómo se genera la réplica: la elección (`auto` o un modelo) y el modelo con el que sale. */
  clipModel: string | null;
  clipModelResolved: ClipModel;
  /** Fuera del envío automático del lote («Saltar»): se puede «Volver a incluir». */
  skipped: boolean;
  kind: VideoKind;
  /** Duración del gancho (solo cuenta con «Solo gancho»). */
  hookSeconds: number;
  /** Cuántos cuerpos lleva detrás del gancho (solo cuenta con «Solo gancho»). */
  bodies: number;
  /** «Adaptación de concepto» sin «Qué adaptación quieres» todavía: no se puede desglosar. */
  needsAdaptation: boolean;
  mine: boolean;
  ownerCanRedo: boolean;
  /** Hay un «Rehacer» o «Volver a generar» del dueño en marcha (aún sin su ronda nueva, p. ej. buscando en Pinterest). */
  redoPending: boolean;
  /** Qué se está rehaciendo ahora y en qué paso va (`null` sin corrección en marcha). */
  redo: import("@/lib/redo-progress").RedoProgress | null;
  createdAt: Date;
  updatedAt: Date;
  referenceUrl: string | null;
  referenceStorageKey: string | null;
  referenceStatus: string;
  referenceError: string | null;
  /** La referencia se preparó con otro tramo (cambió el gancho): hay que volver a subirla. */
  referenceOutdated: boolean;
  /** El enlace pegado que el Mac está trayendo, o el último que falló (como en la vista del vídeo). */
  link: LinkState | null;
  avatarPhotoId: number | null;
  avatarMode: AvatarMode;
  /** Con `biblioteca`, el avatar de la biblioteca (con su nombre). */
  libraryAvatar: { id: number; name: string } | null;
  /** Con `automatico` y el desglose hecho y vigente: el avatar que eligió; `null` si aún no hay o no encajó ninguno. */
  autoAvatar: { id: number; name: string } | null;
  /** La variante elegida, o `null` (las fotos de siempre). */
  variantId: number | null;
  /** Preguntas del último desglose hecho (avatar sin encontrar, variante dudosa). */
  questions: number;
  /** La canción elegida para el montaje, o `null` («Audio original»). */
  song: SongSummary | null;
  /** Quien mira puede cambiar la música (quien creó el vídeo o el dueño). */
  songEditable: boolean;
  /** El último desglose: su estado, su error y si ya no corresponde (otra referencia u otras indicaciones). */
  analysis: { status: string; error: string | null; stale: boolean; staleReason: "reference" | "brief" | null } | null;
  /** Los riesgos que encontró el último desglose, si está hecho (texto en pantalla, función inexistente…). */
  risks: Analysis["risks"];
  /** Sin ninguna generación todavía: se puede quitar del lote. */
  removable: boolean;
  frame: GenerationView;
  /** Las aperturas de los sitios extra de la referencia (regla del 24/11/2026, `tramos.ts`); vacío con uno solo. */
  places?: PlaceFrameView[];
  clip: GenerationView;
  costs: VideoCosts;
  /** Hay un clip que se puede descargar (el aprobado o el último terminado). */
  clipReady: boolean;
  /** El montaje en el Mac: en qué punto está, la última versión montada y si quien mira puede pedirlo. */
  edit: EditView;
  /** «Referencias de Pinterest» de la imagen inicial (`null`: sin desglose o con entorno puesto a mano). */
  pinterest: PinterestView | null;
}

/**
 * Un producto del lote: su portada, sus «Indicaciones», su «Edición de referencia» (la de los
 * vídeos del grupo sin una propia: `row.editReferenceUrl ?? group.editReferenceUrl`) y cuántos
 * vídeos suyos ve quien mira.
 */
export interface BatchGroup {
  productId: number;
  name: string;
  coverPhotoId: number | null;
  notes: string | null;
  editReferenceUrl: string | null;
  /** Cómo se genera la réplica en el grupo (pasa a sus vídeos sin una propia); `null`: sin elección. */
  clipModel: string | null;
  videos: number;
}

export interface BatchView {
  batch: { id: number; name: string; createdAt: Date; createdBy: number; mine: boolean; autoAnalyze: boolean; frameCount: number };
  /** Los productos del lote, en el orden de su primer vídeo. */
  groups: BatchGroup[];
  rows: BatchRow[];
}

/** El tablero del lote: una fila por vídeo que `user` ve, en el orden en que se añadieron. */
export async function batchView(user: AuthUser, batchId: number): Promise<BatchView> {
  const batch = await getBatchFor(user, batchId);
  const products = await visibleProducts(user);
  const db = getDb();
  const list = products.size === 0
    ? []
    : await db
        .select()
        .from(videos)
        .where(and(eq(videos.batchId, batch.id), inArray(videos.productId, [...products.keys()])))
        .orderBy(asc(videos.id));

  const analyses = schema.videoAnalyses;
  const latest =
    list.length === 0
      ? []
      : await db
          .selectDistinctOn([analyses.videoId], {
            videoId: analyses.videoId,
            status: analyses.status,
            error: analyses.error,
            referenceMediaId: analyses.referenceMediaId,
            kind: analyses.kind,
            avatarMode: analyses.avatarMode,
            avatarPhotoId: analyses.avatarPhotoId,
            avatarLibraryId: analyses.avatarLibraryId,
            variantId: analyses.variantId,
            autoAvatarId: analyses.autoAvatarId,
            questions: sql<number>`coalesce(jsonb_array_length(${analyses.result}->'questions'), 0)::int`,
            note: analyses.note,
            adaptation: analyses.adaptation,
            hookSeconds: analyses.hookSeconds,
            productNotes: analyses.productNotes,
            answers: analyses.answers,
            clipModel: analyses.clipModel,
            risks: sql<Analysis["risks"] | null>`${analyses.result}->'risks'`,
          })
          .from(analyses)
          .where(inArray(analyses.videoId, list.map((video) => video.id)))
          .orderBy(analyses.videoId, desc(analyses.version));
  const analysisOf = new Map(latest.map((row) => [row.videoId, row]));

  const groupIds = [...new Set(list.map((video) => video.productId))];
  const notes = await db
    .select({
      productId: schema.batchProducts.productId,
      notes: schema.batchProducts.notes,
      editReferenceUrl: schema.batchProducts.editReferenceUrl,
      clipModel: schema.batchProducts.clipModel,
    })
    .from(schema.batchProducts)
    .where(eq(schema.batchProducts.batchId, batch.id));
  const notesOf = new Map(notes.map((row) => [row.productId, row.notes]));
  const editReferenceOf = new Map(notes.map((row) => [row.productId, row.editReferenceUrl]));
  const clipModelOf = new Map(notes.map((row) => [row.productId, row.clipModel]));
  const covers = await coverPhotoIds(user, groupIds);
  const generated =
    list.length === 0
      ? []
      : await db
          .selectDistinct({ videoId: schema.generations.videoId })
          .from(schema.generations)
          .where(inArray(schema.generations.videoId, list.map((video) => video.id)));
  const withGenerations = new Set(generated.map((row) => row.videoId));
  const bodiesOf = await bodiesOfVideos(list);
  const links = await linkStatesOf(list.flatMap((video) => (video.linkTaskId === null ? [] : [video.linkTaskId])));
  const markets = await productMarketsByIds(list.map((video) => video.productId));
  const songsOf = await songSummaries(list.map((video) => video.songId));
  const avatarsOf = await avatarSummaries([...list.map((video) => video.avatarLibraryId), ...latest.map((row) => row.autoAvatarId)]);
  const named = (id: number | null) => {
    const found = id === null ? undefined : avatarsOf.get(id);
    return found ? { id: found.id, name: found.name } : null;
  };

  const clipUrls = new Map(await Promise.all(list.map(async (video) => [video.id, await downloadableClipUrl(video)] as const)));
  const editsOf = await editViews(user, list.map((video) => ({ ...video, clipReady: clipUrls.get(video.id) != null })));
  const rows = await Promise.all(
    list.map(async (video): Promise<BatchRow> => {
      const analysis = analysisOf.get(video.id);
      const fresh = analysis ? staleness(analysis, { ...video, productNotes: notesOf.get(video.productId) ?? null }) : null;
      const [frame, clip, costs, pinterest, places] = await Promise.all([
        generationView(video, "frame", user.id),
        generationView(video, "clip", user.id),
        costsOfVideo(video),
        video.environmentPhotoId === null ? pinterestView(video.id) : null,
        placeFrameViews(video, user.id),
      ]);
      const clipUrl = clipUrls.get(video.id) ?? null;
      return {
        frameCount: video.frameCount,
        clipResolution: video.clipResolution,
        audioMode: video.audioMode,
        songId: video.songId,
        avatarLibraryId: video.avatarLibraryId,
        environmentPhotoId: video.environmentPhotoId,
        id: video.id,
        title: video.title,
        productId: video.productId,
        productName: products.get(video.productId) ?? "",
        dubDialogue: translationOn(resolveVideoClipModel(video), video.dubDialogue),
        translationLanguage: mercadoDe(video.targetCountry)?.idioma ?? markets.get(video.productId)?.language ?? "",
        note: video.note,
        adaptation: video.adaptation,
        editReferenceUrl: video.editReferenceUrl,
        clipModel: video.clipModel,
        clipModelResolved: resolveVideoClipModel(video),
        skipped: video.autoSkipped,
        kind: video.kind as VideoKind,
        hookSeconds: video.hookSeconds,
        bodies: bodiesOf.get(video.id)?.length ?? 0,
        needsAdaptation: (video.kind === "adaptacion_concepto" || video.kind === "desde_cero") && !video.adaptation,
        mine: video.createdBy === user.id,
        ownerCanRedo: video.createdBy === user.id,
        redoPending: video.ownerRedo != null,
        redo: await (await import("@/server/videos/redo-progress")).redoProgressOf(video),
        createdAt: video.createdAt,
        updatedAt: video.updatedAt,
        referenceUrl: video.referenceUrl,
        referenceStorageKey: video.referenceStorageKey,
        referenceStatus: video.referenceStatus,
        referenceError: video.referenceError,
        referenceOutdated: referenceOutdated(video),
        link: video.linkTaskId === null ? null : (links.get(video.linkTaskId) ?? null),
        avatarPhotoId: video.avatarPhotoId,
        avatarMode: video.avatarMode as AvatarMode,
        libraryAvatar: video.avatarMode === "biblioteca" ? named(video.avatarLibraryId) : null,
        autoAvatar:
          video.avatarMode === "automatico" && analysis?.status === "done" && fresh?.stale === false ? named(analysis.autoAvatarId) : null,
        variantId: video.variantId,
        questions: analysis?.status === "done" ? analysis.questions : 0,
        song: video.songId === null ? null : (songsOf.get(video.songId) ?? null),
        songEditable: canChooseSong(user, video),
        analysis: analysis && fresh ? { status: analysis.status, error: analysis.error, ...fresh } : null,
        risks: analysis?.status === "done" ? (analysis.risks ?? []) : [],
        removable: !withGenerations.has(video.id),
        frame,
        places,
        clip,
        costs,
        clipReady: clipUrl !== null,
        edit: editsOf.get(video.id)!,
        pinterest,
      };
    }),
  );
  const groups = groupIds.map(
    (productId): BatchGroup => ({
      productId,
      name: products.get(productId) ?? "",
      coverPhotoId: covers.get(productId) ?? null,
      notes: notesOf.get(productId) ?? null,
      editReferenceUrl: editReferenceOf.get(productId) ?? null,
      clipModel: clipModelOf.get(productId) ?? null,
      videos: list.filter((video) => video.productId === productId).length,
    }),
  );
  return { batch: { ...batch, mine: batch.createdBy === user.id }, groups, rows };
}

/** Un vídeo de este lote que `user` puede cambiar: lote suyo (403 si no) y vídeo suyo dentro de él (404 si no). */
async function ownBatchVideo(user: AuthUser, batchId: number, videoId: number): Promise<{ batch: Batch; video: Video }> {
  const batch = await ownBatch(user, batchId);
  const video = await getVideoFor(user, videoId);
  if (video.batchId !== batch.id || video.createdBy !== user.id) throw new HttpError(404, VIDEO_NOT_IN_BATCH);
  return { batch, video };
}

/**
 * «Duplicar»: un vídeo nuevo en el mismo lote con lo mismo (producto, tipo, adaptación, gancho y
 * cuerpos, cambios, quién sale, entorno, resolución, música), en una sola transacción. Si la referencia ya está lista se
 * reutiliza tal cual (el mismo recorte en Higgsfield y una copia de sus fotogramas): no hay que
 * volver a subirla. Y como el duplicado es idéntico, para no gastar en Claude antes de que se edite:
 * - si el original tiene un desglose que vale (último hecho, de esta referencia y de estas
 *   indicaciones), se copia (resultado, prompts del vídeo y uso de la imagen; sin cargo, que ya
 *   está en el original). Si después se edita el duplicado, ese desglose deja de valer como siempre;
 * - si no lo tiene, el duplicado queda fuera del desglose automático (`skipAutoAnalysis`) hasta
 *   que se cambie o alguien pulse «Desglosar».
 * Sin referencia lista, el duplicado empieza sin referencia. Nunca copia generaciones.
 */
export async function duplicateBatchVideo(user: AuthUser, batchId: number, videoId: number): Promise<Video> {
  const { batch, video } = await ownBatchVideo(user, batchId, videoId);
  requireOpen(batch);
  const notes = await productNotesOf(video);
  const duplicated = await getDb().transaction((tx) => copyBatchVideo(tx, user, batch.id, video, video.variantId, notes));
  await captureVideoSignals(duplicated.id);
  return duplicated;
}

type BatchItem = { videoId: number; variantId: number | null };

/** El dueño también puede partir de un lote ajeno. La copia pertenece a quien la solicita. */
export async function duplicateBatch(user: AuthUser, batchId: number, input: { name: string; items: BatchItem[] }): Promise<Batch> {
  const { autoAnalyze, frameCount, dubDialogue } = await getBatchFor(user, batchId);
  if (!Array.isArray(input?.items) || !input.items.length) throw new HttpError(400, "Selecciona al menos un vídeo.");
  const { items } = input;
  for (const item of items) {
    if (!Number.isSafeInteger(item?.videoId) || item.videoId <= 0) throw new HttpError(400, "Vídeo no válido.");
    if (item.variantId !== null && (!Number.isSafeInteger(item.variantId) || item.variantId <= 0)) throw new HttpError(400, "Variante no válida.");
  }
  const visible = await visibleProducts(user);
  return getDb().transaction(async (tx) => {
    const sources = await tx.select().from(videos).where(and(eq(videos.batchId, batchId), inArray(videos.id, items.map(i => i.videoId))));
    const byId = new Map(sources.map(v => [v.id, v]));
    const productIds = [...new Set(sources.map(v => v.productId))];
    if (byId.size !== new Set(items.map(i => i.videoId)).size || productIds.some(id => !visible.has(id))) {
      throw new HttpError(404, VIDEO_NOT_IN_BATCH);
    }

    const productOf = await variantProductMap(productIds, tx);
    const batch = await createBatch(user, input.name, { autoAnalyze, frameCount, dubDialogue }, tx);
    const groups = schema.batchProducts;
    const settings = await tx.select().from(groups).where(and(eq(groups.batchId, batchId), inArray(groups.productId, productIds)));
    if (settings.length) {
      await tx.insert(groups).values(settings.map(({ productId, notes, clipModel, editReferenceUrl }) =>
        ({ batchId: batch.id, productId, notes, clipModel: clipModel === SEEDANCE ? MUSE_VIDEO : clipModel, editReferenceUrl })));
    }
    const notes = new Map(settings.map(group => [group.productId, group.notes]));
    // Orden estable para tomar los cerrojos de título de cada producto.
    const ordered = [...items].sort((a, b) => byId.get(a.videoId)!.productId - byId.get(b.videoId)!.productId);
    for (const { videoId, variantId } of ordered) {
      const video = byId.get(videoId)!;
      if (variantId !== null && productOf.get(variantId) !== video.productId) {
        throw new HttpError(400, "Elige una variante del producto del vídeo.");
      }
      await copyBatchVideo(tx, user, batch.id, video, variantId, notes.get(video.productId) ?? null);
    }
    return batch;
  });
}

export async function copyBatchVideo(
  tx: Parameters<typeof insertVideo>[0], user: AuthUser, batchId: number, video: Video, variantId: number | null, productNotes: string | null,
): Promise<Video> {
  const sameVariant = variantId === video.variantId;
  const ready = referenceReady(video);
  const [latest] = ready && sameVariant
    ? await tx
        .select()
        .from(schema.videoAnalyses)
        .where(and(eq(schema.videoAnalyses.videoId, video.id), eq(schema.videoAnalyses.status, "done")))
        .orderBy(desc(schema.videoAnalyses.version))
        .limit(1)
    : [];
  const valid = latest && staleness(latest, { ...video, productNotes }).staleReason === null ? latest : null;

  const copy = await insertVideo(tx, user, video.productId, {
    batchId,
    note: video.note,
    editReferenceUrl: video.editReferenceUrl,
    avatarPhotoId: video.avatarPhotoId,
    avatarLibraryId: video.avatarLibraryId,
    avatarMode: video.avatarMode,
    variantId,
    kind: video.kind,
    conceptSnapshot: video.conceptSnapshot,
    adaptation: video.adaptation,
    hookSeconds: video.hookSeconds,
    bodyClipIds: video.bodyClipIds,
    bodyClipTrims: video.bodyClipTrims,
    environmentPhotoId: video.environmentPhotoId,
    clipResolution: video.clipResolution,
    clipModel: !video.clipModel || video.clipModel === "auto" || video.clipModel === SEEDANCE ? MUSE_VIDEO : video.clipModel,
    songId: video.songId,
    audioMode: video.audioMode,
    dubDialogue: video.dubDialogue,
    targetCountry: video.targetCountry,
    ownerAnswers: video.ownerAnswers,
    ...(ready
      ? {
          referenceStatus: video.referenceStatus,
          referenceSource: video.referenceSource,
          referenceUrl: video.referenceUrl,
          referenceDurationMs: video.referenceDurationMs,
          referenceWidth: video.referenceWidth,
          referenceHeight: video.referenceHeight,
          referenceMediaId: video.referenceMediaId,
          // Sin el original, la copia no podía llevar su referencia a otra cuenta de Higgsfield (16/12/2026).
          referenceStorageKey: video.referenceStorageKey,
          segmentDurationMs: video.segmentDurationMs,
          cutsMs: video.cutsMs,
          skipAutoAnalysis: sameVariant && valid === null,
        }
      : {}),
    ...(valid ? { imagePrompt: video.imagePrompt, videoPrompt: video.videoPrompt, frameUse: video.frameUse } : {}),
  });
  // Las referencias subidas a mano viajan con el duplicado.
  await tx.execute(sql`insert into video_references (video_id, sha256, role, position)
    select ${copy.id}, sha256, role, position from video_references where video_id = ${video.id}`);
  if (ready) {
    await tx.execute(sql`insert into video_frames (video_id, index, time_ms, mime, size, data)
      select ${copy.id}, index, time_ms, mime, size, data from video_frames where video_id = ${video.id}`);
    // Y su audio («Audio original» en el montaje).
    await tx.execute(sql`insert into video_reference_audio (video_id, mime, size, duration_ms, data)
      select ${copy.id}, mime, size, duration_ms, data from video_reference_audio where video_id = ${video.id}`);
  }
  if (valid) {
    await tx.insert(schema.videoAnalyses).values({
      videoId: copy.id,
      version: 1,
      status: "done",
      result: valid.result,
      referenceMediaId: valid.referenceMediaId,
      ruleVersions: valid.ruleVersions,
      kind: valid.kind,
      avatarMode: valid.avatarMode,
      avatarPhotoId: valid.avatarPhotoId,
      avatarLibraryId: valid.avatarLibraryId,
      variantId: valid.variantId,
      autoAvatarId: valid.autoAvatarId,
      note: valid.note,
      adaptation: valid.adaptation,
      hookSeconds: valid.hookSeconds,
      productNotes: valid.productNotes,
      clipModel: valid.clipModel,
      answers: valid.answers,
      // Sin cargo: lo que costó ya cuenta en el original.
      spendEntryId: null,
      createdBy: user.id,
    });
  }
  return copy;
}

const ANALYSIS_RUNNING = "Este vídeo se está desglosando: espera a que termine para quitarlo.";

/**
 * «Quitar»: borra el vídeo del lote mientras no tenga ninguna generación (409 si la tiene: ya
 * hay créditos de por medio) ni un desglose en cola o en marcha (409). Sus desgloses se van con
 * él; su coste en Claude sigue en el libro de gasto.
 */
export async function removeBatchVideo(user: AuthUser, batchId: number, videoId: number): Promise<void> {
  const { video } = await ownBatchVideo(user, batchId, videoId);
  await getDb().transaction(async (tx) => {
    // El mismo cerrojo que apuntar una generación: o se apunta antes y aquí se ve, o se borra antes.
    await generationLock(tx, video.id);
    const [generation] = await tx
      .select({ id: schema.generations.id })
      .from(schema.generations)
      .where(eq(schema.generations.videoId, video.id))
      .limit(1);
    if (generation) throw new HttpError(409, HAS_GENERATIONS);
    // Y el de pedir un desglose: uno en cola o en marcha se está pagando.
    await tx.execute(analysisLock(video.id));
    const [running] = await tx
      .select({ id: schema.videoAnalyses.id })
      .from(schema.videoAnalyses)
      .where(and(eq(schema.videoAnalyses.videoId, video.id), inArray(schema.videoAnalyses.status, ["queued", "running"])))
      .limit(1);
    if (running) throw new HttpError(409, ANALYSIS_RUNNING);
    await tx.delete(videos).where(eq(videos.id, video.id));
  });
}

/**
 * Antes de enseñar el tablero, pregunta a Higgsfield por las generaciones enviadas de los vídeos
 * del lote que creó `user` (como en la pantalla de cada vídeo: como mucho una vez cada 8 s por
 * generación). De uno en uno.
 */
export async function pollBatchGenerations(user: AuthUser, batchId: number): Promise<void> {
  const batch = await getBatchFor(user, batchId);
  const pending = await getDb()
    .selectDistinct({ videoId: schema.generations.videoId })
    .from(schema.generations)
    .innerJoin(videos, eq(videos.id, schema.generations.videoId))
    .where(
      and(
        eq(videos.batchId, batch.id),
        eq(videos.createdBy, user.id),
        eq(schema.generations.status, "submitted"),
      ),
    );
  for (const { videoId } of pending) {
    try {
      await pollVideoGenerations(user, videoId);
    } catch (error) {
      // Un vídeo que ya no se ve (404) o un fallo de Higgsfield no impide enseñar el tablero.
      if (!(error instanceof HttpError)) console.error(`[lotes] No se pudo consultar el vídeo ${videoId}:`, error);
    }
  }
}

// ───────────────────────── Descargar los vídeos terminados ─────────────────────────

/** Un vídeo montado de un lote, listo para descargar o meter en un ZIP. */
export interface BatchEditFile {
  videoId: number;
  /** Número del vídeo en el lote (orden de creación, como el tablero). */
  number: number;
  productId: number;
  /** La cuenta o tienda (el nombre del producto). */
  account: string;
  /** «EisWerk - 03 - 2026-11-23.mp4». */
  fileName: string;
  version: number;
  size: number;
  /** La revisión automática lo dio por bueno (o no pasó por ella). Una persona puede bajarlo igual. */
  reviewOk: boolean;
  /** Para leerlo (no sale de la web). */
  edit: { id: number; size: number; storageKey: string | null; createdAt: Date };
}

/**
 * Los vídeos montados (la última versión de cada uno) de un lote que `user` ve, en el orden del
 * tablero; con `productId`, solo los de esa cuenta. Solo los productos que ve quien pregunta.
 */
export async function batchEditFiles(user: AuthUser, batchId: number, productId: number | null = null): Promise<BatchEditFile[]> {
  const batch = await getBatchFor(user, batchId);
  const products = new Map((await listProductsFor(user, "todos")).map((product) => [product.id, product.name]));
  const db = getDb();
  const all = await db.select({ id: videos.id, productId: videos.productId, review: videos.review }).from(videos).where(eq(videos.batchId, batch.id)).orderBy(asc(videos.id));
  // Todo vídeo montado se puede descargar, diga lo que diga la revisión automática: su nota se ve en la tarjeta y
  // decide la persona. Lotes 145 y 154 (16/12/2026): «4 de 4 terminados» y ningún botón para bajarlos.
  const numbered = all.map((video, i) => ({ ...video, number: i + 1 })).filter((video) => products.has(video.productId) && (productId === null || video.productId === productId));
  if (numbered.length === 0) return [];
  const latest = await db
    .selectDistinctOn([schema.edits.videoId], {
      videoId: schema.edits.videoId,
      id: schema.edits.id,
      version: schema.edits.version,
      size: schema.edits.size,
      storageKey: schema.edits.storageKey,
      createdAt: schema.edits.createdAt,
    })
    .from(schema.edits)
    .where(inArray(schema.edits.videoId, numbered.map((video) => video.id)))
    .orderBy(schema.edits.videoId, desc(schema.edits.version));
  const editOf = new Map(latest.map((edit) => [edit.videoId, edit]));
  return numbered.flatMap((video) => {
    const edit = editOf.get(video.id);
    if (!edit) return [];
    const account = products.get(video.productId)!;
    return [
      {
        videoId: video.id,
        number: video.number,
        productId: video.productId,
        account,
        fileName: editFileName(account, video.number, edit.createdAt),
        version: edit.version,
        size: edit.size,
        reviewOk: !video.review || video.review.status === "ok",
        edit: { id: edit.id, size: edit.size, storageKey: edit.storageKey, createdAt: edit.createdAt },
      },
    ];
  });
}

/**
 * El ZIP de los vídeos montados de un lote (o de una cuenta): sin comprimir, en flujo. Con todas
 * las cuentas, una carpeta por cuenta; con una, los vídeos sueltos. 404 si no hay ninguno.
 */
export async function batchEditsZip(user: AuthUser, batchId: number, productId: number | null): Promise<{ stream: ReadableStream<Uint8Array>; fileName: string; count: number }> {
  const files = await batchEditFiles(user, batchId, productId);
  if (files.length === 0) throw new HttpError(404, "Este lote aún no tiene vídeos montados.");
  const [batch] = await getDb().select({ name: schema.batches.name }).from(schema.batches).where(eq(schema.batches.id, batchId));
  const accounts = new Set(files.map((file) => file.productId));
  const folders = accounts.size > 1;
  const { zipStream } = await import("@/server/media/zip");
  const stream = zipStream(
    files.map((file) => ({
      name: folders ? `${accountFileName(file.account)}/${file.fileName}` : file.fileName,
      date: file.edit.createdAt,
      open: async () => openEditStream(file.edit) as unknown as AsyncIterable<Uint8Array>,
    })),
  );
  const base = accountFileName(productId !== null ? `${files[0].account} - ${batch?.name ?? "lote"}` : (batch?.name ?? "lote")).replace(/[·]/g, "-");
  return { stream, fileName: `${base}.zip`, count: files.length };
}
