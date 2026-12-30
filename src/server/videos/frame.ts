import { porTomas } from "@/lib/video-por-tomas";
import { prioritizeCorrection } from "./correccion-tramo";
import { withoutReference } from "./reference-state";
import { isCountdownTemplate } from "./concept-execution";
import { countdownOpeningConstraint } from "./adaptation-rules";
import { getVideoProduct } from "@/server/products";
import { productPhysicsPrompt, physicalFactsFor, checkProductPhysicsPrompt, type PhysicalAnalysis } from "@/server/videos/product-physics";
import { adaptationCheckOptions } from "@/server/videos/adaptation-validation";
import { cardPlanOf, phaseOrders } from "@/server/videos/card-plan";
import { missingImageOrders } from "@/server/videos/ordenes-imagen";
import { christmasTvLine, lastWasBlocked } from "@/server/videos/tele-navidad";
import { isWallLamp, modeTags, twoModesParagraph, wallLampImage } from "@/server/videos/lampara-pared";
import { tramoKind } from "@/server/videos/tramos";
import { preferencesFor } from "@/server/videos/aprendizaje/preferencias";
import { and, eq, gt, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { HfMediaRef } from "@/connectors/higgsfield";
import { getDb, getSetting, schema, setSetting } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { ensureMedia } from "@/server/higgsfield";
import { HttpError } from "@/server/http";
import { readAvatarImage } from "@/server/avatars";
import { readProductPhoto } from "@/server/photos";
import {
  approveResult,
  registerRequestBuilder,
  rejectRound,
  type GenDeps,
  type GenerationGuard,
  type GenerationKind,
  type RequestBuilder,
} from "@/server/videos/generations";
import { analysisImageManifest, assembleFramePrompt, resolveFrameCitations } from "@/server/videos/frame-manifest";
import { imageManifest, type ManifestItem } from "@/server/videos/manifest";
import { learnedSuffix } from "@/server/videos/mejoras/corrections";
import { addApprovedToBank, approvedFramePrompt, storeIdentityForVideo, christmasTvSeen, correctionsPrompt, hasManualEnvironment, lastSystemReason, ownerCorrections, readPinterestImage, requirePinterestRefs } from "@/server/videos/pinterest";
import { applyStoreIdentity, NO_FLOATING_LOGOS } from "@/server/videos/localization";
import { checkAdaptationPrompt, checkFramePrompt, checkImagePrompt, PROMPT_ERROR, withoutBlacklist } from "@/server/videos/prompt-check";
import {
  BRIEF_CHANGED,
  DEFAULT_FRAME_COUNT,
  isFrameCount,
  latestDoneAnalysis,
  manifestRefsFor,
  NO_AUTO_AVATAR,
  readVideoFrame,
  REFERENCE_OUTDATED,
  referenceOutdated,
  videoSnapshot,
  type Video,
} from "@/server/videos/videos";

/**
 * Imagen inicial: la petición a Nano Banana (1 imagen por defecto, 2K, 9:16) con las referencias en el
 * orden del manifiesto, y aprobar o rechazar con motivo. El dinero (presupuesto, envío único,
 * seguimiento) lo pone `generations.ts`; este módulo registra el constructor `frame` al importarse,
 * así que lo importan las rutas que piden una imagen.
 */

export const IMAGE_MODELS = ["nano_banana_3", "nano_banana_2_1", "nano_banana_pro"] as const;
export type ImageModel = (typeof IMAGE_MODELS)[number];
/** El que usa el dueño (orden del 18/12/2026): Nano Banana 3, siempre 9:16, a 2K y con pensamiento alto. */
export const DEFAULT_IMAGE_MODEL: ImageModel = "nano_banana_3";
export const IMAGE_MODEL_SETTING = "video.imageModel";
/**
 * Regla fija del dueño (23/11/2026, como el motor de Codex: un frame por clip): **una imagen por
 * vídeo** salvo que pida más en la tarjeta (`videos.frame_count`) o en el lote (`batches.frame_count`).
 */
export { DEFAULT_FRAME_COUNT, isFrameCount, MAX_FRAME_COUNT } from "@/server/videos/videos";

/** Cuántas imágenes pide cada ronda de este vídeo: la de la tarjeta, si no la del lote, si no 1. */
export async function frameCountOf(video: Pick<Video, "frameCount" | "batchId">): Promise<number> {
  if (isFrameCount(video.frameCount)) return video.frameCount;
  if (video.batchId !== null) {
    const [batch] = await getDb().select({ frameCount: schema.batches.frameCount }).from(schema.batches).where(eq(schema.batches.id, video.batchId));
    if (batch && isFrameCount(batch.frameCount)) return batch.frameCount;
  }
  return DEFAULT_FRAME_COUNT;
}

/** Nombre de cada modelo en pantalla. */
export const IMAGE_MODEL_NAMES: Record<ImageModel, string> = {
  nano_banana_3: "Nano Banana 3",
  nano_banana_pro: "Nano Banana Pro",
  nano_banana_2_1: "Nano Banana 2.1",
};

const BAD_MODEL = "Modelo de imagen no disponible.";
const ANALYSIS_FIRST = "Haz primero el desglose.";
const CLIP_SENT = "Ya se ha generado un clip con esta imagen.";

const isImageModel = (value: unknown): value is ImageModel => IMAGE_MODELS.includes(value as ImageModel);

// ───────────────────────── Modelo de imagen ─────────────────────────

/** El modelo de imagen elegido por el dueño. Si lo guardado ya no está en la lista, el de por defecto. */
export async function getImageModel(): Promise<ImageModel> {
  const value = await getSetting<unknown>(IMAGE_MODEL_SETTING);
  if (value === null || isImageModel(value)) return value ?? DEFAULT_IMAGE_MODEL;
  console.warn(`[imagen] Modelo de imagen guardado no disponible (${JSON.stringify(value)}): se usa ${DEFAULT_IMAGE_MODEL}.`);
  return DEFAULT_IMAGE_MODEL;
}

/** Cambia el modelo de imagen. Solo el dueño (403) y solo a uno de la lista (400). */
export async function setImageModel(_user: AuthUser, model: string): Promise<void> {
  if (!isImageModel(model)) throw new HttpError(400, BAD_MODEL);
  await setSetting(IMAGE_MODEL_SETTING, model);
}

// ───────────────────────── La petición ─────────────────────────

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/**
 * Sin prompt de imagen o sin un último desglose terminado de la referencia actual, 400 «Haz primero
 * el desglose.»; si es de otras indicaciones (tipo, adaptación, cambios o quién sale), 400 también.
 */
async function requireAnalysisDone(video: Video): Promise<void> {
  if (referenceOutdated(video)) throw new HttpError(400, REFERENCE_OUTDATED);
  if (video.imagePrompt === null || (video.referenceMediaId === null && !withoutReference(video))) throw new HttpError(400, ANALYSIS_FIRST);
  const done = await latestDoneAnalysis(video);
  if (!done || done.staleReason === "reference") throw new HttpError(400, ANALYSIS_FIRST);
  if (done.staleReason === "brief") throw new HttpError(400, BRIEF_CHANGED);
  const functional = await (await import("@/server/videos/functional-dependency")).ensureVideoFunctionalKnowledge(video);
  if (!functional.ready) throw new HttpError(409, `Esperando evidencia funcional: ${functional.missing.join(", ")}`, "FUNCTIONAL_EVIDENCE_PENDING");
  if (video.adaptedFrom && (done.result as import("@/server/videos/analysis").Analysis | null)?.mecanica?.movimientoCompatible === false && ["hf_mult_motion_control", "auto"].includes(video.clipModel ?? "")) throw new HttpError(409, "Los movimientos del origen no sirven al producto de destino. Elige el modelo para reconstruir la demostración.");
}

/** El `media_id` en Higgsfield de una referencia del manifiesto, subiéndola tal como está guardada si hace falta. */
async function mediaOf(user: AuthUser, video: Video, item: ManifestItem, deps: GenDeps): Promise<string> {
  const { source } = item;
  if (source.kind === "reference_frame") {
    const frame = video.adaptedFrom
      ? await (await import("@/server/videos/adaptation-context")).readAdaptationComposition(video, deps.fetch ?? fetch)
      : await (await import("@/server/videos/referencia-sin-rotulos")).referenceFrameWithoutCaptions(video, await readVideoFrame(user, video.id, 0));
    return ensureMedia(user.id, { bytes: frame.data, filename: `fotograma-${video.id}.jpg`, contentType: frame.mime, type: "image" }, deps);
  }
  if (source.kind === "photo") {
    const photo = await readProductPhoto(user, source.photoId);
    const filename = `foto-${source.photoId}.${EXTENSIONS[photo.mime] ?? "jpg"}`;
    return ensureMedia(user.id, { bytes: photo.data, filename, contentType: photo.mime, type: "image" }, deps);
  }
  if (source.kind === "avatar") {
    const avatar = await readAvatarImage(source.avatarId);
    const filename = `avatar-${source.avatarId}.${EXTENSIONS[avatar.mime] ?? "jpg"}`;
    return ensureMedia(user.id, { bytes: avatar.data, filename, contentType: avatar.mime, type: "image" }, deps);
  }
  if (source.kind === "manual") {
    const image = await readPinterestImage(source.sha256);
    return ensureMedia(user.id, { bytes: image.data, filename: `referencia-${source.sha256.slice(0, 16)}.jpg`, contentType: image.mime, type: "image" }, deps);
  }
  if (source.kind === "pinterest") {
    const image = await readPinterestImage(source.sha256);
    return ensureMedia(user.id, { bytes: image.data, filename: `pinterest-${source.sha256.slice(0, 16)}.jpg`, contentType: image.mime, type: "image" }, deps);
  }
  throw new Error(`Referencia de la imagen inicial no esperada: ${source.kind}.`);
}

/**
 * La petición de la imagen inicial: el modelo del ajuste, el prompt del vídeo tal cual, 2K vertical
 * y las referencias en el orden del manifiesto (composición, avatar, artículo, embalaje, entorno
 * puesto a mano o, si no hay, las fotos de Pinterest con su papel añadido al prompt).
 * Sin desglose hecho de la referencia actual, o con errores en el prompt, 400 antes de subir nada.
 * Cada archivo se sube una sola vez por persona (`ensureMedia`), aunque se regenere.
 */
/**
 * Columnas del vídeo en las que se apoya la petición de la imagen (desglose de la referencia,
 * prompt y manifiesto). Si cambian entre el presupuesto y el apunte (otra pestaña), 409 y no se
 * apunta nada.
 */
const FRAME_SNAPSHOT = [
  "conceptSnapshot",
  "referenceStatus",
  "referenceMediaId",
  "imagePrompt",
  "avatarPhotoId",
  "avatarLibraryId",
  "variantId",
  "environmentPhotoId",
  "avatarMode",
  "kind",
  "adaptation",
  "hookSeconds",
  "note",
  "frameCount",
] as const satisfies ReadonlyArray<keyof Video>;

/** Lo que lleva siempre la imagen inicial al final del prompt (regla fija de fondos). */
export const NO_PEOPLE_PICTURES =
  "No framed pictures or posters showing real famous people on the walls or background.";

/** Con la foto de entorno del dueño, lo que ella trae (pantallas, peluches, adornos) se queda aunque sean personajes. */
export const NO_PEOPLE_PICTURES_OWNER_ROOM =
  "Everything in the owner's room image stays exactly as it is, including what its screens show and its plush toys and figurines, characters and brands included.";

export const buildFrameRequest: RequestBuilder = async (user, video, deps) => {
  await requireAnalysisDone(video);
  // Paso del efecto (orden del dueño, 23/11/2026; ver `efecto.ts`): si la ronda anterior se pasó a
  // «paso del efecto», esta edita la imagen principal con la foto del producto funcionando.
  const { buildEffectRequest, pendingEffectPass } = await import("@/server/videos/efecto");
  const effect = await pendingEffectPass(video.id);
  if (effect) {
    const built = await buildEffectRequest(user, video.id, effect, deps);
    if (built) {
      const model = await getImageModel();
      return {
        request: { model, prompt: built.prompt, aspectRatio: "9:16", resolution: "2k", medias: built.medias },
        count: 1,
        snapshot: videoSnapshot(video, FRAME_SNAPSHOT),
      };
    }
  }
  const { ensureAutomaticCast } = await import("@/server/videos/frame-cast");
  await ensureAutomaticCast(user, video);
  const refs = await manifestRefsFor(user, video);
  // Cada sitio de la referencia busca sus propias fotos (regla del 24/11/2026, `tramos.ts`).
  const tramo = 0;
  // Regla fija del dueño: sin referencia de entorno puesta a mano, siempre con fotos de Pinterest
  // (también al regenerar). Si aún no están, se buscan y esto espera (409).
  if (!hasManualEnvironment(imageManifest(video, { ...refs, pinterest: [] }))) await requirePinterestRefs(video.id, tramo);
  const finalRefs = await manifestRefsFor(user, video);
  // El manifiesto final, construido UNA vez: los archivos que de verdad se adjuntan, en su orden, cada
  // uno con un papel y su número (`frame-manifest.ts`). Todo el prompt se resuelve contra él.
  const manifest = imageManifest(video, finalRefs);
  if (manifest.some((item) => item.source.kind === "avatar_pending")) throw new HttpError(400, NO_AUTO_AVATAR);
  // Con la sala elegida, el prompt reescrito con el método aprobado (la sala descrita elemento a elemento),
  // con sus marcadores puestos contra este manifiesto. Si no lo hay, el del desglose: sus números son los
  // del manifiesto del desglose y se traducen al final en una sola pasada (lo que no se adjunta se quita).
  const approved = await approvedFramePrompt(video.id, video.imagePrompt!, manifest, tramo);
  let body: string;
  try {
    body = approved ?? resolveFrameCitations(video.imagePrompt!, analysisImageManifest(video, finalRefs), manifest, Boolean(video.adaptedFrom));
  } catch (error) {
    if (!video.adaptedFrom) throw error;
    throw new HttpError(400, error instanceof Error ? error.message : "Referencia de adaptación sin resolver.", PROMPT_ERROR);
  }
  // Sin frases incompatibles con el manifiesto y con UN párrafo de adjuntos (un papel por número, el reparto con su ropa).
  const written = assembleFramePrompt(body, manifest, { approved: approved !== null, people: finalRefs.people });
  const ownerRoom = manifest.some((item) => item.ownerSelected || item.role === "entorno");
  // Regla del dueño (26/11/2026): en un salón navideño con tele, la tele encendida con una película de
  // Navidad; si Higgsfield bloqueó el intento anterior, una escena navideña genérica (`tele-navidad.ts`).
  const tv = christmasTvLine(written, {
    ownerRoom,
    blockedBefore: await lastWasBlocked(video.id, tramoKind("frame", tramo)),
    seen: await christmasTvSeen(video.id, tramo),
  });
  // Regla fija (23/11/2026, lote 3): un póster con una persona famosa en la pared hizo que Higgsfield
  // bloqueara los clips. Toda imagen inicial lo prohíbe, escriba lo que escriba el desglose.
  const countdown = isCountdownTemplate(video.conceptSnapshot) ? countdownOpeningConstraint() : video.adaptedFrom ? await (await import("@/server/videos/adaptation-context")).adaptationCountdownRule(video, "frame") : "";
  const physicalAnalysis = (await latestDoneAnalysis(video))?.result as PhysicalAnalysis | null;
  const physicalProduct = await getVideoProduct(user, video);
  const physicalFacts = physicalFactsFor(physicalProduct, physicalAnalysis);
  const physics = physicalProduct.kind === "cancion" ? "" : productPhysicsPrompt(physicalFacts, "image");
  const modes = modeTags(manifest);
  const stateLine = physicalProduct.kind === "cancion" ? "" : isWallLamp(physicalProduct) ? wallLampImage(modes.tags, modes.on) : twoModesParagraph(physicalProduct, modes.tags, modes.on);
  const core = withoutBlacklist(`${written}${physics}${countdown ? ` ${countdown}` : ""}${tv ? ` ${tv}` : ""}${stateLine ? ` ${stateLine}` : ""} ${ownerRoom ? NO_PEOPLE_PICTURES_OWNER_ROOM : NO_PEOPLE_PICTURES} ${NO_FLOATING_LOGOS}`);
  // Después, las correcciones aprendidas de los reportes («Mejoras»), literales, y las órdenes del plan de la tarjeta.
  // Todas sus correcciones a esta imagen, en orden (la última manda si se contradicen), no solo la última.
  const system = await lastSystemReason(video.id, tramoKind("frame", tramo));
  const correction = [correctionsPrompt(await ownerCorrections(video.id, tramoKind("frame", tramo)), "image"), system ? `Correction for this new image: ${system}` : ""].filter(Boolean).join("\n\n");
  let prompt = prioritizeCorrection(withoutBlacklist(`${core}${await learnedSuffix("frame", video.productId)}${(await preferencesFor("imagen", { videoId: video.id, tramo })).text}${phaseOrders(cardPlanOf((await latestDoneAnalysis(video))?.result), "imagen")}`), correction);
  // Cada orden de la tarjeta que tiene que verse en la imagen (personas incluidas) va en el texto antes de enviarlo (vídeos 116 y 122).
  prompt += missingImageOrders(prompt, cardPlanOf((await latestDoneAnalysis(video))?.result));
  prompt = applyStoreIdentity(prompt, await storeIdentityForVideo(video.id));
  // Antes de gastar: vocabulario, y el prompt contra el manifiesto (números, papeles, frases incompatibles).
  // Lo que añaden las órdenes del dueño manda: ahí solo se comprueban los números.
  const errors = [
    ...checkImagePrompt(prompt, manifest),
    ...checkProductPhysicsPrompt(prompt, physicalFacts, physicalAnalysis?.installationShots?.filter(shot => shot.startS < 0.25)),
    ...(video.adaptedFrom ? checkAdaptationPrompt(prompt, manifest, await adaptationCheckOptions(video, finalRefs.people)) : []),
    ...checkFramePrompt(core, manifest),
    ...checkFramePrompt(prompt, manifest, { phrases: false }),
  ].filter((issue, i, all) => issue.level === "error" && all.findIndex((other) => other.message === issue.message) === i);
  if (errors.length > 0) {
    // Vídeo 21 de ReifenGlanz (lote 41, 04/12/2026): el texto citaba «image 5» con 3 fotos adjuntas. Se quitan las frases
    // que citan fotos que no se adjuntan y, si así pasa la comprobación, se sigue con ese texto (sin rehacer ni parar).
    const max = Math.max(...manifest.map((item) => item.index));
    const repaired = errors.every((issue) => /^image \d+ no existe/.test(issue.message)) ? withoutMissingImages(prompt, max) : null;
    const coreRepaired = repaired === null ? null : withoutMissingImages(core, max);
    const still = repaired === null || coreRepaired === null ? errors : [
      ...checkImagePrompt(repaired, manifest),
      ...checkFramePrompt(coreRepaired, manifest),
      ...checkFramePrompt(repaired, manifest, { phrases: false }),
    ].filter((issue) => issue.level === "error");
    if (repaired === null || still.length > 0) throw new HttpError(400, errors.map((issue) => issue.message).join(" "), PROMPT_ERROR);
    console.warn(`[imagen] Vídeo ${video.id}: el texto citaba fotos que no se adjuntan; se quitan esas frases y se sigue.`);
    prompt = repaired;
  }

  const model = await getImageModel();
  const medias: HfMediaRef[] = [];
  // Una detrás de otra: el orden de las referencias es el del manifiesto.
  for (const item of manifest) medias.push({ role: "image_references", value: await mediaOf(user, video, item, deps) });
  return {
    // La variante que lleva (también sin elegir): el clip usará la misma (vídeo 111, 29/11/2026).
    request: { model, prompt, aspectRatio: "9:16", resolution: "2k", medias, ...(refs.variantId != null ? { variantId: refs.variantId } : {}) },
    count: await frameCountOf(video),
    snapshot: videoSnapshot(video, FRAME_SNAPSHOT),
  };
};

registerRequestBuilder("frame", buildFrameRequest);

/** El texto sin las frases que citan fotos por encima de la última adjunta («image 5» con 3 fotos). */
export function withoutMissingImages(text: string, max: number): string {
  const cites = (sentence: string) => [...sentence.matchAll(/\bimages?\s+(\d+)/gi)].some((m) => Number(m[1]) > max);
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.split(/(?<=[.!?])[ \t]+/).filter((sentence) => !cites(sentence)).join(" ").trim())
    .filter(Boolean)
    .join("\n\n");
}

// ───────────────────────── Aprobar y rechazar ─────────────────────────

/** Un clip que no llegó o que falló no ata la imagen: se puede cambiar antes de volver a pedir el clip. */
const CLIP_RELEASES_FRAME = ["not_sent", "failed"];

/**
 * Con un clip apuntado, enviándose, enviado, en duda o generado, la imagen aprobada ya no cambia
 * (409). Corre dentro de aprobar o rechazar, con el cerrojo del vídeo que también toma apuntar el
 * clip: o el clip se apunta antes y esto lo ve, o el cambio de imagen va antes y el clip ve en su
 * instantánea que la imagen aprobada cambió.
 */
const noClipOf = (kind: GenerationKind, frameKind: GenerationKind = "frame"): GenerationGuard => async (tx, video) => {
  let clipKinds: GenerationKind[] = [kind];
  if (porTomas(video.kind)) {
    const { currentShots, shotKind } = await import("./desde-cero");
    const { sceneIndexOf, shotSourceIndex, ISOLATED_SHOT_BASE } = await import("./tomas");
    const shots = await currentShots(video);
    if (shots?.some(s => s.sceneIndex !== undefined)) {
      const scene = Number(frameKind.split(":")[1] ?? 0);
      clipKinds = [...new Set(shots.flatMap((t, i) => {
        if (sceneIndexOf(shots, i) !== scene) return [];
        const principal = shotKind("clip", shotSourceIndex(shots, i));
        return t.historia ? [principal, shotKind("clip", ISOLATED_SHOT_BASE + i)] : [principal];
      }))];
    }
  }
  const [clip] = await tx
    .select({ id: schema.generations.id })
    .from(schema.generations)
    .where(
      and(
        eq(schema.generations.videoId, video.id),
        inArray(schema.generations.kind, clipKinds),
        notInArray(schema.generations.status, CLIP_RELEASES_FRAME),
        isNull(schema.generations.rejectReason),
        // Una apertura rehecha a mano ya no queda atada a clips de aperturas anteriores.
        gt(schema.generations.id, sql`(select coalesce(max(f.id), 0) from generations f where f.video_id = ${video.id} and f.kind = ${frameKind})`),
      ),
    )
    .limit(1);
  if (clip) throw new HttpError(409, CLIP_SENT);
};

/** Aprueba una candidata de la única apertura del vídeo. */
/** El clip que sale de una imagen (`frame:2` → `clip:2`). */
const clipKindOf = (frameKind: GenerationKind): GenerationKind => frameKind.replace(/^frame/, "clip") as GenerationKind;

/** Una sola imagen por vídeo en todos los tipos (también «Desde cero» desde el 29/11/2026). */
async function requireKindFor(videoId: number, kind: GenerationKind): Promise<void> {
  if (kind !== "frame") {
    const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, videoId));
    if (porTomas(video?.kind)) {
      const { currentShots } = await import("./desde-cero");
      const shots = await currentShots(video);
      const index = Number(kind.split(":")[1]);
      if (kind.startsWith("frame:") && shots?.some(s => s.sceneIndex === index)) return;
    }
  }
  if (kind !== "frame") throw new HttpError(409, "Este vídeo lleva una sola imagen");
}

export async function approveFrame(user: AuthUser, videoId: number, resultId: number, kind: GenerationKind = "frame"): Promise<void> {
  await requireKindFor(videoId, kind);
  await approveResult(user, videoId, kind, resultId, { guard: noClipOf(clipKindOf(kind), kind) });
  if (kind !== "frame") return;
  // Lo que él aprueba alimenta el banco de referencias (su entorno puesto a mano, si lo llevaba).
  await addApprovedToBank(user, videoId).catch((error) => console.error(`[imagen] No se pudo añadir al banco la referencia del vídeo ${videoId}:`, error));
}

/** Rechaza la última ronda de la única imagen inicial con un motivo de una línea. */
/** Lo que responde un rechazo automático sobre una imagen que el dueño ya aprobó. */
export const OWNER_APPROVED_FRAME = "Esta imagen la aprobó el dueño: la aplicación no la rechaza sola.";

export async function rejectFrame(user: AuthUser, videoId: number, reason: string, kind: GenerationKind = "frame", guard?: GenerationGuard): Promise<void> {
  await requireKindFor(videoId, kind);
  await rejectRound(user, videoId, kind, reason, { guard: async (tx, video) => {
    // Candado (orden de Emmanuel, 08/12/2026, MuffelGrün vídeo 20): la aplicación nunca rechaza sola una imagen que él
    // aprobó; solo él puede. Un fallo posterior (un clip bloqueado…) se le pregunta, sin quitarle la aprobación.
    const automatic = reason.startsWith("Corrección automática:") && !reason.startsWith("Corrección automática: del dueño: ");
    const approved = kind === "frame" ? video.approvedFrameResultId !== null : Boolean((video.tramoApprovals as Record<string, unknown> | null)?.[kind]);
    if (automatic && approved) throw new HttpError(409, OWNER_APPROVED_FRAME);
    await noClipOf(clipKindOf(kind), kind)(tx, video);
    await guard?.(tx, video);
  } });
  const tramo = Number(kind.split(":")[1] ?? 0);
  // Un rechazo del dueño (no un paso automático) rehace la referencia y el prompt con sala con su
  // motivo como corrección (ver `ownerCorrections` en `pinterest.ts`).
  if (!reason.startsWith("Corrección automática:") || reason.startsWith("Corrección automática: del dueño: ")) {
    await getDb()
      .delete(schema.videoPinterestRefs)
      .where(and(eq(schema.videoPinterestRefs.videoId, videoId), eq(schema.videoPinterestRefs.tramo, tramo)));
  }
}
