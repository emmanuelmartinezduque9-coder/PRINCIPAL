import { porTomas } from "@/lib/video-por-tomas";
import { applyStoreIdentity, type StoreIdentity } from "./localization";
import { withoutAddresses } from "@/server/videos/prompt-check";
import { requirementTag } from "@/lib/avatar-choice";
import { batchPaused, ownerRedoPending } from "@/server/videos/batch-pause";
import { preferencesFor } from "@/server/videos/aprendizaje/preferencias";
import { styleTerms } from "@/lib/avatar-choice";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isOwnerText } from "@/lib/comprobacion";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { enqueueJob } from "@/jobs/boss";
import { JobPausedError, runStep, stepKey, StepFailedError, type JobContext } from "@/jobs/steps";
import { imagePart, textPart, type LlmContent } from "@/llm/content";
import { getGateway, NO_CREDIT, type LlmGateway } from "@/llm/gateway";
import { getObjectStore } from "@/lib/object-store";
import { getActiveUser, type AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { makeThumbnail } from "@/server/media/ffmpeg";
import type { PinCandidate, searchPins } from "@/server/pinterest-searches";
import { listProductPhotos, readProductPhoto } from "@/server/photos";
import { getVideoProduct } from "@/server/products";
import { getVariantFor, listVariants } from "@/server/variants";
import { MAX_VARIANT_REWRITES, variantMismatch } from "@/server/videos/variante-check";
import { loadRules, RULE_SLUGS } from "@/server/rules";
import { defaultVariant, type ManifestItem } from "@/server/videos/manifest";
import { sceneShowsPackaging } from "@/server/videos/packaging";
import { ownerEnvironmentParagraph, PHONE_LOOK, PLACE_IS_REFERENCE } from "@/server/videos/frame-manifest";

export { ownerEnvironmentParagraph, PHONE_LOOK, PLACE_IS_REFERENCE };
import { placeOf, tramoKind, tramosOf, type Tramo } from "@/server/videos/tramos";

/**
 * Referencias de Pinterest de la imagen inicial. Regla fija del dueño (23/11/2026, pedida tres
 * veces): **por defecto, siempre** se buscan fotos reales de Pinterest para cada imagen, también
 * al regenerar una rechazada; solo si el vídeo lleva una referencia de entorno puesta a mano no se
 * busca. Ver `reglas/referencias-pinterest.md` y `docs/decisiones-referencias-pinterest.md`.
 *
 * Al terminar un desglose se apunta una búsqueda (`video_pinterest_refs`, una por desglose) y se
 * encola `video.pinterest`:
 *  1. Claude lee el desglose (lugar, época, luz, estilo, acción) y escribe 2–3 consultas como las
 *     que el dueño usaba a mano (reglas `referencias-pinterest`).
 *  2. Se busca en Pinterest desde la nube; si Pinterest no deja, desde el Mac del dueño.
 *  3. Claude mira las candidatas con visión y elige las mejores (fotos reales de móvil, sin texto
 *     ni marcas de agua, con el sitio y la luz que pide la toma).
 *  4. Se descargan a tamaño original, se guardan una vez por huella en el almacén y quedan listas.
 * La imagen inicial no se pide sin ellas (`pinterestRefsForFrame`): van detrás de las demás
 * referencias, con su papel escrito en el prompt (`withPinterestRoles`).
 */

export const PINTEREST_JOB = "video.pinterest";
/** Cuántas fotos de Pinterest acompañan a cada imagen inicial. */
/**
 * UNA sola foto de referencia de entorno por imagen (orden de Emmanuel, 01/12/2026: «solo tendría que usar una
 * imagen de referencia»; con la segunda, de «realismo», las imágenes salían cada vez más falsas). La que suba él a
 * mano como «realismo» o «ambiente» sigue yendo, porque la ha elegido él.
 */
export const MAX_PINTEREST_REFS = 1;
/** Candidatas que mira Claude, como mucho. */
const MAX_CANDIDATES = 24;
/** Lado largo de las miniaturas que mira Claude y de las fotos que se guardan. */
const THUMB_SIDE = 474;
const STORED_SIDE = 2048;
/** Miniaturas que se preparan a la vez (cada una es un ffmpeg). */
const THUMB_PARALLEL = 4;
/** Intentos automáticos de una búsqueda que falló antes de pararse y decirlo. */
export const MAX_PINTEREST_ATTEMPTS = 3;
export const PINTEREST_RETRY_BACKOFF_MS = 30 * 60_000;
/** Una búsqueda en marcha sin novedades desde hace esto se vuelve a lanzar. */
const STALE_SEARCH_MS = 10 * 60_000;
/** Una búsqueda pendiente sin trabajo en la cola desde hace esto se vuelve a encolar. */
const REQUEUE_MS = 2 * 60_000;

/** Lo que dice la imagen mientras se buscan (la petición espera; el lote lo vuelve a intentar solo). */
export const PINTEREST_PENDING = "Buscando referencias de Pinterest para esta imagen; se pide en cuanto estén.";
const PINTEREST_FAILED = "No se encontraron referencias de Pinterest para esta imagen";

const runs = schema.videoPinterestRefs;
const images = schema.pinterestImages;
type Run = typeof runs.$inferSelect;

export interface PinterestScene {
  /** El sitio de la toma, en español («salón con decoración navideña»). */
  place: string;
  season: string | null;
  light: string;
  style: string;
  /** Lo que tiene que verse para que la acción quepa (congelador abierto, encimera libre…). */
  needs: string;
  queries: string[];
  /**
   * Una tienda o un lugar concreto que pide el dueño en la tarjeta, la nota o las indicaciones (dm,
   * Sephora, Lidl…), con su país. Entonces no se usa el banco: se buscan en Pinterest fotos reales
   * de su interior (orden del dueño, 24/11/2026).
   */
  namedPlace?: string | null;
  /**
   * La cadena que la foto tiene que mostrar (la del sitio pedido, o la que exige la escena: «Lidl o
   * Aldi» para un discount alemán), o null. La elección exige reconocerla (orden del dueño, 24/11/2026).
   */
  requiredChain?: string | null;
  /** Ninguna foto valió tras todos los intentos: se le pide al dueño que suba una (`foto-sitio.ts`). */
  needsOwnerPhoto?: boolean;
  /** Otras consultas para una segunda búsqueda si en la primera ninguna foto vale. */
  retryQueries?: string[];
}

export interface PinterestRef {
  sha256: string;
  query: string;
  pinId: string;
  sourceUrl: string;
  reason: string;
}

// ───────────────────────── Referencias manuales ─────────────────────────

/**
 * ¿El vídeo lleva una referencia de entorno puesta a mano? Entonces no se busca en Pinterest
 * (excepción del dueño). Mira el manifiesto, no solo la columna: una foto de entorno que ya no
 * existe con ese papel no cuenta.
 */
export function hasManualEnvironment(manifest: Pick<ManifestItem, "role">[]): boolean {
  return manifest.some((item) => item.role === "entorno");
}

// ───────────────────────── Prompt ─────────────────────────

const list = (tags: string[]) => (tags.length === 1 ? tags[0] : `${tags.slice(0, -1).join(", ")} and ${tags.at(-1)}`);

/**
 * El párrafo que da su papel a las fotos de Pinterest, con sus números reales (vista de la tarjeta y
 * comprobación en pantalla). UNA referencia principal de entorno por toma; las demás, solo textura
 * (auditoría del 29/11/2026: «the place IS the place in image 2 and image 5» mezclaba dos sitios).
 * La petición real no lo usa: `frame.ts` resuelve el prompt contra el manifiesto final
 * (`assembleFramePrompt`). Sin fotos de Pinterest en el manifiesto, el prompt tal cual.
 */
export function withPinterestRoles(prompt: string, manifest: ManifestItem[]): string {
  const owner = manifest.filter((item) => item.ownerSelected || item.role === "entorno");
  if (owner.length) return `${prompt.trimEnd()}\n\n${owner.map((item) => ownerEnvironmentParagraph(item.tag)).filter((paragraph) => !prompt.includes(paragraph)).join("\n\n")}`;
  const tags = manifest.filter((item) => item.source.kind === "pinterest").map((item) => item.tag);
  if (tags.length === 0) return prompt;
  const [main, ...texture] = tags;
  return `${prompt.trimEnd()}\n\n${PLACE_IS_REFERENCE(main)} ${PHONE_LOOK}\n\n${main} is a real everyday phone photo of this kind of place, chosen and approved by the owner as the main environment reference of this shot (from Pinterest). The background is REPLACED by that place: the walls, windows, furniture, materials, decoration and lived-in details of the new picture come from it, not from image 1, and the result must not look like the room of image 1. Its observed practical lighting is the authority for the light of the whole scene, with the natural look of a vertical phone photo. From image 1 keep ONLY the framing, camera distance, angle, pose, hands, the objects the action needs and the action itself, the person's identity only from the avatar reference and the product only from its own references. Do not copy any person, face, text, logo, watermark or screen content from that photo.${texture.length ? ` ${list(texture)} ${texture.length === 1 ? "is" : "are"} realism reference only for photographic texture: never the place, people, products or objects.` : ""}`;
}

// ───────────────────────── Guardar y leer fotos ─────────────────────────

const sha256 = (data: Buffer) => crypto.createHash("sha256").update(data).digest("hex");
const objectKeyOf = (hash: string) => `pinterest/${hash}.jpg`;

/** Guarda una foto (ya en JPEG) una sola vez por huella: en el almacén si lo hay; si no, en la base de datos. */
export async function storePinterestImage(data: Buffer, source: { url: string; pinId: string; width: number | null; height: number | null }): Promise<string> {
  const hash = sha256(data);
  const [existing] = await getDb().select({ sha256: images.sha256 }).from(images).where(eq(images.sha256, hash));
  if (existing) return hash;
  const store = getObjectStore();
  let objectKey: string | null = null;
  if (store) {
    objectKey = objectKeyOf(hash);
    await store.putBuffer(objectKey, data, { contentType: "image/jpeg", cacheControl: "private, max-age=31536000, immutable" });
  }
  await getDb()
    .insert(images)
    .values({
      sha256: hash,
      mime: "image/jpeg",
      bytes: data.length,
      width: source.width,
      height: source.height,
      objectKey,
      data: objectKey ? null : data,
      sourceUrl: source.url,
      pinId: source.pinId || null,
    })
    .onConflictDoNothing();
  return hash;
}

/** El contenido de una foto de Pinterest guardada. 404 si no existe. */
export async function readPinterestImage(hash: string): Promise<{ mime: string; data: Buffer }> {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new HttpError(404, "Foto no encontrada.");
  const [row] = await getDb().select().from(images).where(eq(images.sha256, hash));
  if (!row) throw new HttpError(404, "Foto no encontrada.");
  if (row.data) return { mime: row.mime, data: Buffer.from(row.data) };
  const store = getObjectStore();
  if (!store || !row.objectKey) throw new HttpError(404, "Foto no encontrada.");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pinterest-"));
  try {
    const file = path.join(dir, "foto.jpg");
    await store.download(row.objectKey, file);
    return { mime: row.mime, data: await fs.readFile(file) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Enlace para ver la foto en la web: firmado del almacén si está allí; si no, la ruta propia. */
export async function pinterestImageUrl(hash: string): Promise<string> {
  const [row] = await getDb().select({ objectKey: images.objectKey }).from(images).where(eq(images.sha256, hash));
  const store = getObjectStore();
  if (row?.objectKey && store) return store.signedUrl(row.objectKey);
  return `/api/pinterest/${hash}`;
}

// ───────────────────────── Estado por vídeo ─────────────────────────

/** Solo para pruebas: en vez de encolar la búsqueda, la resuelve al momento (o `null` para quitarlo). */
let instantForTests: ((run: Run) => Promise<void>) | null = null;
export function setPinterestForTests(resolve: ((run: Run) => Promise<void>) | null): void {
  instantForTests = resolve;
}

/** Solo para pruebas: deja lista la búsqueda con estas fotos ya guardadas. */
export async function markPinterestReadyForTests(runId: number, refs: PinterestRef[]): Promise<void> {
  await setRun(runId, { status: "ready", refs, error: null });
}

/** El último desglose hecho del vídeo (el que da el prompt de la imagen). */
async function latestDoneAnalysisId(videoId: number): Promise<number | null> {
  const [row] = await getDb()
    .select({ id: schema.videoAnalyses.id })
    .from(schema.videoAnalyses)
    .where(and(eq(schema.videoAnalyses.videoId, videoId), eq(schema.videoAnalyses.status, "done")))
    .orderBy(desc(schema.videoAnalyses.version))
    .limit(1);
  return row?.id ?? null;
}

async function runOf(videoId: number, analysisId: number, tramo = 0): Promise<Run | null> {
  const [row] = await getDb()
    .select()
    .from(runs)
    .where(and(eq(runs.videoId, videoId), eq(runs.analysisId, analysisId), eq(runs.tramo, tramo)));
  return row ?? null;
}

/** ¿La búsqueda terminó sin ninguna foto que valga y espera a que el dueño suba la suya? */
export function awaitsOwnerPhoto(run: Pick<Run, "status" | "scene" | "error">): boolean {
  if (run.status !== "failed") return false;
  return (run.scene as PinterestScene | null)?.needsOwnerPhoto === true || run.error?.startsWith(NO_VALID_PHOTO) === true;
}

/** Dónde se guarda la foto que sube (en `owner_answers`): la de la apertura vale también si el desglose se rehace. */
export const ownerPhotoKey = (run: Pick<Run, "tramo" | "analysisId">) => (run.tramo === 0 ? "sys:entorno:0" : `sys:entorno:${run.analysisId}:${run.tramo}`);

export async function enqueuePinterest(run: Pick<Run, "id" | "videoId">): Promise<void> {
  const [video] = await getDb()
    .select({ createdBy: schema.videos.createdBy, productId: schema.videos.productId, targetCountry: schema.videos.targetCountry })
    .from(schema.videos)
    .where(eq(schema.videos.id, run.videoId));
  if (!video) return;
  await enqueueJob(PINTEREST_JOB, { userId: video.createdBy, productId: video.productId }, { runId: run.id });
}

/**
 * Apunta (si no está) la búsqueda de Pinterest del vídeo para ese desglose y la encola. Con
 * `retry`, una búsqueda fallida vuelve a empezar tras el intervalo de espera.
 * Agotados los intentos iniciales, solo se permite un intento por intervalo. No hace nada si ya está
 * lista o en marcha. Nunca lanza por la cola: el seguimiento la vuelve a encolar.
 */
export async function ensurePinterestRun(videoId: number, analysisId: number, options: { retry?: boolean; tramo?: number } = {}): Promise<Run> {
  const tramo = options.tramo ?? 0;
  await getDb().insert(runs).values({ videoId, analysisId, tramo }).onConflictDoNothing();
  let run = (await runOf(videoId, analysisId, tramo))!;
  // Si espera la foto del dueño, no se busca más por detrás.
  if (run.status === "failed" && options.retry && !awaitsOwnerPhoto(run) && Date.now() - run.updatedAt.getTime() >= PINTEREST_RETRY_BACKOFF_MS) {
    [run] = await getDb()
      .update(runs)
      .set({ status: "pending", error: run.error, attempts: run.attempts, scene: null, queries: null, refs: null, updatedAt: new Date() })
      .where(and(eq(runs.id, run.id), eq(runs.status, "failed"), lt(runs.updatedAt, new Date(Date.now() - PINTEREST_RETRY_BACKOFF_MS))))
      .returning();
    run ??= (await runOf(videoId, analysisId, tramo))!;
  }
  if (run.status === "pending" && instantForTests) {
    await instantForTests(run);
    return (await runOf(videoId, analysisId, tramo))!;
  }
  if (run.status === "pending") {
    try {
      await enqueuePinterest(run);
    } catch (error) {
      console.error(`[pinterest] No se pudo encolar la búsqueda ${run.id}:`, error);
    }
  }
  return run;
}

/** Al terminar un desglose: si el vídeo no lleva entorno puesto a mano, se buscan sus referencias. */
export async function startPinterestAfterAnalysis(videoId: number, analysisId: number): Promise<void> {
  const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, videoId));
  if (!video) return;
  // Con varios sitios en la referencia (`tramos.ts`), cada sitio busca las suyas; la referencia de
  // entorno del dueño solo cubre los sitios de su tipo.
  const [analysis] = await getDb().select({ result: schema.videoAnalyses.result }).from(schema.videoAnalyses).where(eq(schema.videoAnalyses.id, analysisId));
  // Las tomas generadas aparte (réplica, adaptación o gancho con el resto generado): cada una busca su entorno real.
  if (!porTomas(video.kind)) {
    const { bodyScenesOf, pinterestTramoOf } = await import("@/server/videos/tomas");
    const scenes = bodyScenesOf((analysis?.result as Record<string, unknown> | null) ?? null)?.scenes ?? [];
    for (let i = 1; i <= scenes.length; i++) await ensurePinterestRun(videoId, analysisId, { tramo: pinterestTramoOf(video.kind, i) });
  }
  const tramos = await tramosOf(video, (analysis?.result as Record<string, unknown> | null) ?? null);
  if (tramos) {
    for (const tramo of tramos) {
      if (tramo.index > 0 && (tramo.shortPlaces?.length || video.tramoApprovals?.[`frame:${tramo.index}`])) continue;
      if (tramo.ownerEnvironment && (video.environmentPhotoId !== null || (tramo.index > 0 && (await manualReferences(videoId)).some((ref) => ref.role === "fondo")))) continue;
      await ensurePinterestRun(videoId, analysisId, { tramo: tramo.index });
    }
    return;
  }
  if (video.environmentPhotoId !== null) return;
  await ensurePinterestRun(videoId, analysisId);
}

/**
 * Las huellas de las fotos de Pinterest listas para la imagen inicial del vídeo (su último desglose
 * hecho), en orden. Vacío si aún no hay desglose o no están listas.
 */
export async function readyPinterestRefs(videoId: number, tramo = 0): Promise<string[]> {
  return (await readyPinterest(videoId, tramo)).refs;
}

/** Las fotos listas y si el producto no se ve en la toma (entonces no se adjuntan sus fotos). */
export async function readyPinterest(
  videoId: number,
  tramo = 0,
): Promise<{ refs: string[]; manualEnvironmentRefs: string[]; productHidden: boolean; packagingHidden: boolean; approvedMethod: boolean }> {
  const none = { refs: [], manualEnvironmentRefs: [], productHidden: false, packagingHidden: false, approvedMethod: false };
  const analysisId = await latestDoneAnalysisId(videoId);
  if (analysisId === null) return none;
  const run = await runOf(videoId, analysisId, tramo);
  if (run?.status !== "ready") return none;
  // Búsquedas hechas antes del 01/12/2026 guardaron dos fotos: solo va la primera (la sala), más lo subido a mano.
  const refs = ((run.refs as PinterestRef[] | null) ?? []).filter((ref, i) => i === 0 || ref.sourceUrl === "subida-a-mano").map((ref) => ref.sha256);
  const approvedMethod = run.framePrompt !== null;
  const scene = run.scene as { productHidden?: boolean; packagingHidden?: boolean } | null;
  return { refs, manualEnvironmentRefs: ((run.refs as PinterestRef[] | null) ?? []).slice(0, 1).filter((ref) => ref.sourceUrl === "subida-a-mano").map((ref) => ref.sha256), approvedMethod, productHidden: approvedMethod && scene?.productHidden === true, packagingHidden: approvedMethod && scene?.packagingHidden === true };
}

/**
 * Antes de pedir la imagen inicial (también al regenerar): sin entorno puesto a mano, tienen que
 * estar sus fotos de Pinterest. Si no están, se ponen en marcha y 409 (`PINTEREST_PENDING`: el
 * lote lo vuelve a intentar solo). Si fallaron todos los intentos, 409 con el motivo y se vuelve a
 * intentar con espera entre intentos (no se genera nunca sin ellas).
 */
export async function requirePinterestRefs(videoId: number, tramo = 0): Promise<void> {
  const analysisId = await latestDoneAnalysisId(videoId);
  if (analysisId === null) return; // Sin desglose ya lo para `requireAnalysisDone`.
  const run = await ensurePinterestRun(videoId, analysisId, { tramo });
  if (run.status === "ready" && Array.isArray(run.refs) && run.refs.length > 0) return;
  if (run.status === "pending" && run.error === NO_CREDIT) throw new HttpError(409, NO_CREDIT);
  if (awaitsOwnerPhoto(run)) throw new HttpError(409, `${PINTEREST_FAILED}: sube una foto del sitio y el vídeo sigue solo.`);
  if (run.status === "failed") {
    await ensurePinterestRun(videoId, analysisId, { retry: true, tramo });
    throw new HttpError(409, `${PINTEREST_FAILED}: ${run.error ?? "Pinterest no respondió"}. Se reintenta automáticamente, como máximo una vez cada 30 minutos.`);
  }
  throw new HttpError(409, PINTEREST_PENDING);
}

/** Lo que enseña la tarjeta del vídeo: «Referencias de Pinterest» con sus miniaturas. */
export interface PinterestView {
  status: Run["status"];
  error: string | null;
  scene: PinterestScene | null;
  refs: Array<PinterestRef & { url: string }>;
}

/**
 * ¿Claude vio un salón navideño con tele en el fotograma de la referencia o en la foto de la sala?
 * (regla de la tele encendida, 26/11/2026; `tele-navidad.ts`).
 */
export async function christmasTvSeen(videoId: number, tramo = 0): Promise<boolean> {
  const analysisId = await latestDoneAnalysisId(videoId);
  if (analysisId === null) return false;
  const run = await runOf(videoId, analysisId, tramo);
  return run?.status === "ready" && (run.scene as { christmasTv?: boolean } | null)?.christmasTv === true;
}

/** Identidad física pedida, sin cargar imágenes ni URLs de la vista. */
export async function storeIdentityForVideo(videoId: number): Promise<StoreIdentity> {
  const analysisId = await latestDoneAnalysisId(videoId);
  if (analysisId === null) return {};
  const [analysis] = await getDb().select({ result: schema.videoAnalyses.result }).from(schema.videoAnalyses).where(eq(schema.videoAnalyses.id, analysisId));
  const run = await runOf(videoId, analysisId);
  return { namedPlace: (run?.scene as PinterestScene | null)?.namedPlace, localization: (analysis?.result as { localization?: StoreIdentity["localization"] } | null)?.localization };
}

/** La búsqueda del último desglose hecho del vídeo, para la pantalla; `null` si no hay (o lleva entorno a mano). */
export async function pinterestView(videoId: number): Promise<PinterestView | null> {
  const analysisId = await latestDoneAnalysisId(videoId);
  if (analysisId === null) return null;
  const run = await runOf(videoId, analysisId);
  if (!run) return null;
  // Solo las que se adjuntan: la primera y lo subido a mano (búsquedas de antes del 01/12/2026 guardaron dos).
  const refs = ((run.refs as PinterestRef[] | null) ?? []).filter((ref, n) => n === 0 || ref.sourceUrl === "subida-a-mano");
  return {
    status: run.status,
    error: run.error,
    scene: (run.scene as PinterestScene | null) ?? null,
    refs: await Promise.all(refs.map(async (ref) => ({ ...ref, url: await pinterestImageUrl(ref.sha256) }))),
  };
}

/** Las búsquedas de varios vídeos a la vez (el tablero de un lote), por vídeo. */
export async function pinterestViews(videoIds: number[]): Promise<Map<number, PinterestView>> {
  const out = new Map<number, PinterestView>();
  for (const id of videoIds) {
    const view = await pinterestView(id);
    if (view) out.set(id, view);
  }
  return out;
}

// ───────────────────────── Claude: consultas y elección ─────────────────────────

const RULE_SLUG = "referencias-pinterest";

const sceneSchema: z.ZodType<PinterestScene> = z.object({
  place: z.string().min(1).describe("El tipo de sitio de la toma, en español y concreto (p. ej. «salón con decoración navideña», «cocina con isla»)."),
  season: z.string().nullable().describe("Época o temporada si cuenta (Navidad, verano…), o null."),
  light: z.string().min(1).describe("La luz del sitio (lámparas cálidas de tarde, luz de ventana de día…), en español."),
  style: z.string().min(1).describe("Estilo y nivel de la casa o tienda (casa alemana normal, habitada…), en español."),
  needs: z.string().min(1).describe("Lo que tiene que verse en la foto para que la acción de la toma quepa, en español."),
  queries: z
    .array(z.string().min(3).max(90))
    .min(2)
    .max(3)
    .describe("2–3 búsquedas para el buscador de Pinterest, de 3 a 7 palabras, como las del dueño: la primera en el idioma del mercado."),
  namedPlace: z
    .string()
    .nullable()
    .describe("La tienda o el lugar concreto que nombra el dueño (p. ej. «dm Drogeriemarkt, Alemania», «Sephora, Alemania», «Lidl, Alemania»), o null si no nombra ninguno."),
  requiredChain: z
    .string()
    .nullable()
    .optional()
    .describe("La cadena que tiene que reconocerse en la foto: la de namedPlace, o la que la escena exige (p. ej. «Lidl o Aldi» para un supermercado discount alemán); null si no hace falta ninguna."),
  retryQueries: z
    .array(z.string().min(3).max(90))
    .max(3)
    .optional()
    .describe("2–3 consultas distintas para una segunda búsqueda si ninguna foto vale: con cadena, el nombre de la cadena más la ciudad o el país en el idioma local («dm Drogerie Filiale innen», «Lidl Filiale Weihnachten», «dm Filiale Berlin»)."),
});

const pickSchema = z.object({
  picks: z
    .array(z.object({ n: z.number().int().min(1), reason: z.string().min(1).describe("Por qué vale, en español y en una frase.") }))
    // Tolera elecciones de más; ambos consumidores recortan al límite del dueño.
    .max(5)
    .describe("Las mejores, de mejor a peor; vacío si ninguna vale."),
  rejected: z.string().describe("En una frase, qué falla en las que no valen."),
});

const PLAN_INSTRUCTIONS = `Preparas la búsqueda en Pinterest de las fotos reales que acompañarán a la imagen inicial de un anuncio como referencia de realismo y de entorno (lugar, luz, decoración, aspecto de foto de móvil). Sigue la regla «Referencias de Pinterest»: decide en el orden producto → acción de la toma → espacio → cámara, y escribe consultas como las que el dueño usaba a mano para casos parecidos.

Mira el primer fotograma de la referencia (la composición que se conserva) y el desglose. Describe el sitio de la toma (place), la época (season, solo si cuenta: si la escena es navideña, Navidad), la luz, el estilo de la casa o tienda y lo que tiene que verse para que quepa la acción (needs).

Mira también las indicaciones del dueño (cambios de este vídeo, adaptación e indicaciones del lote): si nombran una tienda o un lugar concreto (una cadena como dm, Rossmann, Sephora, Lidl, Aldi, Action, MediaMarkt, Zara, IKEA, o un sitio con nombre propio), ponlo en namedPlace con su país (el del producto si no dice otro). Con namedPlace, las consultas buscan fotos reales del interior de ese sitio en ese país, con su nombre: p. ej. «dm Drogeriemarkt Filiale innen», «dm Deutschland Regal Innenansicht», «Sephora Deutschland store interior»; nada de tiendas genéricas. Si no nombran ninguno, namedPlace es null.

Después escribe 2 o 3 consultas para el buscador de Pinterest (queries): cortas (3–7 palabras), con el tipo de sitio, el punto de vista si importa (pov, Perspektive), la temporada solo si corresponde y palabras de foto cotidiana (gemütlich, Alltag, cozy, real). La primera, en el idioma del mercado del anuncio; otra puede ir en inglés. Filtros del dueño (24/11/2026): busca fotos reales hechas con iPhone, verticales y orgánicas, de usuario; cada consulta lleva una palabra de foto de móvil («iPhone Foto», «Handyfoto», «iphone photo», «pov», «real photo»). Nada de «interior design», «luxury», «showroom», «architecture», «render», «aesthetic», «professional», «studio», «stock», «wallpaper». Nada de marcas ajenas salvo una tienda que la toma pida.

En requiredChain pon la cadena que tiene que reconocerse en la foto: la de namedPlace o, si la escena exige un tipo de tienda de cadena (un supermercado discount alemán, una droguería), las cadenas reales de ese país que valen («Lidl o Aldi», «dm o Rossmann»); null para una casa o un sitio sin cadena. namedPlace es solo la tienda que el dueño escribe en sus indicaciones; una cadena que solo exige la escena va en requiredChain, con namedPlace null. Escribe también 2–3 retryQueries, distintas de las primeras, para una segunda búsqueda si ninguna foto vale: con cadena, su nombre más la ciudad o el país, en el idioma local («dm Drogerie Filiale innen», «Lidl Filiale Weihnachten», «dm Filiale Berlin», «Aldi Süd Filiale innen»).`;

const PICK_INSTRUCTIONS = `Eliges, entre fotos candidatas encontradas en Pinterest, las que servirán de referencia de realismo y de entorno para la imagen inicial de un anuncio (no aportan personas, producto ni encuadre: eso sale de otras referencias). Sigue la regla «Referencias de Pinterest».

Filtros del dueño (24/11/2026), los mismos que aplica él a mano: solo fotos de alta calidad y realistas hechas con iPhone, verticales y orgánicas (contenido de usuario). Cada candidata lleva sus medidas: prefiere las verticales de móvil (3:4, 9:16).

Vale una foto que:
- es una foto real hecha con móvil (o lo parece): casa o tienda habitada, objetos cotidianos, luz práctica del sitio, encuadre algo imperfecto, nítida y con buena resolución;
- es el mismo tipo de sitio que pide la toma y deja que la acción quepa (superficies, aparatos, altura y dirección de cámara compatibles con el primer fotograma de la referencia);
- respeta la época y la luz pedidas.

Rechaza la foto que: es cuadrada u horizontal; parece de cámara profesional, de estudio, de stock, de catálogo o de web oficial; está retocada o con filtros fuertes; es de baja resolución, borrosa o pixelada; tiene franjas, bordes o márgenes blancos o negros, o es un montaje de varias fotos; no es un lugar (producto, textura, collage, plano de detalle); es un render, una imagen hecha con IA, un showroom, un catálogo o una foto de interiorismo demasiado perfecta; lleva texto, rótulos, frases o marcas de agua encima; está dominada por una persona con la cara visible; es otro tipo de sitio; tiene una perspectiva imposible para el encuadre o se ve mal.

Cadena y país (orden del dueño, 24/11/2026): si se exige una cadena, solo vale una foto donde se reconozca esa cadena (su rótulo, su logo, sus colores o su mobiliario propio); si se ve otra cadena, una tienda sin rastro de la pedida o un rótulo ilegible, no vale. Además, todo lo que se vea (rótulos, carteles, precios, idioma) tiene que ser coherente con el país del anuncio: una tienda con rótulos de otro país o de una cadena que no existe allí no vale. No te quedes con «lo más cercano»: si ninguna cumple, no elijas ninguna y se buscará otra vez con otras consultas.

Elige como mucho ${MAX_PINTEREST_REFS}, de mejor a peor, por su número de candidata. Si ninguna vale, no elijas ninguna.`;

const localizationItems = (result: Record<string, unknown>) =>
  Array.isArray(result.localization)
    ? (result.localization as Array<Record<string, unknown>>).filter((item) => typeof item.original === "string" && typeof item.target === "string").map((item) => ({ kind: String(item.kind ?? "otro"), original: String(item.original), target: String(item.target) }))
    : [];

/** Los textos del desglose que describen la escena (sin los prompts largos). */
function analysisText(result: Record<string, unknown> | null, place: Tramo | null = null): string {
  if (!result) return "";
  const all = Array.isArray(result.shots) ? (result.shots as Array<Record<string, unknown>>) : [];
  // Con varios sitios, solo las tomas de este sitio y su sitio, su acción y sus objetos.
  const shots = place
    ? all.filter((shot) => Number(shot.endS) * 1000 > place.startMs + 1 && Number(shot.startS) * 1000 < place.endMs - 1)
    : all;
  if (place) {
    const header = [
      `Esta búsqueda es SOLO para este sitio de la referencia (de ${(place.startMs / 1000).toFixed(1)} s a ${(place.endMs / 1000).toFixed(1)} s): ${place.place}.`,
      `Acción en este sitio: ${place.action}.`,
      place.keepObjects.length > 0 ? `Objetos que exige la acción y tienen que estar en la foto: ${place.keepObjects.join(", ")}.` : "",
      "Busca el entorno de este sitio, localizado al país del producto; no el de otros sitios del vídeo.",
    ].filter(Boolean);
    return [...header, analysisText({ ...result, shots }, null)].join("\n");
  }
  const adaptation = Array.isArray(result.adaptation) ? (result.adaptation as Array<Record<string, unknown>>) : [];
  return [
    `Personas y estilo de referencia: ${JSON.stringify(result.people ?? result.personaRef ?? null)}`,
    typeof result.conceptLogic === "string" ? `Lógica del concepto: ${result.conceptLogic}` : "",
    ...shots.map((shot, i) => `Toma ${i + 1}: se ve ${String(shot.seen ?? "")}; acción: ${String(shot.action ?? "")}`),
    ...adaptation.slice(0, 6).map((row) => `Adaptación: ${String(row.original ?? "")} → ${String(row.equivalent ?? "")} (se conserva: ${String(row.kept ?? "")})`),
    // Localización al país del producto (regla del dueño, 24/11/2026): la tienda, el lugar y los carteles
    // que se buscan son los del país de destino (Target → Action, USA → Berlin), no los de la referencia.
    ...localizationItems(result).map((item) => `Localización al país del anuncio (${item.kind}): ${item.original} → ${item.target}`),
  ]
    .filter(Boolean)
    .join("\n");
}

async function fetchBytes(url: string): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Pinterest respondió ${response.status} al bajar la foto.`);
  return Buffer.from(await response.arrayBuffer());
}

/** Lo que se puede cambiar en las pruebas. */
export interface PinterestDeps {
  gateway?: LlmGateway;
  fetchImage?: (url: string) => Promise<Buffer>;
  /** Para buscar en Pinterest (las pruebas no salen a internet). */
  search?: typeof searchPins;
  now?: Date;
}

// ───────────────────────── Banco de referencias aprobadas ─────────────────────────

/**
 * Orden expresa del dueño (24/11/2026), que sustituye a la del 23/11: se acabó reutilizar el banco
 * de sus fotos elegidas a mano. Toda imagen inicial busca en Pinterest lo que pide la escena (el
 * desglose, la tienda, el tipo de producto, el país) con sus filtros: fotos reales de iPhone,
 * verticales y orgánicas; nada cuadrado, de cámara profesional, de estudio, de stock, render ni
 * retocado. El banco (`reference_bank`) solo es el respaldo si Pinterest no da nada válido, y se
 * apunta en el registro.
 */
export const BANK_ONLY = false;
/** Proporción mínima alto/ancho de una candidata (vertical de móvil; 3:4 es 1,33, 9:16 es 1,78). */
export const MIN_PORTRAIT_RATIO = 1.2;
/** Lado largo mínimo de la original (las de baja resolución no valen). */
export const MIN_LONG_SIDE = 1000;

/**
 * Filtro del dueño sobre lo que devuelve Pinterest: fuera las cuadradas, las horizontales y las de
 * baja resolución; primero las verticales de móvil. Sin medidas no se descarta (la visión decide),
 * pero va detrás.
 */
export function phoneShapedFirst<T extends { width: number | null; height: number | null }>(candidates: T[]): T[] {
  const known = (c: T) => c.width !== null && c.height !== null && c.width > 0;
  const ok = (c: T) => !known(c) || (c.height! / c.width! >= MIN_PORTRAIT_RATIO && Math.max(c.width!, c.height!) >= MIN_LONG_SIDE);
  return [...candidates.filter((c) => ok(c) && known(c)), ...candidates.filter((c) => ok(c) && !known(c))];
}
const BANK_THUMB_SIDE = 384;
const BANK_FILE = "reglas/banco-referencias.json";

interface BankSeed {
  code: string;
  sha256: string;
  bytes: number;
  accounts: string[];
  description: string;
}

/**
 * Siembra el banco con las referencias aprobadas del sistema anterior (`reglas/banco-referencias.json`;
 * los archivos ya están en el almacén, `pinterest/<sha256>.jpg`). No pisa nada: solo añade las que faltan.
 */
export async function seedReferenceBank(file: string = path.join(process.cwd(), BANK_FILE)): Promise<number> {
  let entries: BankSeed[];
  try {
    entries = JSON.parse(await fs.readFile(file, "utf8")) as BankSeed[];
  } catch {
    return 0;
  }
  let added = 0;
  for (const entry of entries) {
    if (!/^[0-9a-f]{64}$/.test(entry.sha256)) continue;
    await getDb()
      .insert(images)
      .values({ sha256: entry.sha256, mime: "image/jpeg", bytes: entry.bytes, objectKey: objectKeyOf(entry.sha256), sourceUrl: `banco:${entry.code}`, pinId: null })
      .onConflictDoNothing();
    const inserted = await getDb()
      .insert(schema.referenceBank)
      .values({ sha256: entry.sha256, code: entry.code, description: entry.description, accounts: entry.accounts, source: "aprobada_manual" })
      .onConflictDoNothing()
      .returning({ sha256: schema.referenceBank.sha256 });
    added += inserted.length;
  }
  return added;
}

/**
 * Las imágenes que el dueño aprueba alimentan el banco: si el vídeo llevaba una referencia de
 * entorno puesta a mano, esa foto pasa al banco de aprobadas (una vez por huella).
 */
export async function addApprovedToBank(user: AuthUser, videoId: number): Promise<void> {
  // Los fondos subidos a mano en la tarjeta o el vídeo (ya guardados por huella) entran tal cual.
  const manual = (await manualReferences(videoId)).filter((ref) => ref.role === "fondo" || ref.role === "ambiente");
  if (manual.length > 0) {
    const [owner] = await getDb()
      .select({ productId: schema.videos.productId, targetCountry: schema.videos.targetCountry })
      .from(schema.videos)
      .where(eq(schema.videos.id, videoId));
    const product = owner ? await getVideoProduct(user, owner) : null;
    for (const ref of manual) {
      await getDb()
        .insert(schema.referenceBank)
        .values({
          sha256: ref.sha256,
          code: `V${videoId}`,
          description: `${ref.role === "fondo" ? "Fondo" : "Ambiente"} que el dueño subió a mano en un vídeo${product ? ` de ${product.name}` : ""} y aprobó`,
          accounts: product ? [product.name.toUpperCase()] : [],
          source: "aprobada_en_lote",
        })
        .onConflictDoNothing();
    }
  }
  const [video] = await getDb()
    .select({ environmentPhotoId: schema.videos.environmentPhotoId, productId: schema.videos.productId, targetCountry: schema.videos.targetCountry })
    .from(schema.videos)
    .where(eq(schema.videos.id, videoId));
  if (!video || video.environmentPhotoId === null) return;
  const product = await getVideoProduct(user, video);
  const photo = await readProductPhoto(user, video.environmentPhotoId);
  const row = { photo: { id: video.environmentPhotoId, data: photo.data }, productName: product.name };
  let jpeg: Buffer;
  try {
    jpeg = await makeThumbnail(Buffer.from(row.photo.data), "image", STORED_SIDE);
  } catch {
    return;
  }
  const hash = await storePinterestImage(jpeg, { url: `foto:${row.photo.id}`, pinId: "", width: null, height: null });
  await getDb()
    .insert(schema.referenceBank)
    .values({
      sha256: hash,
      code: `V${videoId}`,
      description: `Referencia de entorno que el dueño puso a mano en un vídeo de ${row.productName} y aprobó`,
      accounts: [row.productName.toUpperCase()],
      source: "aprobada_en_lote",
    })
    .onConflictDoNothing();
}

/** La miniatura de una foto del banco (se hace y se guarda la primera vez). */
async function bankThumb(hash: string, cached: Buffer | null): Promise<Buffer | null> {
  if (cached) return Buffer.from(cached);
  try {
    const { data } = await readPinterestImage(hash);
    const thumb = await makeThumbnail(data, "image", BANK_THUMB_SIDE);
    await getDb().update(schema.referenceBank).set({ thumb }).where(eq(schema.referenceBank.sha256, hash));
    return thumb;
  } catch (error) {
    console.error(`[pinterest] No se pudo preparar la foto ${hash.slice(0, 12)} del banco:`, error);
    return null;
  }
}

const BANK_INSTRUCTIONS = `Eliges, del banco de referencias que el dueño ya eligió a mano y aprobó en lotes anteriores, las fotos que acompañarán a la imagen inicial de un anuncio como referencia de entorno y realismo (no aportan personas, producto ni encuadre: eso sale de otras referencias). Todas son válidas para él; tu trabajo es elegir la que mejor encaja con la escena.

El sitio tiene que encajar con el tipo de producto y su uso (un cepillo de pelo no va en un supermercado ni en un salón cualquiera: peluquería, tienda de belleza, baño o tocador). Elige por este orden: el mismo tipo de sitio que la toma y que la acción quepa (salón con sofá y árbol para una escena de sofá navideña; cocina para preparar; congelador para sacar algo del congelador; tienda para comprar); la época y la decoración (si la escena es navideña, una con decoración navideña clara); la luz y el momento del día del primer fotograma; el punto de vista (un POV desde el sofá si la toma lo es); y, a igualdad, una usada en la misma cuenta. Elige como mucho ${MAX_PINTEREST_REFS}, de mejor a peor, por su número: será el fondo EXACTO de la imagen (la sala que se reproduce entera), así que tiene que ser del mismo tipo de sitio y dejar sitio a la acción. Si de verdad ninguna es del mismo tipo de sitio, elige la más cercana y dilo en el motivo.`;

/** Elige del banco con visión y deja lista la búsqueda (sin bajar nada: las fotos ya están en el almacén). */
async function pickFromBank(
  run: Run,
  ctx: JobContext,
  gateway: LlmGateway,
  rules: Awaited<ReturnType<typeof loadRules>>,
  scene: PinterestScene,
  product: { name: string; countries: string[]; audience?: string | null; niche?: string | null; angle?: string | null },
  frameJpeg: Buffer | null,
): Promise<void> {
  // Referencias subidas a mano en la tarjeta o el vídeo (24/11/2026): un fondo a mano es la sala y
  // manda (no se elige del banco); un «ambiente» o «realismo» a mano ocupa el hueco de realismo.
  const manual = await manualReferences(run.videoId);
  const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, run.videoId));
  const [analysis] = await getDb().select({ result: schema.videoAnalyses.result }).from(schema.videoAnalyses).where(eq(schema.videoAnalyses.id, run.analysisId));
  const place = placeOf(analysis?.result as Record<string, unknown> | null, video.segmentDurationMs, run.tramo, video.kind);
  const manualRoom = (place === null ? run.tramo === 0 : place.ownerEnvironment) ? manual.find((ref) => ref.role === "fondo") : undefined;
  const manualRealism = manual.find((ref) => ref.role === "realismo" || ref.role === "ambiente");
  const userRef = (sha256: string, reason: string): PinterestRef => ({ sha256, query: "a mano", pinId: "a mano", sourceUrl: "subida-a-mano", reason });
  if (manualRoom) {
    const refs = [userRef(manualRoom.sha256, "Fondo subido a mano en la tarjeta: manda sobre el banco."), ...(manualRealism ? [userRef(manualRealism.sha256, "Subida a mano: realismo.")] : [])];
    await finishWithRefs(run, ctx, gateway, rules, refs, frameJpeg, product, scene, true);
    return;
  }
  const bank = await getDb().select().from(schema.referenceBank).where(eq(schema.referenceBank.active, true)).orderBy(schema.referenceBank.code);
  const shown: Array<{ row: (typeof bank)[number]; thumb: Buffer }> = [];
  for (let start = 0; start < bank.length; start += THUMB_PARALLEL) {
    const part = await Promise.all(bank.slice(start, start + THUMB_PARALLEL).map(async (row) => ({ row, thumb: await bankThumb(row.sha256, row.thumb) })));
    for (const item of part) if (item.thumb) shown.push({ row: item.row, thumb: item.thumb });
  }
  if (shown.length === 0) {
    await failRun(run, "El banco de referencias aprobadas está vacío", true);
    return;
  }
  const content: LlmContent = [
    textPart(
      [
        `Producto: ${product.name} (cuenta ${product.name.toUpperCase()}). Países: ${product.countries.join(", ")}.`,
        `Público: ${product.audience ?? ""}`,
        `Nicho: ${product.niche ?? ""}`,
        `Ángulo: ${product.angle ?? ""}`,
        `Sitio de la toma: ${scene.place}. Época: ${scene.season ?? "sin época concreta"}. Luz: ${scene.light}. Estilo: ${scene.style}.`,
        `Tiene que verse: ${scene.needs}.`,
      ].join("\n"),
    ),
    ...(frameJpeg ? [textPart("Primer fotograma de la referencia (composición que se conserva):"), imagePart(frameJpeg, "image/jpeg")] : []),
    ...shown.flatMap((item, i) => {
      const accounts = (item.row.accounts as string[]).join(", ") || "sin cuenta";
      return [textPart(`Referencia ${i + 1} (${item.row.code}, usada en ${accounts}): ${item.row.description}`), imagePart(item.thumb, "image/jpeg")];
    }),
  ];
  const picked = await runStep(ctx, stepKey(ctx, "banco", { runId: run.id, attempt: run.attempts }), async () => {
    const answer = await gateway.call({
      tier: "medium",
      stepKey: stepKey(ctx, "banco", { runId: run.id, attempt: run.attempts }),
      userId: ctx.userId,
      productId: ctx.productId,
      rules,
      instructions: BANK_INSTRUCTIONS,
      content,
      maxTokens: 3_000,
      schema: pickSchema,
    });
    return answer.data!;
  });
  const chosen = [...new Map(picked.picks.filter((p) => p.n >= 1 && p.n <= shown.length).map((p) => [p.n, p])).values()].slice(0, MAX_PINTEREST_REFS);
  if (chosen.length === 0) {
    await failRun(run, `No se eligió ninguna referencia del banco (${picked.rejected})`, true);
    return;
  }
  const fromBank: PinterestRef[] = chosen.map((pick) => {
    const { row } = shown[pick.n - 1];
    return { sha256: row.sha256, query: `banco ${row.code}`, pinId: row.code, sourceUrl: `banco:${row.code}`, reason: pick.reason };
  });
  const refs = manualRealism ? [fromBank[0], userRef(manualRealism.sha256, "Subida a mano: realismo.")] : fromBank;
  await finishWithRefs(run, ctx, gateway, rules, refs, frameJpeg, product, scene, false);
}

/** Las referencias subidas a mano del vídeo (tabla `video_references`), en orden. */
async function manualReferences(videoId: number): Promise<Array<{ sha256: string; role: string }>> {
  return getDb()
    .select({ sha256: schema.videoReferences.sha256, role: schema.videoReferences.role })
    .from(schema.videoReferences)
    .where(eq(schema.videoReferences.videoId, videoId))
    .orderBy(schema.videoReferences.position);
}

/** Escribe el prompt con la sala elegida (del banco o subida a mano) y deja lista la búsqueda. */
async function finishWithRefs(
  run: Run,
  ctx: JobContext,
  gateway: LlmGateway,
  rules: Awaited<ReturnType<typeof loadRules>>,
  refs: PinterestRef[],
  frameJpeg: Buffer | null,
  product: { name: string },
  scene: PinterestScene,
  userSelected: boolean,
  store: string | null = null,
): Promise<void> {
  const [owner] = await getDb().select({ kind: schema.videos.kind }).from(schema.videos).where(eq(schema.videos.id, run.videoId));
  // Los sitios extra y «Desde cero» (cada toma escribe su propio prompt) no reescriben el prompt con la sala.
  if (run.tramo > 0 || porTomas(owner?.kind)) {
    await setRun(run.id, { status: "ready", refs, error: null, framePrompt: null, basePromptSha: null });
    return;
  }
  const composed = await composeFramePrompt(run, ctx, gateway, rules, refs, frameJpeg, userSelected, store);
  if (!composed) return;
  const [current] = await getDb().select({ scene: runs.scene }).from(runs).where(eq(runs.id, run.id));
  await setRun(run.id, {
    status: "ready",
    refs,
    error: null,
    framePrompt: composed.prompt,
    basePromptSha: composed.baseSha,
    scene: {
      ...((current?.scene as object | null) ?? {}),
      productHidden: composed.productHidden,
      packagingHidden: composed.packagingHidden,
      effectVisible: composed.effectVisible,
      effectPrompt: composed.effectPrompt,
      christmasTv: composed.christmasTv,
    },
  });
  console.log(`[pinterest] Prompt con la sala del vídeo ${run.videoId}:\n${composed.prompt}`);
  console.log(
    `[pinterest] Vídeo ${run.videoId} (${product.name}): ${refs.length} referencia(s) (${refs.map((r) => (r.sourceUrl.startsWith("banco:") ? "banco" : r.sourceUrl === "subida-a-mano" ? "a mano" : "Pinterest")).join(", ")}) para «${scene.place}»: ${refs.map((r) => r.pinId).join(", ")} (${refs.map((r) => r.sha256).join(", ")})`,
  );
}

// ───────────────────────── Prompt con la sala (método aprobado) ─────────────────────────

/** Prefijo de las correcciones del dueño que la aplicación aplica sin gastar una regeneración. */
export const OWNER_CORRECTION_PREFIX = "Corrección automática: del dueño: ";

/** El texto del dueño en un motivo de rechazo: `null` si lo escribió el sistema. */
function ownerReasonOf(reason: string | null): string | null {
  if (!reason) return null;
  if (reason.startsWith(OWNER_CORRECTION_PREFIX)) return reason.slice(OWNER_CORRECTION_PREFIX.length);
  return reason.startsWith("Corrección automática:") ? null : reason;
}

/**
 * TODAS las correcciones del dueño a una fase del vídeo (`frame`, `frame:N` o `clip`), en el orden en que las dio
 * (orden de Emmanuel, 29/11/2026: «cada corrección sea una mejora y una mejora»): el intento nuevo las lleva todas,
 * no solo la última, y si dos se contradicen manda la última. Las del sistema no cuentan; una repetida seguida, una vez.
 */
export async function ownerCorrections(videoId: number, kind: string): Promise<string[]> {
  const rows = await getDb()
    .select({ reason: schema.generations.rejectReason })
    .from(schema.generations)
    .where(and(eq(schema.generations.videoId, videoId), eq(schema.generations.kind, kind)))
    .orderBy(asc(schema.generations.round), asc(schema.generations.id));
  const list: string[] = [];
  for (const { reason } of rows) {
    // Solo lo que escribió él: «Rehacer con las mismas indicaciones…» (un chat), «Higgsfield bloqueó…» o «Plan de la
    // tarjeta: …» (el sistema) no son correcciones suyas (`isOwnerText`).
    const own = ownerReasonOf(reason)?.trim();
    if (own && isOwnerText(own) && list.at(-1) !== own) list.push(own);
  }
  return list;
}

/**
 * El motivo del último intento si lo escribió el sistema y dice qué corregir (p. ej. «Higgsfield bloqueó el clip: la
 * imagen lleva un cuadro…», «Plan de la tarjeta: …»): el intento nuevo lo corrige, como antes. `null` si no.
 */
export async function lastSystemReason(videoId: number, kind: string): Promise<string | null> {
  const [last] = await getDb()
    .select({ reason: schema.generations.rejectReason })
    .from(schema.generations)
    .where(and(eq(schema.generations.videoId, videoId), eq(schema.generations.kind, kind)))
    .orderBy(desc(schema.generations.round), desc(schema.generations.id))
    .limit(1);
  const reason = ownerReasonOf(last?.reason ?? null)?.trim();
  if (!reason || isOwnerText(reason) || /^Rehacer (con las mismas indicaciones|tras )/.test(reason) || reason.includes("(no cuenta)")) return null;
  return reason;
}

/** El párrafo del prompt de Higgsfield con las correcciones acumuladas (una sola: la frase de siempre). */
export function correctionsPrompt(raw: string[], what: "image" | "clip"): string {
  const list = raw.map(withoutAddresses).filter(Boolean);
  if (!list.length) return "";
  if (list.length === 1) return `Owner correction for this new ${what}: ${list[0]}`;
  return `Owner corrections for this ${what}, in the order he gave them. Keep EVERY earlier correction applied in this new ${what}; if two contradict, the later one wins:\n${list.map((c, i) => `${i + 1}. ${c}`).join("\n")}`;
}

/** Las mismas correcciones para el escritor de prompts (Claude), en español. */
export function correctionsForWriter(list: string[]): string {
  if (!list.length) return "";
  if (list.length === 1) return `«${list[0]}»`;
  return `estas, en el orden en que las dio; todas siguen valiendo y, si dos se contradicen, manda la última: ${list.map((c, i) => `${i + 1}. «${c}»`).join(" ")}`;
}

/**
 * La variante elegida en la tarjeta del vídeo (nombre y fotos) o, sin elegir, la única que llevan la
 * imagen y el clip (`implicitVariant`, la primera del producto; vídeo 111, 29/11/2026): el escritor
 * nunca ve fotos de otras variantes. `null` si el producto no tiene variantes.
 */
async function videoVariant(videoId: number): Promise<{ id: number; name: string; articlePhotoIds: number[]; packagingPhotoId: number | null } | null> {
  const [video] = await getDb()
    .select({ productId: schema.videos.productId, variantId: schema.videos.variantId, createdBy: schema.videos.createdBy })
    .from(schema.videos)
    .where(eq(schema.videos.id, videoId));
  if (!video) return null;
  const user = await getActiveUser(video.createdBy);
  if (!user) return null;
  try {
    if (video.variantId !== null) return await getVariantFor(user, video.productId, video.variantId);
  } catch {
    // La elegida ya no existe: como `manifestRefsFor`, la implícita.
  }
  return defaultVariant(await listVariants(user, video.productId), await listProductPhotos(user, video.productId), null);
}

/**
 * Las fotos del producto que Claude mira al escribir el prompt (artículo, funcionamiento, caja), con
 * su marca de cita. Con variante, las de artículo y la caja son SOLO las de la variante, en su orden
 * (vídeo 71: con la variante azul, el escritor veía la foto rosa de siempre y describía la máquina rosa).
 */
async function productPhotosFor(
  videoId: number,
  variant: { name: string; articlePhotoIds: number[]; packagingPhotoId: number | null } | null = null,
): Promise<Array<{ tag: string; label: string; jpeg: Buffer }>> {
  const [video] = await getDb().select({ productId: schema.videos.productId }).from(schema.videos).where(eq(schema.videos.id, videoId));
  if (!video) return [];
  const all = await getDb()
    .select({ id: schema.productPhotos.id, role: schema.productPhotos.role, data: schema.productPhotos.data })
    .from(schema.productPhotos)
    .where(eq(schema.productPhotos.productId, video.productId))
    .orderBy(schema.productPhotos.id);
  type Photo = { role: string; data: Buffer | Uint8Array };
  const byId = new Map(all.map((row) => [row.id, row]));
  // Con variante, como `ofVariant` del manifiesto: sus fotos en su orden, con el papel del hueco que ocupan.
  const slot = (id: number, role: string): Photo[] => {
    const row = byId.get(id);
    return row ? [{ role, data: row.data }] : [];
  };
  const rows: Photo[] = variant
    ? [
        ...variant.articlePhotoIds.flatMap((id) => slot(id, "articulo")),
        ...all.filter((row) => row.role === "funcionamiento"),
        ...(variant.packagingPhotoId === null ? [] : slot(variant.packagingPhotoId, "embalaje")),
      ]
    : all.filter((row) => ["articulo", "funcionamiento", "embalaje"].includes(row.role));
  const of = variant ? ` de la variante «${variant.name}» (su color y su acabado son los que valen)` : "";
  const tags: Record<string, { tag: string; label: string }[]> = {
    articulo: [
      { tag: "{ARTICLE}", label: `el artículo del encargo${of} (forma, color y materiales exactos)` },
      { tag: "{ARTICLE2}", label: `otra vista del artículo del encargo${of}` },
    ],
    funcionamiento: [{ tag: "{EFFECT}", label: "el producto del encargo funcionando: su efecto exacto (forma, color, luz)" }],
    embalaje: [{ tag: "{PACKAGING}", label: `la caja del producto del encargo${of}` }],
  };
  const out: Array<{ tag: string; label: string; jpeg: Buffer }> = [];
  const used: Record<string, number> = {};
  for (const row of rows) {
    const slot = tags[row.role]?.[used[row.role] ?? 0];
    if (!slot) continue;
    used[row.role] = (used[row.role] ?? 0) + 1;
    try {
      out.push({ ...slot, jpeg: await makeThumbnail(Buffer.from(row.data), "image", 768) });
    } catch {
      // Una foto que no se puede leer no se enseña.
    }
  }
  return out;
}

/** La huella del prompt base: con variante, también su id (cambiar de variante invalida el prompt guardado). */
export function basePromptShaOf(imagePrompt: string, variantId: number | null): string {
  return crypto
    .createHash("sha256")
    .update(variantId === null ? imagePrompt : `${imagePrompt}\u0000variante:${variantId}`)
    .digest("hex");
}


/**
 * Método del sistema anterior, copiado tal cual (orden del dueño, 23/11/2026; ver
 * `reglas/imagen-nano-banana.md`, «Fondo con referencia»). Ocho párrafos: composición, identidad,
 * producto, entorno (la sala descrita elemento a elemento), luz + `LIGHTING_POLICY`, realismo,
 * negativos y formato. Los cuatro últimos textos fijos son literales de los prompts aprobados.
 */
export const LIGHTING_POLICY =
  "When a room, space or environment reference is supplied, its observed lighting is the primary authority for the entire scene, overriding conflicting lighting in composition, avatar, product or style references and generic lighting recipes. Match its light direction, sources, colour temperature, intensity, contrast, exposure and falloff across the person, skin, clothing, hands, product and packaging. Re-light inserted elements to that environment, including cast and contact shadows, occlusion, reflections and colour bounce; match perspective, scale, depth, sharpness and image texture. Preserve real differences between illuminated and shaded areas: coherent integration does not mean flat or evenly filled lighting. No pasted cutouts, halos, floating objects, isolated portrait lighting or independent exposure. If no environment reference is supplied, retain the scene-specific lighting described above.";
const realismParagraph = (tag: string) =>
  `${tag[0].toUpperCase()}${tag.slice(1)} is realism reference only for texture. The scene-specific light in the previous paragraph controls all lighting; do not import the style photograph lighting or setting. If an environment reference is supplied, this style reference supplies texture only and must not override that environment lighting. Everyday phone-video softness varies with subject distance, light and movement; do not give skin, fabric and background identical fine detail. Do not copy its person, pose, face, clothing, product, logos or overlays. Preserve the identity and action already specified. No artificial HDR or cosmetic skin smoothing.`;
export const NEGATIVE_PARAGRAPH =
  "NEGATIVE: no source captions, watermarks, interface, extra fingers, fused hands, floating objects, pasted edges, redesigned products, mixed identities, isolated portrait light or artificial background blur, no white or black bands, borders or empty strips at any edge.";
export const FORMAT_PARAGRAPH =
  "Vertical 9:16 mobile frame. No captions, subtitles, emojis, overlays, play controls or interface. Only authentic physical package or storefront print belongs in the scene.";
/** Marcas de los números de las dos fotos en el prompt guardado (se sustituyen al pedir la imagen). */
export const ROOM_TAG = "{ROOM}";
export const REALISM_TAG = "{REALISM}";

const oneParagraph = z
  .string()
  .min(40)
  .refine((text) => !/\n\s*\n/.test(text), "Un solo párrafo");
const composedSchema = z.object({
  productVisible: z.boolean().describe("Si el artículo o su efecto se ven en esta toma (false si aún está envuelto, tapado o fuera de plano)."),
  packagingVisible: z.boolean().describe("Si la caja o el envase del producto se ve en esta toma."),
  effectVisible: z.boolean().describe("Si en esta toma se ve el efecto del producto funcionando (proyección, luz, resultado) y hay foto de funcionamiento."),
  christmasTv: z
    .boolean()
    .optional()
    .describe("true si image 1 (el fotograma original) o la foto de la sala muestran un salón navideño (árbol, luces, adornos de Navidad) con una televisión."),
  effectPrompt: z
    .string()
    .nullable()
    .describe("Con effectVisible: el prompt corto, en inglés, del paso de edición del efecto (empieza por «Edit image 1.»); si no, null."),
  composition: oneParagraph.describe("Párrafo 1, en inglés."),
  identity: oneParagraph.describe("Párrafo 2, en inglés."),
  product: oneParagraph.describe("Párrafo 3, en inglés."),
  environment: oneParagraph.describe("Párrafo 4, en inglés: la sala de {ROOM} elemento a elemento con su posición."),
  lighting: oneParagraph.describe("Párrafo 5, en inglés: la luz que se ve en {ROOM} (sin la frase fija, la añade la aplicación)."),
});

const COMPOSE_INSTRUCTIONS = `Reescribes el prompt de la imagen inicial de un anuncio con el método aprobado de la regla «Imágenes con Nano Banana», sección «Fondo con referencia de salón o espacio» (sigue sus ejemplos aprobados A, C y D al pie de la letra en estructura y tono). Tienes: el prompt del desglose (acción, identidad, producto y cambios que se conservan), el fotograma original (image 1) y la foto de la sala elegida, que es el fondo EXACTO.

Escribe en inglés, en prosa corrida, cinco párrafos (cada uno de un solo bloque):
1. composition: «Use image 1 ONLY for the exact opening action and foreground arrangement: …» con punto de vista, manos, objeto, su tamaño en porcentaje del ancho del encuadre y el momento de la acción, tal como dice el prompt del desglose. Termina con «Replace all original … scenery with the exact … in image {ROOM}.» y nombra los muebles y objetos del fondo del original que NO pasan («Do not copy the source …»). Quita los rótulos del original.
2. identity: la identidad solo del avatar con su número, como en el desglose (manos, piel, ropa).
3. product: el producto como en el desglose (si aún no se ve, no se anticipa ni se añade la caja).
4. environment: «Reference image {ROOM} is the EXACT requested background, not an inspiration. Preserve its …» y entre 6 y 12 elementos que VES en esa foto, cada uno con su posición (LEFT, RIGHT, centre, foreground, background). Mete la cámara dentro de esa sala desde el punto de vista del fotograma original («Camera is … looking into this same room»), «Preserve recognizable architecture, furniture, ornaments and natural spatial depth.», «Do not add …» con lo que no debe aparecer, y «Never raise the camera just to fit the whole room.». Mantén la acción, las manos y el momento intactos.
5. lighting: «Match the actual … light in reference image {ROOM}» con las fuentes, direcciones y temperatura que se ven en esa foto, y cómo comparten esa luz las manos, la persona y el objeto (sombras de contacto). Sin la frase fija de luz: la añade la aplicación.

LA IMAGEN EMPIEZA IGUAL QUE EL FOTOGRAMA ORIGINAL (regla fija del dueño, 24/11/2026): copia la pose, la acción y el momento de image 1 (qué hace cada mano, dónde está cada persona, qué se ve en primer plano). Si en image 1 una mano agarra o sostiene un objeto, en la imagen esa mano agarra EL PRODUCTO DEL ENCARGO (o su caja, si eso es lo que se sostiene), nunca una mano vacía que agarra la nada: entonces productVisible es true y el párrafo product lo dice con su número. Si en image 1 se ve un escaparate o una estantería con cajas, se llena con las cajas del producto del encargo (image {PACKAGING}). El fondo encaja con el tipo de producto y su uso (un cepillo de pelo: peluquería, tienda de belleza, baño o tocador; un aparato de cocina: cocina; un regalo de Navidad: bajo el árbol), y si la toma es un regalo de Navidad, se entiende que lo es.

Primero decide productVisible (si el artículo o su efecto se ven en esta toma) y packagingVisible (si se ve la caja). Lo que no se ve no se adjunta, como en el método aprobado: no lo cites.

Cita cada imagen por su papel, literal y con llaves, nunca con un número: el fotograma original es image 1; la sala, image {ROOM}; el avatar, image {AVATAR}; la primera foto del artículo, image {ARTICLE} (la segunda, image {ARTICLE2}…); la foto del producto funcionando o de su efecto, image {EFFECT}; la caja, image {PACKAGING}; las referencias que el dueño subió a mano para la ropa u otra cosa, image {MANUAL1}, image {MANUAL2}… (con su papel: «Image {MANUAL1} is the user-selected outfit reference: …»). La aplicación pone los números reales. Si en la lista de adjuntos no hay foto de funcionamiento, no cites {EFFECT}.

EL PRODUCTO SIEMPRE ES EL DEL ENCARGO, y se nombra como en el método aprobado: nunca por su nombre de marca ni por el nombre o la marca del producto de image 1 (Higgsfield bloquea un nombre de marca como si fuera ajena). En el párrafo product escribe «Image {ARTICLE} is the exact selected product» (y si se ve la caja, «image {PACKAGING} is its exact retail packaging»), «Retain its geometry, markings, materials and realistic scale», descríbelo con palabras genéricas (p. ej. «the small black collar projector with a cylindrical module») y ordena sustituir el objeto de image 1 descrito también de forma genérica («the glowing collar gadget of image 1 is replaced by the exact selected product of image {ARTICLE}»). Si hay foto de funcionamiento, «image {EFFECT} shows the exact selected product working: its exact effect». La marca propia solo aparece como marca física impresa en el producto o en su caja. De image 1 solo se conservan la posición, el tamaño en el encuadre, la orientación y cómo se usa o se sujeta; nunca su forma, su color ni su efecto («never the one in image 1»). No escribas «same as image 1» ni «as the … in image 1» para el aspecto del producto o de su efecto. Si el producto produce un efecto (una proyección, una luz, un resultado) y hay foto de funcionamiento, el efecto de image 1 se BORRA entero y se dibuja el de image {EFFECT}: escribe «Erase the projected effect of image 1 completely; it must not survive in shape, outline or texture. Draw instead the exact effect of image {EFFECT}» y describe su forma con detalle, mirando image {EFFECT} (p. ej. «two butterfly wings on each side: a large rounded forewing above and a smaller rounded hindwing below, scalloped edges, translucent pink fading to lilac, a network of thin white veins radiating from the body, small sparkles»), con su tamaño y posición respecto al sujeto tal como en image {EFFECT}, y añade «not feathers, not angel wings, not dragon wings, no pointed feather tips». Para el efecto no cites image 1 ni su tamaño, y no nombres la forma del efecto original más que para borrarlo.

Los demás objetos del fotograma que sostiene o toca la persona y que NO son el producto (envoltorio de regalo, papel, ropa, correa) se conservan tal cual salvo que el dueño haya pedido cambiarlos: aunque el prompt del desglose proponga cambiar el papel o el envoltorio, no lo cambies.

En lighting, además de la luz de la sala, di cómo se vuelve a iluminar el sujeto (manos, brazos, persona, objeto) con esa misma luz: dirección, exposición, color, contraste, el lado en sombra, sombras de contacto y rebote de color, y que no conserva la luz de image 1. Nada de aspecto de recorte pegado.

Decide también effectVisible: si en esta toma se ve el efecto del producto funcionando (una proyección, una luz, un resultado) y en los adjuntos hay foto de funcionamiento. Entonces escribe effectPrompt: el prompt corto de un segundo paso de edición, sobre la imagen ya generada (image 1) con la foto del producto funcionando (image 2), que cambia SOLO el efecto. En inglés, así (adaptándolo a lo que ves): «Edit image 1. Change only the [efecto, p. ej. two glowing light projections on the ground on each side of the dog]; keep everything else in image 1 exactly as it is: the same [lugar, luz, personas, manos, objetos], framing and camera. The [efecto] in image 1 may have the wrong shape. Erase it completely and draw instead the exact [efecto] of image 2: [forma, estructura, colores y detalles que ves en la foto de funcionamiento]. [Dónde empieza y cómo se apoya en la escena, en perspectiva, y el tinte de luz que deja cerca.] Not [formas incorrectas, p. ej. feathers, angel wings, dragon wings]. Do not copy the [sujeto], the floor or the background of image 2: from image 2 take only the shape, colours, details and glow of the effect. Vertical 9:16 phone photo, no text, no captions, no watermark.» Sin nombres de marca. Si no se ve el efecto, effectVisible false y effectPrompt null.

PERSONAS Y ROPA (orden de Emmanuel, 28/11/2026): la complexión, edad, estilo y ropa encajan con el público, nicho y ángulo del producto y con la referencia. Si muestra deportistas con ropa técnica de ciclismo, gimnasio o running, conserva personas en forma y esa ropa técnica; nunca las sustituyas por ropa de casa ni por personas que no conecten con ese público. Lo que pida la tarjeta manda.
INDICACIONES DEL DUEÑO (orden de Emmanuel, 28/11/2026): los «Cambios pedidos para este vídeo» y las indicaciones del producto son órdenes y MANDAN sobre cualquier otra regla de esta imagen (salvo inventar caras): se aplican siempre y tienen que verse en la imagen, también si piden algo que no está en image 1 (p. ej. una tele con una película de Navidad: se añade en un sitio creíble del fondo). FONDO: nunca el mismo que image 1; paredes, muebles y decoración distintos, localizados al país y del mismo tipo de sitio, salvo que la sala sea la imagen del dueño.
TELE EN UN SALÓN NAVIDEÑO (regla del dueño, 26/11/2026): decide christmasTv (true si image 1 o la foto de la sala muestran un salón o dormitorio navideño con una televisión, aunque el prompt del desglose no la nombre, y SIEMPRE que las indicaciones del dueño pidan una tele o una película de Navidad). Películas de Navidad más conocidas en Alemania para la pantalla: «Kevin – Allein zu Haus» (Home Alone), «Der Grinch», «Drei Haselnüsse für Aschenbrödel», «Der kleine Lord». Si en la escena hay una televisión, en environment va ENCENDIDA, nunca apagada ni negra, con una película de Navidad reconocible en la pantalla (Home Alone / «Kevin – Allein zu Haus» o The Grinch), y en lighting su luz fría azulada cae suave sobre la sala y las personas. Si la sala es la imagen del dueño y su pantalla ya muestra algo, se queda lo suyo.

No uses palabras de la lista negra de la regla. Nada de títulos en mayúsculas.`;

/**
 * Escribe el prompt de la imagen con la sala elegida (método aprobado): Claude mira la sala y el
 * fotograma original y escribe los párrafos 1–5; el código pone los fijos. `null` si no se pudo
 * (la búsqueda queda para reintentarse).
 */
async function composeFramePrompt(
  run: Run,
  ctx: JobContext,
  gateway: LlmGateway,
  rules: Awaited<ReturnType<typeof loadRules>>,
  refs: PinterestRef[],
  frameJpeg: Buffer | null,
  userSelected = false,
  store: string | null = null,
): Promise<{
  prompt: string;
  baseSha: string;
  productHidden: boolean;
  packagingHidden: boolean;
  effectVisible: boolean;
  effectPrompt: string | null;
  christmasTv: boolean;
} | null> {
  const [video] = await getDb()
    .select({ imagePrompt: schema.videos.imagePrompt, segmentDurationMs: schema.videos.segmentDurationMs, targetCountry: schema.videos.targetCountry })
    .from(schema.videos)
    .where(eq(schema.videos.id, run.videoId));
  const base = video?.imagePrompt ?? null;
  if (!base) {
    await failRun(run, "El vídeo aún no tiene prompt de imagen");
    return null;
  }
  const room = await makeThumbnail((await readPinterestImage(refs[0].sha256)).data, "image", 1024);
  const owner = await getActiveUser(ctx.userId);
  if (!owner || ctx.productId === null) throw new StepFailedError("No se puede leer el producto del vídeo.");
  const product = await getVideoProduct(owner, { productId: ctx.productId, targetCountry: video?.targetCountry ?? null });
  const [personAnalysis] = await getDb().select({ result: schema.videoAnalyses.result }).from(schema.videoAnalyses).where(eq(schema.videoAnalyses.id, run.analysisId));
  const people = personAnalysis?.result as Record<string, unknown> | null;
  const isSong = product.kind === "cancion";
  const variant = isSong ? null : await videoVariant(run.videoId);
  const productPhotos = isSong ? [] : await productPhotosFor(run.videoId, variant);
  const extras = (await manualReferences(run.videoId)).filter((ref) => ref.role === "ropa" || ref.role === "otro");
  const extraParts: Array<ReturnType<typeof textPart>> = [];
  for (const [i, ref] of extras.entries()) {
    try {
      const jpeg = await makeThumbnail((await readPinterestImage(ref.sha256)).data, "image", 768);
      const label = ref.role === "ropa" ? "la ropa que debe llevar la persona (subida a mano)" : "otra referencia subida a mano por el dueño (úsala por lo que muestra)";
      extraParts.push(textPart(`image {MANUAL${i + 1}} — ${label}:`), imagePart(jpeg, "image/jpeg"));
    } catch {
      // Una referencia que no se puede leer no se enseña.
    }
  }
  const correction = correctionsForWriter(await ownerCorrections(run.videoId, tramoKind("frame", run.tramo)));
  const content: LlmContent = [
    textPart(`Público: ${product.audience ?? ""}\nNicho: ${product.niche ?? ""}\nÁngulo: ${product.angle ?? ""}`),
    textPart(`Personas y estilo de referencia: ${JSON.stringify(people?.people ?? people?.personaRef ?? null)}`),
    textPart(`Prompt del desglose (lo que se conserva: acción, identidad, producto):\n${base}`),
    ...(isSong ? [textPart("Este vídeo vende una canción personalizada: no hay artículo físico, caja ni efecto del producto. Conserva los objetos de la escena de reacción, sin añadir un producto o envase. Devuelve productVisible=false, packagingVisible=false y effectVisible=false; el párrafo product describe la escena sin sustitución de objetos. La canción se incorpora después en el montaje.")] : []),
    ...(correction
      ? [textPart(`CORRECCIONES DEL DUEÑO al rechazar las imágenes anteriores de este vídeo: ${correction}. Mandan sobre el prompt del desglose: aplícalas de forma visible en los párrafos que toque.`)]
      : []),
    ...(variant
      ? [
          textPart(
            `El vídeo usa la variante «${variant.name}» del producto. Describe el color, el acabado y la forma del producto SOLO mirando image {ARTICLE} (la foto de esta variante), nunca el producto de siempre ni otra variante.`,
          ),
        ]
      : []),
    ...productPhotos.flatMap((photo) => [textPart(`image ${photo.tag} — ${photo.label}:`), imagePart(photo.jpeg, "image/jpeg")]),
    ...(frameJpeg ? [textPart("image 1 — fotograma original (composición):"), imagePart(frameJpeg, "image/jpeg")] : []),
    textPart(
      store
        ? `image {ROOM} — foto real del interior de la tienda que pide el dueño (${store}), fondo EXACTO. Como en el método aprobado: en environment escribe «The environment reference image {ROOM} supplies the real [tipo de tienda, p. ej. drugstore, cosmetics store, discount supermarket] retail space in [país]: [lo que ves: techo, luces, muebles, colores de la tienda, mercancía a la venta]. Every visible physical store sign belongs to the requested store, with its authentic identity, even if image {ROOM} shows no sign; never the source store's sign from image 1. Reproject this environment to the source [checkout or aisle] angle, preserving all actor positions, camera height and movement space. Keep merchandise varied, real store shadows and casually stocked surfaces; no showroom rendering.»; en lighting empieza con «Use the attached real store photograph (image {ROOM}) as exposure authority: [las luces que ves]». La foto aporta arquitectura, mobiliario, mercancía, perspectiva y luz; NO supongas que muestra un cartel. ${applyStoreIdentity("", { namedPlace: store, localization: (people as { localization?: StoreIdentity["localization"] } | null)?.localization })}`
        : userSelected
          ? `image {ROOM} — Tu imagen de entorno (manda). Describe en inglés TODOS sus objetos uno a uno según los ves, visibles y reconocibles en su sitio. ${ownerEnvironmentParagraph("image {ROOM}")}`
          : "image {ROOM} — la sala elegida, fondo EXACTO:",
    ),
    imagePart(room, "image/jpeg"),
    ...extraParts,
  ];
  const imageRules = await loadRules([RULE_SLUGS.imagen]);
  const instructions =
    COMPOSE_INSTRUCTIONS +
    (userSelected ? "\nOrden expresa de Emmanuel, 25/11/2026: la foto del dueño manda. En environment enumera TODOS los objetos visibles uno a uno con su posición, sin límite de 6–12 y sin omitir portátil, peluches, platos, mantas ni decoración. No quites, cambies ni ordenes nada. Conserva tal cual lo que muestran sus pantallas y sus peluches, figuras y adornos, también si son personajes: no los neutralices, cambies ni quites (orden de Emmanuel, 25/11/2026). " + ownerEnvironmentParagraph("image {ROOM}") : "");
  // Con variante, las claves llevan su id y sus fotos: si cambian, no se reutiliza un prompt ni una comprobación de otras.
  const variantKey = variant ? { variant: variant.id, photos: [...variant.articlePhotoIds, variant.packagingPhotoId] } : {};
  const write = (rewrite: number, problem: string | null) => {
    const key = stepKey(ctx, "prompt-sala", { runId: run.id, attempt: run.attempts, room: refs[0].sha256, ...variantKey, ...(rewrite > 0 ? { rewrite } : {}) });
    return runStep(ctx, key, async () => {
      const answer = await gateway.call({
        tier: "medium",
        stepKey: key,
        userId: ctx.userId,
        productId: ctx.productId,
        rules: [...imageRules, ...rules],
        instructions,
        content: problem
          ? [
              ...content,
              textPart(problem),
            ]
          : content,
        maxTokens: 6_000,
        schema: composedSchema,
      });
      return answer.data!;
    });
  };
  // Con variante, se comprueba que el párrafo del producto describe ESA variante (color, acabado,
  // forma); si no, se reescribe (vídeo 71: variante azul descrita como «pink glossy body»).
  const variantPhoto = variant ? productPhotos.find((photo) => photo.tag === "{ARTICLE}") : undefined;
  let written = await write(0, null);
  for (let rewrite = 1; variant && variantPhoto && written.productVisible && rewrite <= MAX_VARIANT_REWRITES; rewrite++) {
    const product = written.product;
    const checkKey = stepKey(ctx, "variante-producto", { runId: run.id, attempt: run.attempts, room: refs[0].sha256, ...variantKey, rewrite, product });
    const problem = await runStep(ctx, checkKey, () => variantMismatch(gateway, { stepKey: checkKey, userId: ctx.userId, productId: ctx.productId }, variant.name, product, variantPhoto.jpeg));
    if (problem === null) break;
    console.warn(`[pinterest] Vídeo ${run.videoId}: el producto no coincide con la variante «${variant.name}» (${problem}); se reescribe el prompt.`);
    written = await write(rewrite, `El prompt anterior describía mal el producto de la variante «${variant.name}»: ${problem}. Vuelve a escribirlo describiendo el color, el acabado y la forma SOLO a partir de image {ARTICLE}.`);
  }
  // Orden del dueño (03/12/2026, PlusterMaler vídeo 4 del lote 39): «las cajas tienen que ser las de
  // PlusterMaler». Si el prompt describe cajas en la toma pero dice que la caja no se ve, la foto de la caja
  // no se adjuntaba y salían cartones genéricos: se reescribe una vez con la caja real.
  const hasPackagingPhoto = productPhotos.some((photo) => photo.tag === "{PACKAGING}");
  if (packagingPlan({ isSong, sceneBoxes: false, hasPackagingPhoto, written }).rewrite) {
    console.warn(`[pinterest] Vídeo ${run.videoId}: el prompt describe cajas pero no usa la caja del producto; se reescribe con image {PACKAGING}.`);
    written = await write(MAX_VARIANT_REWRITES + 1, "La toma muestra cajas o envases (en el párrafo composition o product): son las cajas del producto del encargo. Devuelve packagingVisible=true y en el párrafo product escribe que todas esas cajas son la caja exacta de image {PACKAGING} (su diseño, colores e impresión), nunca cartones lisos ni genéricos.");
  }
  // Auditoría del 08/12/2026 (vídeo 312, «ESA NO ES LA PUTA CAJA DE MI PRODUCTO», 18 rechazos por la caja en 10 días):
  // quién decide si va la foto de la caja ya no es el redactor. Si el desglose ve cajas en la escena, la caja real
  // se adjunta SIEMPRE; y si el texto describe cajas sin citarla (también tras la reescritura), se añade la frase fija.
  const packaging = packagingPlan({ isSong, sceneBoxes: !isSong && sceneShowsPackaging(people), hasPackagingPhoto, written });
  if (packaging.sentence) {
    console.warn(`[pinterest] Vídeo ${run.videoId}: el prompt describe cajas sin citar la caja del producto; se añade la caja real.`);
    written = { ...written, packagingVisible: true, product: `${written.product.trim()} ${OWNER_BOX_SENTENCE}` };
  }
  const paragraphs = [
    written.composition.trim(),
    written.identity.trim(),
    written.product.trim(),
    written.environment.trim(),
    ...(userSelected ? [ownerEnvironmentParagraph("image {ROOM}")] : []),
    `${written.lighting.trim()} ${LIGHTING_POLICY}`,
    ...(refs.length > 1 ? [realismParagraph(`image ${REALISM_TAG}`)] : []),
    NEGATIVE_PARAGRAPH,
    // Mismo párrafo que el formato: el método aprobado tiene ocho párrafos.
    `${FORMAT_PARAGRAPH} ${PHONE_LOOK}`,
  ];
  return {
    prompt: paragraphs.join("\n\n"),
    baseSha: basePromptShaOf(base, variant?.id ?? null),
    productHidden: isSong || !written.productVisible,
    packagingHidden: packaging.hidden,
    effectVisible: !isSong && written.effectVisible && !!written.effectPrompt,
    effectPrompt: !isSong && written.effectVisible ? written.effectPrompt : null,
    christmasTv: written.christmasTv === true,
  };
}

/** La frase fija que ata toda caja de la imagen a la caja real del producto (image {PACKAGING}). */
export const OWNER_BOX_SENTENCE =
  "Every box, carton or package visible in this image is the exact retail packaging of image {PACKAGING}: its printed design, colours, window and print on every visible side, at a realistic size; never the box of image 1 and never a plain, unprinted or generic carton.";

/**
 * Qué se hace con la caja del producto en la imagen inicial. `rewrite`: el texto describe cajas pero dice que la caja
 * no se ve (se reescribe una vez). `sentence`: tras escribirlo, el texto describe cajas sin citar image {PACKAGING}
 * (se añade `OWNER_BOX_SENTENCE`). `hidden`: la foto de la caja no se adjunta; nunca si el desglose ve cajas en la
 * escena (`sceneShowsPackaging`) o el texto las describe, diga lo que diga el redactor (vídeo 312, 08/12/2026).
 */
export function packagingPlan(input: {
  isSong: boolean;
  sceneBoxes: boolean;
  hasPackagingPhoto: boolean;
  written: { packagingVisible: boolean; composition: string; product: string };
}): { rewrite: boolean; sentence: boolean; hidden: boolean } {
  const { isSong, sceneBoxes, hasPackagingPhoto, written } = input;
  if (isSong) return { rewrite: false, sentence: false, hidden: true };
  const described = describesBoxes(written);
  const cited = `${written.composition} ${written.product}`.includes("{PACKAGING}");
  return {
    rewrite: hasPackagingPhoto && !written.packagingVisible && described,
    sentence: hasPackagingPhoto && described && !cited,
    hidden: !written.packagingVisible && !described && !sceneBoxes,
  };
}

/** Si el prompt escrito describe cajas o envases en la toma (para adjuntar la caja real del producto). */
export function describesBoxes(written: { composition: string; product: string }): boolean {
  return /\b(boxes|box|cartons?|packag\w*|packets?)\b/i.test(`${written.composition} ${written.product}`);
}

/** El prompt con sala sin el párrafo que cita la foto de realismo. */
export const withoutRealism = (prompt: string): string =>
  prompt.split(/\n\s*\n/).filter((paragraph) => !paragraph.includes(REALISM_TAG)).join("\n\n");

/** Marca de una etiqueta sin foto en el manifiesto (nunca llega al prompt: su frase se quita). */
const UNRESOLVED = "\u0000";

/**
 * Quita del prompt resuelto cada frase que cita una etiqueta sin foto (vídeo 71: «image ? shows the
 * same machine from another view» con {ARTICLE2} sin segunda foto). Nunca se manda «image ?».
 */
export function dropUnresolved(prompt: string): string {
  if (!prompt.includes(UNRESOLVED)) return prompt;
  return prompt
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split(/(?<=[.!?;]["'»”)\]]?)\s+(?=["'«“(]?[A-Z\u0000])/)
        .filter((sentence) => !sentence.includes(UNRESOLVED))
        .join(" ")
        .trim(),
    )
    .filter(Boolean)
    .join("\n\n");
}

/**
 * El prompt reescrito con el método aprobado, con los números reales del manifiesto final, si sigue
 * valiendo (el prompt del vídeo, `imagePrompt` tal cual está guardado, no cambió). `null` si no hay
 * (sin fotos de Pinterest, sin reescritura o con otra huella): entonces `frame.ts` usa el del desglose
 * resuelto contra el manifiesto. Los papeles que falten los añade `assembleFramePrompt`, una sola vez.
 *
 * Antes recibía el prompt ya remapeado con el reparto: si el remapeo cambiaba algún número, la huella
 * no coincidía y se caía al prompt del desglose con párrafos añadidos (auditoría del 29/11/2026).
 */
export async function approvedFramePrompt(videoId: number, imagePrompt: string, manifest: ManifestItem[], tramo = 0): Promise<string | null> {
  if (!manifest.some((item) => item.source.kind === "pinterest")) return null;
  const analysisId = await latestDoneAnalysisId(videoId);
  const run = analysisId === null ? null : await runOf(videoId, analysisId, tramo);
  const [video] = await getDb().select({ variantId: schema.videos.variantId }).from(schema.videos).where(eq(schema.videos.id, videoId));
  const sha = basePromptShaOf(imagePrompt, video?.variantId ?? null);
  if (!run?.framePrompt || run.basePromptSha !== sha) return null;
  const number = (item: ManifestItem | undefined) => (item ? String(item.index) : UNRESOLVED);
  const byRole = (role: ManifestItem["role"]) => manifest.filter((item) => item.role === role);
  const pins = byRole("pinterest");
  const articles = byRole("articulo");
  // Sin segunda foto, fuera el párrafo de realismo entero (nunca «image 2 is realism reference» sobre la sala).
  const framePrompt = pins.length > 1 ? run.framePrompt : withoutRealism(run.framePrompt);
  return dropUnresolved(framePrompt
    .replaceAll(ROOM_TAG, number(pins[0]))
    .replaceAll(REALISM_TAG, number(pins[1]))
    .replaceAll("{AVATAR}", number(byRole("avatar")[0]))
    .replaceAll("{PACKAGING}", number(byRole("embalaje")[0]))
    .replaceAll("{EFFECT}", number(byRole("funcionamiento")[0]))
    .replace(/\{MANUAL(\d)\}/g, (_, n: string) => number(byRole("referencia")[Number(n) - 1]))
    .replace(/\{ARTICLE(\d?)\}/g, (_, n: string) => number(articles[(n ? Number(n) : 1) - 1])));
}

// ───────────────────────── El trabajo ─────────────────────────

async function setRun(runId: number, changes: Partial<typeof runs.$inferInsert>): Promise<void> {
  await getDb()
    .update(runs)
    .set({ ...changes, updatedAt: new Date() })
    .where(eq(runs.id, runId));
}

const NO_VALID_PHOTO = "Ninguna foto de Pinterest valía";

/** `noPhoto`: no había ninguna foto que valiera (no es un fallo de la red ni de Claude); agotados los intentos, se le pide. */
async function failRun(run: Run, message: string, noPhoto = false): Promise<void> {
  const attempts = run.attempts + 1;
  if (attempts < MAX_PINTEREST_ATTEMPTS) {
    // Otra vez desde el principio (otras consultas), sin molestar.
    await setRun(run.id, { status: "pending", attempts, error: message, scene: null, queries: null, refs: null });
    return;
  }
  const [current] = noPhoto ? await getDb().select({ scene: runs.scene }).from(runs).where(eq(runs.id, run.id)) : [];
  await setRun(run.id, { status: "failed", attempts, error: message, ...(noPhoto ? { scene: { ...((current?.scene as object | null) ?? {}), needsOwnerPhoto: true } } : {}) });
}

/**
 * Hace la búsqueda `runId`: consultas, búsqueda (nube o Mac), elección y guardado. Si tiene que
 * esperar al Mac, se queda en `waiting_mac` y el seguimiento la vuelve a encolar cuando el Mac
 * contesta. Repetirla no cobra dos veces a Claude (cada llamada va en su paso).
 */
export async function runPinterest(runId: number, deps: PinterestDeps = {}): Promise<void> {
  try {
    await runPinterestOnce(runId, deps);
  } catch (error) {
    const [run] = await getDb().select().from(runs).where(eq(runs.id, runId));
    if (run && run.status !== "ready" && run.status !== "failed") {
      if (error instanceof JobPausedError) {
        // Sin saldo en la API de Claude (o el tope de gasto): espera sin gastar intentos y la
        // tarjeta lo dice; el seguimiento la vuelve a intentar sola.
        await setRun(run.id, { status: "pending", error: error.scope === "saldo" ? NO_CREDIT : "En pausa: se ha alcanzado el tope de gasto." });
      } else {
        // Otro fallo (Claude, la red…): otro intento con pasos nuevos, hasta rendirse y decirlo.
        await failRun(run, error instanceof Error ? error.message : "La búsqueda falló");
      }
    }
    throw error;
  }
}

async function runPinterestOnce(runId: number, deps: PinterestDeps): Promise<void> {
  const [run] = await getDb().select().from(runs).where(eq(runs.id, runId));
  if (!run || run.status === "ready" || run.status === "failed" || (await batchPaused(run.videoId) && !(await ownerRedoPending(run.videoId, "frame", run.tramo)))) return;
  const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, run.videoId));
  const [analysis] = await getDb().select().from(schema.videoAnalyses).where(eq(schema.videoAnalyses.id, run.analysisId));
  if (!video || !analysis) return;
  // El sitio de esta búsqueda (regla del 24/11/2026: cada sitio de la referencia busca su entorno).
  const place = placeOf(analysis.result as Record<string, unknown> | null, video.segmentDurationMs, run.tramo, video.kind);
  const manualCovers = video.environmentPhotoId !== null && (place === null ? run.tramo === 0 : place.ownerEnvironment);
  if (manualCovers) {
    // El dueño puso una referencia de entorno a mano: no se busca (y no se adjunta nada de Pinterest).
    await setRun(run.id, { status: "ready", refs: [], error: null });
    return;
  }
  const user = await getActiveUser(video.createdBy);
  if (!user) throw new StepFailedError("Esta cuenta está desactivada.");
  await setRun(run.id, { status: "searching" });

  const ctx: JobContext = { jobName: PINTEREST_JOB, userId: video.createdBy, productId: video.productId };
  const gateway = deps.gateway ?? getGateway();
  const product = await getVideoProduct(user, video);
  const rules = await loadRules([RULE_SLUG]);
  // El primer fotograma de la referencia (o, en un sitio extra, el primero de ese sitio).
  const [frame] = await getDb()
    .select({ mime: schema.videoFrames.mime, data: schema.videoFrames.data })
    .from(schema.videoFrames)
    .where(and(eq(schema.videoFrames.videoId, video.id), gte(schema.videoFrames.timeMs, place && run.tramo > 0 ? place.startMs : 0)))
    .orderBy(schema.videoFrames.index)
    .limit(1);
  // «Desde cero»: la referencia solo da el ritmo; su fotograma no es la composición de nada.
  const frameJpeg = frame && !porTomas(video.kind) && run.tramo < 50 ? await makeThumbnail(Buffer.from(frame.data), "image", 768) : null;
  const month = (deps.now ?? new Date()).toLocaleDateString("es-ES", { month: "long" });

  const [batchProduct] =
    video.batchId === null
      ? []
      : await getDb()
          .select({ notes: schema.batchProducts.notes })
          .from(schema.batchProducts)
          .where(and(eq(schema.batchProducts.batchId, video.batchId), eq(schema.batchProducts.productId, video.productId)));
  const batchNotes = batchProduct?.notes ?? null;
  const correction = correctionsForWriter(await ownerCorrections(video.id, tramoKind("frame", run.tramo)));
  // 1. Escena y consultas.
  let scene = run.scene as PinterestScene | null;
  if (!scene) {
    const content: LlmContent = [
      textPart(
        [
          `Producto: ${product.name}`,
          `Público: ${product.audience ?? ""}`,
          `Nicho: ${product.niche ?? ""}`,
          `Ángulo: ${product.angle ?? ""}`,
          `Qué hace: ${product.summary}`,
          `Idioma del anuncio: ${product.language}`,
          `Países: ${product.countries.join(", ")}`,
          `Mes actual: ${month}`,
          video.note ? `Cambios pedidos para este vídeo: ${video.note}` : "",
          video.adaptation ? (porTomas(video.kind) ? `Idea del vídeo entero (contexto; esta búsqueda es SOLO para la toma de abajo): ${video.adaptation}` : `Adaptación pedida: ${video.adaptation}`) : "",
          batchNotes ? `Indicaciones del lote para este producto: ${batchNotes}` : "",
          correction ? `CORRECCIONES DEL DUEÑO al rechazar las imágenes anteriores (mandan sobre todo lo demás): ${correction}` : "",
          "",
          "Desglose de la referencia:",
          analysisText(analysis.result as Record<string, unknown> | null, place),
        ]
          .filter((line) => line !== null)
          .join("\n"),
      ),
      ...(frameJpeg ? [textPart("Primer fotograma de la referencia (la composición que se conserva):"), imagePart(frameJpeg, "image/jpeg")] : []),
    ];
    const planned = await runStep(ctx, stepKey(ctx, "consultas", { runId: run.id, attempt: run.attempts }), async () => {
      const answer = await gateway.call({
        tier: "medium",
        stepKey: stepKey(ctx, "consultas", { runId: run.id, attempt: run.attempts }),
        userId: ctx.userId,
        productId: ctx.productId,
        rules,
        instructions: PLAN_INSTRUCTIONS + (await preferencesFor("pinterest", { videoId: video.id, tramo: run.tramo })).text,
        content,
        maxTokens: 4_000,
        schema: sceneSchema,
      });
      return answer.data!;
    });
    scene = { ...planned, queries: [...new Set(planned.queries.map((q) => q.trim()).filter(Boolean))] };
    await setRun(run.id, { scene, queries: scene.queries });
  }

  // 2. Orden del dueño (23/11): de momento no se busca en Pinterest; se elige del banco de aprobadas.
  // Excepción (orden del dueño, 24/11/2026): si pide una tienda o un lugar concreto, se busca en
  // Pinterest su interior real; el banco solo sirve cuando no se nombra ningún sitio.
  // Orden del dueño (24/11/2026): se busca siempre en Pinterest. Un fondo subido a mano manda y no se
  // busca nada (lo resuelve `pickFromBank`, que lo pone de sala).
  const manual = await manualReferences(run.videoId);
  // Un fondo subido a mano solo cubre los sitios de su tipo (regla del 24/11/2026): los demás buscan.
  const manualFondo = manual.some((ref) => ref.role === "fondo") && (place === null ? run.tramo === 0 : place.ownerEnvironment);
  if ((BANK_ONLY && !scene.namedPlace) || manualFondo) {
    await pickFromBank(run, ctx, gateway, rules, scene, product, frameJpeg);
    return;
  }
  // La foto que subió porque no se encontraba ninguna manda: con ella no se busca.
  const uploaded = video.ownerAnswers.find((answer) => answer.key === ownerPhotoKey(run))?.answer;
  if (uploaded) {
    const ref: PinterestRef = { sha256: uploaded, query: "a mano", pinId: "a mano", sourceUrl: "subida-a-mano", reason: "Foto del sitio subida por el dueño: manda." };
    await finishWithRefs(run, ctx, gateway, rules, [ref], frameJpeg, product, scene, true);
    return;
  }
  // Si Pinterest no da nada válido: sin tienda concreta, el banco hace de respaldo (y se apunta en
  // el registro); con tienda concreta, se reintenta (el banco no tiene esa tienda).
  const noValid = async (why: string) => {
    if (scene!.namedPlace) {
      await failRun(run, why, true);
      return;
    }
    console.warn(`[pinterest] Vídeo ${video.id} (${product.name}): Pinterest no dio nada válido (${why}); se usa el banco de respaldo.`);
    await pickFromBank(run, ctx, gateway, rules, scene!, product, frameJpeg);
  };

  // 2. Buscar (nube; si no deja, el Mac).
  // Se carga aquí: `pinterest-searches` arrastra la cola de trabajos (subidas → trabajos de vídeo →
  // este módulo), y cargarlo arriba crea un ciclo de importaciones que rompe la compilación.
  const search = deps.search ?? (await import("@/server/pinterest-searches")).searchPins;
  const fetchImage = deps.fetchImage ?? fetchBytes;
  type Shown = Array<{ candidate: PinCandidate & { query: string }; jpeg: Buffer }>;
  type Pick = Array<{ n: number; reason: string }>;
  // Elige con visión entre estas candidatas. `relaxed`: último intento cuando la cadena no se reconoce en ninguna.
  const pickFrom = async (shown: Shown, round: number, relaxed: boolean): Promise<{ why: string } | { shown: Shown; chosen: Pick }> => {
    const pickContent: LlmContent = [
      textPart(
        [
          `Producto: ${product.name}. Países: ${product.countries.join(", ")}.`,
          `Público: ${product.audience ?? ""}`,
          `Nicho: ${product.niche ?? ""}`,
          `Ángulo: ${product.angle ?? ""}`,
          `Sitio de la toma: ${scene.place}. Época: ${scene.season ?? "sin época concreta"}. Luz: ${scene.light}. Estilo: ${scene.style}.`,
          `Tiene que verse: ${scene.needs}.`,
          `País del anuncio: ${product.countries.join(", ")}. Rótulos, carteles, precios e idioma tienen que ser de ese país.`,
          ...(relaxed
            ? [
                `Último intento (orden del dueño; manda sobre la regla de la cadena): ya se buscó dos veces y en ninguna foto se reconoce ${scene.requiredChain}. Vale ahora un interior real de ese tipo de tienda en ${product.countries.join(", ")}: rótulos, precios e idioma de ese país, y ningún rótulo, logo ni colores de OTRA cadena ni de otro país. Sigue sin valer una fachada, una entrada, un collage, un montaje, una imagen de IA o una foto de catálogo.`,
              ]
            : scene.requiredChain
              ? [`Cadena que tiene que reconocerse en la foto (rótulo, logo, colores o mobiliario propio): ${scene.requiredChain}.`]
              : []),
          ...(scene.namedPlace && !relaxed
            ? [
                `El dueño pide este sitio concreto: ${scene.namedPlace}. Elige solo fotos reales del INTERIOR de ese sitio (sus estanterías, su mercancía a la venta y su cartelería física con el logo auténtico), en ese país; rechaza cualquier otra tienda, un supermercado genérico, fachadas, fotos de catálogo o de web oficial y fotos sin rastro de esa tienda.`,
              ]
            : []),
        ].join("\n"),
      ),
      ...(frameJpeg ? [textPart("Primer fotograma de la referencia (composición que se conserva):"), imagePart(frameJpeg, "image/jpeg")] : []),
      ...shown.flatMap((item, i) => {
        const { width, height } = item.candidate;
        const size = width && height ? `, ${width}×${height} px` : ", medidas desconocidas";
        return [textPart(`Candidata ${i + 1} (búsqueda «${item.candidate.query}»${size})`), imagePart(item.jpeg, "image/jpeg")];
      }),
    ];
    const picked = await runStep(ctx, stepKey(ctx, "eleccion", { runId: run.id, attempt: run.attempts, ...(round > 0 ? { round } : {}), ...(relaxed ? { relaxed } : {}) }), async () => {
      const answer = await gateway.call({
        tier: "medium",
        stepKey: stepKey(ctx, "eleccion", { runId: run.id, attempt: run.attempts, ...(round > 0 ? { round } : {}), ...(relaxed ? { relaxed } : {}) }),
        userId: ctx.userId,
        productId: ctx.productId,
        rules,
        instructions: PICK_INSTRUCTIONS + (await preferencesFor("pinterest", { videoId: video.id, tramo: run.tramo })).text,
        content: pickContent,
        maxTokens: 3_000,
        schema: pickSchema,
      });
      return answer.data!;
    });
    const chosen = [...new Map(picked.picks.filter((p) => p.n >= 1 && p.n <= shown.length).map((p) => [p.n, p])).values()].slice(0, MAX_PINTEREST_REFS);
    if (chosen.length === 0) return { why: `${NO_VALID_PHOTO} (${picked.rejected})` };
    return { shown, chosen };
  };
  // Todas las candidatas vistas, para el último intento.
  const pool: Shown = [];
  // Busca con estas consultas, filtra y elige con visión.
  const searchAndPick = async (queries: string[], round: number): Promise<"waiting_mac" | { why: string } | { shown: Shown; chosen: Pick }> => {
    const found: Array<PinCandidate & { query: string }> = [];
    const seen = new Set<string>();
    const failures: string[] = [];
    for (const query of queries) {
      const state = await search(query, { now: deps.now });
      if (state.status === "waiting_mac") {
        await setRun(run.id, { status: "waiting_mac" });
        return "waiting_mac";
      }
      if (state.status === "failed") {
        failures.push(state.error);
        continue;
      }
      for (const candidate of state.candidates) {
        if (seen.has(candidate.imageUrl)) continue;
        seen.add(candidate.imageUrl);
        found.push({ ...candidate, query });
      }
    }
    // Repartidas entre las consultas (las primeras de cada una), hasta `MAX_CANDIDATES`.
    // Filtro del dueño: fuera cuadradas, horizontales y de baja resolución; primero las verticales.
    const valid = phoneShapedFirst(found);
    const perQuery = Math.ceil(MAX_CANDIDATES / Math.max(1, queries.length));
    const shortlist = queries.flatMap((query) => valid.filter((c) => c.query === query).slice(0, perQuery)).slice(0, MAX_CANDIDATES);
    if (shortlist.length === 0) {
      return {
        why:
          found.length > 0
            ? `ninguna de las ${found.length} fotos era vertical de móvil con buena resolución`
            : (failures[0] ?? "Pinterest no devolvió ninguna foto para estas búsquedas"),
      };
    }

    // 3. Elegir con visión.
    const thumbs: Array<{ candidate: (typeof shortlist)[number]; jpeg: Buffer }> = [];
    // De 4 en 4: muchas ffmpeg a la vez agotan los hilos del servidor y fallan otras tareas.
    for (let start = 0; start < shortlist.length; start += THUMB_PARALLEL) {
      await Promise.all(
        shortlist.slice(start, start + THUMB_PARALLEL).map(async (candidate, offset) => {
          try {
            thumbs[start + offset] = { candidate, jpeg: await makeThumbnail(await fetchImage(candidate.thumbUrl), "image", THUMB_SIDE) };
          } catch {
            // Una miniatura que no baja no se enseña.
          }
        }),
      );
    }
    const shown = thumbs.filter(Boolean);
    if (shown.length === 0) return { why: "No se pudo bajar ninguna foto de Pinterest" };
    pool.push(...shown);
    return pickFrom(shown, round, false);
  };

  // Primera búsqueda y, si ninguna foto vale, una segunda con otras consultas (orden del dueño,
  // 24/11/2026: antes de quedarse con una que no encaje).
  const rounds = [scene.queries, (scene.retryQueries ?? []).filter((q) => !scene!.queries.includes(q))].filter((qs) => qs.length > 0);
  let shown: Shown = [];
  let chosen: Pick = [];
  let why = "Pinterest no devolvió ninguna foto para estas búsquedas";
  for (const [round, queries] of rounds.entries()) {
    if (round > 0) console.warn(`[pinterest] Vídeo ${video.id} (${product.name}): ninguna foto valía (${why}); se busca otra vez: ${queries.join(" | ")}`);
    const result = await searchAndPick(queries, round);
    if (result === "waiting_mac") return;
    if ("why" in result) {
      why = result.why;
      continue;
    }
    ({ shown, chosen } = result);
    break;
  }
  // Último intento: con una cadena exigida que no se reconoce en ninguna, un interior real de ese tipo
  // de tienda en ese país, sin rastro de otra cadena ni de otro país (antes de rendirse).
  if (chosen.length === 0 && scene.requiredChain && pool.length > 0) {
    const candidates = [...new Map(pool.map((item) => [item.candidate.imageUrl, item])).values()].slice(0, MAX_CANDIDATES);
    console.warn(`[pinterest] Vídeo ${video.id} (${product.name}): no se reconoce ${scene.requiredChain} en ninguna foto; último intento: un interior real del país sin otra cadena.`);
    const last = await pickFrom(candidates, rounds.length, true);
    if ("why" in last) why = last.why;
    else ({ shown, chosen } = last);
  }
  if (chosen.length === 0) {
    await noValid(why);
    return;
  }


  // 4. Bajar a tamaño original y guardar.
  const refs: PinterestRef[] = [];
  for (const pick of chosen) {
    const { candidate } = shown[pick.n - 1];
    let jpeg: Buffer | null = null;
    for (const url of [candidate.imageUrl, candidate.mediumUrl].filter((u): u is string => !!u)) {
      try {
        jpeg = await makeThumbnail(await fetchImage(url), "image", STORED_SIDE);
        break;
      } catch {
        // Se prueba con la siguiente versión.
      }
    }
    if (!jpeg) continue;
    const hash = await storePinterestImage(jpeg, { url: candidate.imageUrl, pinId: candidate.pinId, width: candidate.width, height: candidate.height });
    refs.push({ sha256: hash, query: candidate.query, pinId: candidate.pinId, sourceUrl: candidate.imageUrl, reason: pick.reason });
  }
  if (refs.length === 0) {
    await noValid("No se pudieron bajar las fotos elegidas de Pinterest");
    return;
  }
  // Un «ambiente» o «realismo» subido a mano ocupa el hueco de realismo, como con el banco.
  const manualRealism = manual.find((ref) => ref.role === "realismo" || ref.role === "ambiente");
  if (manualRealism) {
    refs.splice(1, refs.length, { sha256: manualRealism.sha256, query: "a mano", pinId: "a mano", sourceUrl: "subida-a-mano", reason: "Subida a mano: realismo." });
  }
  console.log(
    `[pinterest] Vídeo ${video.id} (${product.name}): ${refs.length} referencia(s) de Pinterest para «${scene.namedPlace ?? scene.place}» (${scene.queries.join(" | ")}): ${refs.map((r) => r.sourceUrl).join(", ")}`,
  );
  // Con el prompt del método aprobado, como las del banco (sala descrita, su luz manda).
  await finishWithRefs(run, ctx, gateway, rules, refs, frameJpeg, product, scene, false, scene.namedPlace ?? null);
}

// ───────────────────────── Seguimiento ─────────────────────────

/** Vídeos que se ponen en marcha por pasada, como mucho (cada uno son dos llamadas a Claude). */
const BACKFILL_PER_SWEEP = 5;
/** Solo desgloses de estos últimos días (los viejos se buscan al pedir su imagen). */
const BACKFILL_DAYS = 7;

/**
 * Vídeos que aún esperan su imagen (sin imagen aprobada), sin entorno a mano y con un desglose
 * reciente hecho sin búsqueda de Pinterest (p. ej. desglosados antes de esta regla): se ponen en
 * marcha ya, para que la tarjeta las enseñe antes de pedir la imagen.
 */
async function startMissingRuns(now: Date): Promise<void> {
  const since = new Date(now.getTime() - BACKFILL_DAYS * 24 * 60 * 60_000);
  const { rows } = await getDb().execute<{ video_id: string; analysis_id: string }>(sql`
    select v.id as video_id, a.id as analysis_id
    from videos v
    join lateral (
      select id, updated_at from video_analyses
      where video_id = v.id and status = 'done'
      order by version desc limit 1
    ) a on true
    where v.environment_photo_id is null
      and v.approved_frame_result_id is null
      and a.updated_at > ${since}
      and not exists (select 1 from video_pinterest_refs r where r.video_id = v.id and r.analysis_id = a.id)
    order by a.updated_at desc
    limit ${BACKFILL_PER_SWEEP}`);
  for (const row of rows) {
    try {
      await ensurePinterestRun(Number(row.video_id), Number(row.analysis_id));
    } catch (error) {
      console.error(`[pinterest] No se pudo poner en marcha la búsqueda del vídeo ${row.video_id}:`, error);
    }
  }
}

/**
 * Dentro del seguimiento de vídeos (cada minuto): vuelve a encolar las búsquedas pendientes sin
 * novedades, las que esperaban al Mac (cuando ya contestó o se cansó) y las que se quedaron a
 * medias. Devuelve cuántas encoló.
 */
export async function sweepPinterest(now: Date = new Date()): Promise<number> {
  await startMissingRuns(now);
  const rows = await getDb()
    .select()
    .from(runs)
    .where(
      or(
        // Sin saldo en la API de Claude, cada 10 minutos (no cada 2).
        and(eq(runs.status, "pending"), lt(runs.updatedAt, new Date(now.getTime() - REQUEUE_MS)), or(isNull(runs.error), ne(runs.error, NO_CREDIT))),
        and(eq(runs.status, "pending"), lt(runs.updatedAt, new Date(now.getTime() - STALE_SEARCH_MS)), eq(runs.error, NO_CREDIT)),
        eq(runs.status, "waiting_mac"),
        and(eq(runs.status, "searching"), lt(runs.updatedAt, new Date(now.getTime() - STALE_SEARCH_MS))),
      ),
    )
    .limit(50);
  let queued = 0;
  for (const run of rows) {
    if (run.status === "waiting_mac") {
      const queries = ((run.queries as string[] | null) ?? []).map((q) => q.replace(/\s+/g, " ").trim().toLowerCase());
      const waiting = queries.length
        ? await getDb()
            .select({ id: schema.pinterestSearches.id })
            .from(schema.pinterestSearches)
            .where(and(inArray(schema.pinterestSearches.query, queries), eq(schema.pinterestSearches.status, "pending")))
        : [];
      if (waiting.length > 0) continue;
    }
    if (run.status === "searching") {
      // Se quedó a medias (el proceso se paró o sus pasos se agotaron): otro intento con pasos nuevos.
      if (run.attempts + 1 >= MAX_PINTEREST_ATTEMPTS) {
        await setRun(run.id, { status: "failed", attempts: run.attempts + 1, error: run.error ?? "La búsqueda se quedó a medias varias veces" });
        continue;
      }
      await setRun(run.id, { status: "pending", attempts: run.attempts + 1, scene: null, queries: null, refs: null });
    } else await setRun(run.id, {});
    try {
      await enqueuePinterest(run);
      queued += 1;
    } catch (error) {
      console.error(`[pinterest] No se pudo volver a encolar la búsqueda ${run.id}:`, error);
    }
  }
  return queued;
}

/** Real portraits only: shares Pinterest search, vertical filters and photo decoding with environments. */
/** Dos búsquedas cortas en inglés para una persona real con los requisitos visibles obligatorios de la tarjeta. */
async function personQueries(input: { target: import("@/lib/avatar-choice").AvatarTarget; userId: number; productId: number; key: string }, sex: string, deps: PinterestDeps): Promise<string[]> {
  try {
    const answer = await (deps.gateway ?? getGateway()).call({
      tier: "small", stepKey: `${input.key}:consultas-persona`, userId: input.userId, productId: input.productId, rules: [], maxTokens: 1500,
      instructions: "Escribe 2 búsquedas de Pinterest en inglés, de 3 a 7 palabras cada una, para encontrar una foto real tipo selfie de iPhone de UNA persona con el sexo, la edad aproximada y TODOS los requisitos visibles obligatorios indicados (p. ej. «older Black woman selfie», «athletic man 35 selfie»). Del campo look usa como mucho un rasgo de complexión (deportista, atlético); ignora el resto. Si role nombra un oficio o un sitio de trabajo (oficina, recepción, tienda, cocina, taller…), la primera búsqueda lleva ese papel en inglés (p. ej. «office worker woman 40 selfie»). Sin nacionalidad, sin otra ropa ni detalles de la escena y sin palabras de estudio o modelo.",
      content: [textPart(JSON.stringify({ sex: input.target.group, sexWords: sex, age: input.target.age, requirements: input.target.hardRequirements ?? [], look: input.target.style?.slice(0, 200) ?? null, role: input.target.role?.slice(0, 300) ?? null }))],
      schema: z.object({ queries: z.array(z.string().min(3).max(80)).min(1).max(3) }),
    });
    return answer.data?.queries.slice(0, 2) ?? [];
  } catch (error) {
    console.error(`[avatares] ${input.key}: fallaron las consultas de persona: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

export async function findRealAvatar(input: {
  target: import("@/lib/avatar-choice").AvatarTarget;
  relaxationLevel?: 0 | 1 | 2 | 3;
  countries: string[];
  userId: number;
  productId: number;
  key: string;
  excludedHashes?: string[];
  excludedPortraits?: Array<{ data: Buffer; mime: string }>;
}, deps: PinterestDeps = {}): Promise<import("@/server/avatars").AvatarInfo> {
  const level = input.relaxationLevel ?? 0;
  input = { ...input, target: { ...input.target, style: level >= 1 ? undefined : input.target.style } };
  const tolerance = level === 3 ? ((input.target.age ?? 30) < 13 ? 4 : 8) : 12;
  const { countryTraits } = await import("@/lib/avatar-groups");
  const { storeRealAvatar } = await import("@/server/avatars");
  const sex = input.target.group === "mujer" ? "Frau woman" : input.target.group === "hombre" ? "Mann man" : input.target.group === "nina" ? "girl" : "boy";
  const country = input.countries.some((c) => ["DE", "AT", "CH"].includes(c)) ? "deutsche German" : input.countries.map((c) => ({ FR: "française French", IT: "italiana Italian", US: "American" })[c] ?? c).join(" ");
  const search = deps.search ?? (await import("@/server/pinterest-searches")).searchPins;
  const fetchImage = deps.fetchImage ?? fetchBytes;
  const query = `${country} ${sex} ${input.target.age ?? 30}${input.target.style ? " " + input.target.style : ""}${input.target.hardRequirements?.length ? " " + input.target.hardRequirements.join("; ") : ""} selfie iphone candid portrait`;
  // Con requisitos de la tarjeta (p. ej. «mujer negra»), la consulta mezclada en español con la nota entera no daba
  // ninguna foto válida (vídeo 26, 29/11/2026): se piden búsquedas cortas en inglés y se prueban en orden.
  // Siempre búsquedas cortas en inglés: la consulta larga en español arrastraba el texto del público del producto
  // («compran ciclistas aficionados y padres…») y Pinterest no daba ningún retrato (vídeo 7 del lote 15).
  const englishSex = { nina: "girl", nino: "boy", mujer: "woman", hombre: "man", otro: "person" }[input.target.group];
  const hard = input.target.hardRequirements?.join("; ") ?? "";
  const age = input.target.age ?? 30;
  const queries = level === 0 ? [...await personQueries(input, sex, deps), query] : level === 1
    ? [`${country} ${englishSex} ${age} years old everyday photograph ${hard}`, `${country} ${englishSex} smiling natural portrait ${hard}`]
    : level === 2 ? [`${country} ${englishSex} ${age} years old candid photo ${hard}`, `${country} little ${englishSex} smiling home photo ${hard}`, `${country} natural light ${englishSex} portrait ${hard}`]
    : [`${country} ${englishSex} age ${Math.max(0, age - tolerance)} to ${age + tolerance} real family snapshot ${hard}`, `${country} ${englishSex} casual landscape portrait photograph ${hard}`];
  const shown: Array<{ candidate: PinCandidate; jpeg: Buffer }> = [];
  for (const q of queries) {
    const state = await search(q, { now: deps.now });
    if (state.status !== "ready") continue;
    for (const candidate of (level === 3 ? state.candidates : phoneShapedFirst(state.candidates)).slice(0, MAX_CANDIDATES)) {
      if (shown.length >= MAX_CANDIDATES || shown.some((s) => s.candidate.imageUrl === candidate.imageUrl)) continue;
      try {
        const jpeg = await makeThumbnail(await fetchImage(candidate.imageUrl), "image", STORED_SIDE);
        if (input.excludedHashes?.includes(sha256(jpeg))) continue;
        shown.push({ candidate, jpeg });
      } catch { /* Try the next actual photograph. */ }
    }
    if (shown.length >= 6) break;
  }
  if (!shown.length) throw new Error("Pinterest no tiene retratos reales verticales válidos; no se inventan caras.");
  const answer = await (deps.gateway ?? getGateway()).call({
    tier: "medium", stepKey: input.key, userId: input.userId, productId: input.productId,
    rules: [], maxTokens: 2000,
    instructions: (level === 0 ? "Debe encajar en estilo, complexión y ropa del público y de la referencia pedidos. " : "No exijas estilo, público, ropa ni complexión del producto. ") + "Debe ser adecuada para el mercado indicado sin inferir nacionalidad. " + (level === 3 ? "Acepta verticales u horizontales recortables. " : "Exige foto vertical. ") + "Elige UNA foto REAL de una sola persona, orgánica, cotidiana de iPhone, con cara reconocible. Rechaza IA, ilustraciones, montajes, catálogo, filtros de belleza, texto y marcas de agua. Rechaza también cualquier persona con la misma cara que los retratos excluidos, aunque sea otra foto. Debe cumplir el sexo y la edad pedidos. Devuelve n=0 si ninguna vale. Describe rasgos y edad observados. Cada requisito obligatorio de la consulta se cumple o se descarta la foto (n=0); no basta parecido. Comprueba SOLO rasgos observables, nunca infieras etnia ni creencias: la representación musulmana exige vestimenta visible. Devuelve requirementsMet=true únicamente si todos se ven claramente." + (input.target.role ? ` La foto tiene que tener sentido para el papel de esta persona en el vídeo (${input.target.role.slice(0, 300)}): rechaza casco, maillot o ropa de ciclismo, ropa deportiva, uniforme, disfraz o bañador si ese papel no lo pide.` : ""),
    content: [...(input.excludedPortraits ?? []).flatMap((p) => [textPart("Persona EXCLUIDA: no elegir esta misma cara en otra foto."), imagePart(p.data, p.mime as "image/jpeg")]), textPart(`Buscamos ${query}; edad ±${tolerance} años. Países del producto: ${input.countries.join(", ")}.`),
      ...shown.flatMap((s, i) => [textPart(`Foto ${i + 1}`), imagePart(s.jpeg, "image/jpeg")])],
    schema: z.object({ n: z.number().int().min(0), age: z.number().int().min(0).max(120), description: z.string(), requirementsMet: z.boolean().optional() }),
  });
  const pick = answer.data!;
  const chosen = shown[pick.n - 1];
  if (!chosen || (input.target.hardRequirements?.length && pick.requirementsMet !== true) || (input.target.age !== null && Math.abs(pick.age - input.target.age) > tolerance)) throw new Error("Ningún retrato real encaja en Pinterest.");
  // La foto elegida no puede traer el equipo de otra actividad (casco de bici para una oficinista, 07/12/2026).
  const { clashingGear } = await import("@/lib/avatar-choice");
  if (input.target.role && clashingGear({ description: pick.description }, input.target.role).length) throw new Error("El retrato de Pinterest no encaja con el papel de la persona.");
  const hash = sha256(chosen.jpeg);
  const { avatar } = await storeRealAvatar(input.userId, chosen.jpeg, {
    name: `Pinterest ${hash.slice(0, 16)}`, group: input.target.group, ageYears: pick.age,
    tags: [...new Set([...(input.target.hardRequirements ?? []).map((r) => requirementTag(r)), ...countryTraits(input.countries), ...input.countries.map((c) => c.toLowerCase()), "pinterest", "foto_real", ...(input.target.style ? styleTerms(input.target.style).map((s) => s.slice(0, 30)) : [])])].slice(0, 20),
    description: `${pick.description}. Pinterest: ${chosen.candidate.imageUrl}`.slice(0, 500),
  });
  return avatar;
}
