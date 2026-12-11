import { withoutReference, referenceReady } from "./reference-state";
import { conceptPreflight, isCountdownTemplate, revealCorrection } from "./concept-execution";
import { countdownClipConstraint } from "./adaptation-rules";
import { productPhysicsPrompt, physicalFactsFor, checkProductPhysicsPrompt, type PhysicalAnalysis } from "@/server/videos/product-physics";
import { replicaRange, replicaOpeningPlan, modelForPart, segmentAudioProblem, segmentPrompt } from "@/server/videos/segment-plan";
import { adaptationCheckOptions } from "@/server/videos/adaptation-validation";
import { cardPlanOf, phaseOrders } from "@/server/videos/card-plan";
import { fitPrompt } from "@/server/videos/prompt-limit";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getObjectStore } from "@/lib/object-store";
import { changesAppearance, correctionRange, prioritizeCorrection } from "./correccion-tramo";
import { correctionOpening } from "./correction-opening";
import type { CorrectionSplice } from "./correction-splice";
import { referenceWithoutCaptions } from "./referencia-sin-rotulos";
import { christmasTvLine, lastWasBlocked } from "@/server/videos/tele-navidad";
import { preferencesFor } from "@/server/videos/aprendizaje/preferencias";
import { and, asc, desc, eq } from "drizzle-orm";
import {
  higgsfieldFakeMode,
  type HfMediaRef,
  type HfUpscaleRequest,
  type HfVideoRequest,
} from "@/connectors/higgsfield";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { ensureMedia } from "@/server/higgsfield";
import { HttpError } from "@/server/http";
import { readAvatarImage } from "@/server/avatars";
import { readProductPhoto } from "@/server/photos";
import { christmasTvSeen, correctionsPrompt, OWNER_CORRECTION_PREFIX, ownerCorrections, readPinterestImage, readyPinterestRefs, requirePinterestRefs, storeIdentityForVideo, ownerEnvironmentParagraph } from "@/server/videos/pinterest";
import { HAPPY_WAN, resolveVideoClipModel, SEEDANCE, SOURCE_LIMITS, sourceProblem, wanDurationSeconds, type ClipModel, replicaLimitMs } from "@/lib/clip-models";
import { getProductFor } from "@/server/products";
import { listReferences } from "@/server/videos/referencias";
import { fileSlug } from "@/server/videos/filename";
import { registerRequestBuilder, type GenDeps, type RequestBuilder } from "@/server/videos/generations";
import { clipManifest, clipPromptFor, genjutsuToSeedanceTags, remapPeopleReferences, importedPeoplePrompt, MAX_IMAGE_REFS, genjutsuImageTag, type ManifestItem } from "@/server/videos/manifest";

/** Fotogramas de funcionamiento verificados que se adjuntan como mucho a un clip. */
const MAX_FUNCTIONAL_FRAMES = 4;
import { learnedSuffix } from "@/server/videos/mejoras/corrections";
import { applyStoreIdentity, NO_FLOATING_LOGOS } from "@/server/videos/localization";
import { checkAdaptationPrompt, checkClipPrompt, checkVideoPrompt, PROMPT_ERROR, withoutAddresses, withoutBlacklist } from "@/server/videos/prompt-check";
import { clipPromptFromAnalysis } from "@/server/videos/clip-manifest";
import { tramosOf, shortPlacePrompt } from "@/server/videos/tramos";
import { happyWanPlaces, happyWanPromptProblems, happyWanReplicaPrompt, happyWanShots } from "@/server/videos/happy-wan-replica";
import {
  BRIEF_CHANGED,
  clipDurationSeconds,
  getVideoFor,
  latestDoneAnalysis,
  manifestRefsFor,
  NO_AUTO_AVATAR,
  REFERENCE_OUTDATED,
  referenceOutdated,
  requireVideoOwner,
  videoSnapshot,
  type Video,
} from "@/server/videos/videos";

export { CLIP_RESOLUTIONS, clipDurationSeconds, DEFAULT_CLIP_RESOLUTION, type ClipResolution } from "@/server/videos/videos";

/**
 * El clip, con el modelo que resuelve el vídeo (`resolveClipModel`: el elegido en la tarjeta o en el
 * grupo del lote, o «Automático» = Genjutsu Motion Transfer, como en Codex):
 *
 * - Seedance 2.5 en modo `omni_reference`. `@Video1` es la referencia (solo estructura: cámara,
 *   ritmo y acción; lo dice el prompt), `@Image1` la imagen inicial aprobada (como primer fotograma
 *   o como referencia de la escena, según `frameUse`) y después las fotos del producto en el orden
 *   del manifiesto. Vertical, CON su audio (`generate_audio: true`: orden de Emmanuel, 30/11/2026, «necesitan
 *   el puto audio para que tengan sentido»; el prompt pide el sonido de la escena, `SEEDANCE_SOUND`),
 *   `bitrate_mode: "high"`, a la resolución del vídeo (480p por defecto) y con la duración del tramo
 *   (con «Solo gancho», el tramo es el gancho; Seedance no baja de 4 s, así que un gancho de 2 o 3 s
 *   sale de 4: el desglose le dice a Claude que la acción cabe en el gancho y que el resto solo
 *   mantiene el final, y el paso «Clip» enseña «Gancho N s» para saber dónde recortar).
 * - Genjutsu (Motion Transfer u Object Swap) y Wan 3.0 Prime, como los enviaba Codex
 *   (`genjutsu.parametros`): el vídeo fuente entero y las imágenes (`image [1]` = la aprobada); Wan
 *   con la duración entera del tramo, `aspect_ratio: auto` y su propio audio. Genjutsu conserva el
 *   audio del original.
 *
 * Al importar este módulo se registra el constructor `"clip"` en las generaciones: lo importan las
 * rutas que piden precio o generan.
 */

/** El modelo de Seedance (el de los vídeos de antes de poder elegir). */
export const CLIP_MODEL = "seedance_2_5";

const NO_FRAME = "Aprueba primero la imagen inicial.";
const NO_REFERENCE = "Sube primero el vídeo de referencia.";
const NO_ANALYSIS = "Haz primero el desglose.";
const REFERENCE_CHANGED = "La referencia cambió; vuelve a pedir el desglose.";
const NO_CLIP = "Todavía no hay clip.";

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** El `jobId` de la imagen inicial aprobada (un resultado bueno de una imagen de este vídeo), o `null`. */
async function approvedFrameJobId(video: Video): Promise<string | null> {
  if (video.approvedFrameResultId === null) return null;
  const [found] = await getDb()
    .select({ jobId: schema.generationResults.jobId })
    .from(schema.generationResults)
    .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(
      and(
        eq(schema.generationResults.id, video.approvedFrameResultId),
        eq(schema.generationResults.ok, true),
        eq(schema.generations.videoId, video.id),
        eq(schema.generations.kind, "frame"),
      ),
    );
  return found?.jobId ?? null;
}

/**
 * Columnas del vídeo en las que se apoya la petición del clip. Al apuntar la generación (con el
 * cerrojo del vídeo) se comprueba que siguen igual: si otra pestaña aprobó o rechazó la imagen, cambió
 * la referencia, el prompt, el uso de la imagen, la resolución o el avatar mientras se presupuestaba,
 * no se apunta nada (409).
 */
const CLIP_SNAPSHOT = [
  "conceptSnapshot",
  "approvedFrameResultId",
  "approvedClipResultId",
  "cutsMs",
  "ownerRedo",
  "ownerAnswers",
  "referenceStatus",
  "referenceMediaId",
  "segmentDurationMs",
  "videoPrompt",
  "frameUse",
  "clipResolution",
  "avatarPhotoId",
  "avatarLibraryId",
  "variantId",
  "avatarMode",
  "kind",
  "adaptation",
  "hookSeconds",
  "note",
  "clipModel",
  "environmentPhotoId",
] as const satisfies ReadonlyArray<keyof Video>;

/**
 * La petición del clip. Antes de subir nada: referencia lista, desglose hecho sobre esa misma
 * referencia, imagen aprobada y prompt sin errores. Las fotos se suben al Higgsfield de quien creó
 * el vídeo (una sola vez por archivo: `ensureMedia`); si Higgsfield falla al subir, la respuesta la
 * pone `generations.ts` (la misma que al presupuestar).
 */
/**
 * Los cambios concretos que el desglose escribió para un sitio (pomerania → corgi, bandera → manta lisa, calle de
 * EE. UU. → Berlín…), que antes iban en su tramo y se perdían al pasar a un solo clip (lote 10, vídeo 49). En el
 * prompt del tramo, image [1] era la apertura de ese sitio: aquí es su foto de entorno (`first`).
 */
export function placeChanges(videoPrompt: string | undefined, first: number, startMs: number, endMs: number): string {
  const sentences = (videoPrompt ?? "").split(/(?<=\.)\s+/).filter((s) => /^(Replace|Erase|Make|Change)\b/.test(s) && !/\bcaptions?\b/i.test(s));
  if (!sentences.length) return "";
  const text = sentences.join(" ").replace(/image\s*\[\s*1\s*\]/gi, `image [${first}]`);
  return ` Changes from ${startMs / 1000}s to ${endMs / 1000}s, in every shot of that part: ${text}`;
}

/**
 * Un solo clip con la referencia entera (orden del 25/11/2026): los prompts escritos con el sistema de tramos
 * hablan de «los primeros 6 s» y el cambio de producto se quedaba en ese trozo (EisWerk, lote 10).
 */
export function wholeVideoPreamble(model: ClipModel, segmentMs: number | null): string {
  if (model === SEEDANCE) return "";
  const total = segmentMs ? ` (0 s to ${Math.round(segmentMs / 100) / 10} s)` : "";
  return `The source video is the WHOLE reference${total}; any mention below of a shorter segment or stretch is outdated: apply every instruction to the whole video, every shot, until the last frame. Each shot keeps the TYPE of place it has in the source (an office stays an office, a kitchen stays a kitchen), only redesigned and localized; a place named for one part (a store, a supermarket) and every environment reference apply only to the shots of that same type of place.\n\n`;
}

/**
 * Orden de Emmanuel (26/11/2026): la variante que elige es la de TODO el vídeo. Si la referencia es la máquina rosa y
 * elige la amarilla, en ningún momento aparece la rosa.
 */
export function productEverywhere(model: ClipModel, manifest: ManifestItem[], variant: boolean): string {
  if (model === SEEDANCE) return "";
  const article = manifest.filter((item) => item.role === "articulo").map((item) => item.tag);
  if (!article.length) return "";
  const tags = article.length === 1 ? article[0] : `${article.slice(0, -1).join(", ")} and ${article.at(-1)}`;
  return `\n\nThroughout the WHOLE video, in every shot after every cut and in every moment until the last frame, every instance of the product is the exact ${variant ? "chosen variant" : "selected product"} in ${tags}, with its exact colour, pattern, finish and shape; the product, colour or variant of the source never appears, not even for a single frame.`;
}

/**
 * Orden de Emmanuel (30/11/2026; un montaje salió con los rótulos del original copiados por Motion Transfer): el clip
 * nunca reproduce los textos quemados de la referencia. Los rótulos los pone el montaje; los letreros que son parte
 * física del sitio (tienda, etiqueta, caja) se quedan. Va en todos los modelos (Genjutsu, Wan y Seedance).
 */
export const NO_SOURCE_TEXT =
  "Never reproduce any text burned into the source video: its captions, subtitles, on-screen titles, text boxes, stickers, emojis, usernames, handles or watermarks do not appear in this clip, not even for a single frame; where they covered the image, show the scene underneath. The clip has no overlaid text at all (the edit adds its own). Text that is physically part of the scene (store signs, shelf labels, the product's printed packaging) stays as it is.";

/**
 * El sonido de la escena para Seedance (orden de Emmanuel, 30/11/2026: «está generando todos los vídeos sin audio…
 * necesitan el puto audio para que tengan sentido; lo único que no se genera de audio en Higgsfield son las
 * traducciones»). Las voces, en el idioma del anuncio; sin música (la pone el montaje).
 */
export function seedanceSound(language: string): string {
  let name = "the language of the ad";
  try {
    name = new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? name;
  } catch {
    // Un código raro: se queda la frase genérica.
  }
  return `Sound: generate the natural audio of this scene, in sync with the picture: the room tone and ambience, the sound of every action (unwrapping, steps, the product working) and the voices and reactions of the people exactly as they happen on screen. Any spoken words are in ${name}. No background music and no narrator: the edit adds its own song.`;
}

/**
 * Las fotos del entorno de un sitio de varios clips: su apertura antigua aprobada (`frame:N`), la imagen del dueño si es
 * de ese tipo de sitio o, si no, las de Pinterest de ese sitio (con sus filtros: `pinterest.ts`).
 */
async function placeSources(video: Video, place: import("./tramos").Tramo, manual: Array<{ sha256: string }>): Promise<ManifestItem["source"][]> {
  const approved = video.tramoApprovals?.[`frame:${place.index}`];
  const sources: ManifestItem["source"][] = [];
  if (approved) {
    const [frame] = await getDb().select({ jobId: schema.generationResults.jobId }).from(schema.generationResults)
      .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
      .where(and(eq(schema.generationResults.id, approved), eq(schema.generationResults.ok, true),
        eq(schema.generations.videoId, video.id), eq(schema.generations.kind, `frame:${place.index}`)));
    if (frame) sources.push({ kind: "environment_frame", jobId: frame.jobId });
  }
  if (!sources.length && place.ownerEnvironment) {
    if (video.environmentPhotoId !== null) sources.push({ kind: "photo", photoId: video.environmentPhotoId });
    else sources.push(...manual.map((ref): ManifestItem["source"] => ({ kind: "pinterest", sha256: ref.sha256 })));
  }
  if (!sources.length) {
    await requirePinterestRefs(video.id, place.index);
    sources.push(...(await readyPinterestRefs(video.id, place.index)).map((sha256): ManifestItem["source"] => ({ kind: "pinterest", sha256 })));
  }
  return sources;
}

export const buildClipRequest: RequestBuilder = (user, video, deps) => buildReplicaClipRequest(user, video, deps);
export const buildReplicaOpeningRequest: RequestBuilder = (user, video, deps) => buildReplicaClipRequest(user, video, deps, true);
async function buildReplicaClipRequest(user: AuthUser, video: Video, deps: GenDeps, openingOnly = false) {
  requireVideoOwner(user, video);
  const generationKind = openingOnly ? "clip:2" : "clip";
  if (!referenceReady(video) || (!video.referenceMediaId && !withoutReference(video)) || !video.segmentDurationMs) throw new HttpError(409, NO_REFERENCE);
  if (referenceOutdated(video)) throw new HttpError(409, REFERENCE_OUTDATED);
  const analysis = await latestDoneAnalysis(video);
  if (!analysis) throw new HttpError(409, NO_ANALYSIS);
  if (analysis.staleReason === "reference") throw new HttpError(409, REFERENCE_CHANGED);
  if (analysis.staleReason === "brief") throw new HttpError(409, BRIEF_CHANGED);
  if (video.adaptedFrom && (analysis.result as import("@/server/videos/analysis").Analysis | null)?.mecanica?.movimientoCompatible === false && ["hf_mult_motion_control", "auto"].includes(video.clipModel ?? "")) throw new HttpError(409, "Los movimientos del origen no sirven al producto de destino. Elige el modelo para reconstruir la demostración.");
  const functional = await (await import("@/server/videos/functional-dependency")).ensureVideoFunctionalKnowledge(video);
  if (!functional.ready) throw new HttpError(409, `Esperando evidencia funcional: ${functional.missing.join(", ")}`, "FUNCTIONAL_EVIDENCE_PENDING");
  const segments = cardPlanOf(analysis.result)?.segments ?? [];
  if (video.kind === "adaptacion_concepto" && !segments.length) throw new HttpError(409, "Repite el desglose: falta el contrato de segmentos y audio de esta adaptación.", PROMPT_ERROR);
  const audioProblem = segmentAudioProblem(segments);
  if (audioProblem) throw new HttpError(409, audioProblem, "SEGMENT_AUDIO_CONFLICT");
  const originalDurationMs = video.segmentDurationMs;
  // El vídeo tal cual: la imagen auxiliar del cuerpo se pide con él, no con la duración recortada al tramo (que daba
  // «El gancho ha cambiado: vuelve a subir el vídeo de referencia», vídeo 6 de BecherWacht).
  const fullVideo = video;
  const snapshot = videoSnapshot(video, CLIP_SNAPSHOT);
  const asked = (analysis.result as { replicarHastaS?: number | null } | null)?.replicarHastaS;
  if (asked != null && (!Number.isFinite(asked) || asked <= 0 || asked * 1000 > video.segmentDurationMs!)) throw new HttpError(409, "Repite el desglose: límite de réplica inválido.");
  // Con su modelo (Genjutsu), una réplica más corta que el mínimo se alarga (`replicaLimitMs`): nunca cambia el modelo.
  const limitMs = asked != null ? replicaLimitMs(asked, video) : null;
  const limit = limitMs != null ? limitMs / 1000 : null;
  if (limit != null) {
    video = { ...video, segmentDurationMs: limitMs! };
  }
  let approvedJobId = await approvedFrameJobId(video);
  if (!approvedJobId) throw new HttpError(409, NO_FRAME);

  const openingPlan = replicaOpeningPlan(video.kind, segments, resolveVideoClipModel(video));
  if (openingOnly && !openingPlan) throw new HttpError(409, "No hay apertura independiente en el plan");
  const range = replicaRange(video.kind, segments, resolveVideoClipModel(video), originalDurationMs, video.segmentDurationMs!);
  if (openingPlan && !openingOnly) video = { ...video, segmentDurationMs: range.endMs - range.startMs };
  const model = openingPlan ? (openingOnly ? openingPlan.model : openingPlan.bodyModel) : modelForPart(segments, "opening", resolveVideoClipModel(video));
  if (openingOnly) video = { ...video, segmentDurationMs: openingPlan!.endMs };
  const conceptProduct = video.conceptSnapshot ? await getProductFor(user, video.productId) : null;
  const conceptProblem = conceptPreflight({ snapshot: video.conceptSnapshot, kind: video.kind, hookSeconds: video.hookSeconds, model, language: conceptProduct?.language ?? "", notes: [video.note, video.adaptation].filter(Boolean).join("\n"), productName: conceptProduct?.name, hasReference: !!video.referenceMediaId });
  if (conceptProblem) throw new HttpError(409, conceptProblem, "CONCEPT_CONFLICT");
  // El último rechazo delimita ESTA corrección; las anteriores siguen en el prompt, no amplían el rango.
  const [correctionSource] = await getDb().select({ generationId: schema.generations.id, reason: schema.generations.rejectReason, resultId: schema.generationResults.id, url: schema.generationResults.url, jobId: schema.generationResults.jobId })
    .from(schema.generations).innerJoin(schema.generationResults, eq(schema.generationResults.generationId, schema.generations.id))
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.kind, "clip"), eq(schema.generations.status, "done"), eq(schema.generationResults.ok, true)))
    .orderBy(desc(schema.generations.id), asc(schema.generationResults.index)).limit(1);
  const [lastRequest] = await getDb().select({ reason: schema.generations.rejectReason }).from(schema.generations)
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.kind, "clip"))).orderBy(desc(schema.generations.id)).limit(1);
  const currentReason = openingOnly ? (await getDb().select({ reason: schema.generations.rejectReason }).from(schema.generations).where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.kind, "clip:2"))).orderBy(desc(schema.generations.id)).limit(1))[0]?.reason ?? "" : lastRequest?.reason ?? "";
  const correctionWindow = !openingPlan && ["hf_mult_motion_control", "hf_mult_replace_object", "wan3_0_prime", "happy_wan_prime"].includes(model)
    ? correctionRange(currentReason, video.cutsMs ?? [], video.segmentDurationMs!) : null;
  const splice: CorrectionSplice | undefined = correctionWindow && correctionSource?.url ? {
    ...correctionWindow, durationMs: video.segmentDurationMs!, sourceGenerationId: correctionSource.generationId,
    sourceResultId: correctionSource.resultId, sourceJobId: correctionSource.jobId, sourceUrl: correctionSource.url,
  } : undefined;
  if (openingPlan && !openingOnly) {
    // Imagen auxiliar desde la referencia en el inicio del cuerpo, sin tocar la apertura aprobada.
    approvedJobId = await correctionOpening(user, fullVideo, range,
      `Sustituye el producto por el producto y la variante elegidos del dueño (variante ${video.variantId ?? "principal"}). Elimina todos los rótulos superpuestos. Conserva exclusivamente la acción, cámara y sitio de este fotograma del cuerpo, sin reconstruir el gancho. ${currentReason}`,
      { generationId: analysis.id, url: "" }, deps, { referenceFrame: true });
  }
  if (splice && !getObjectStore()) throw new HttpError(409, "Falta el almacén para conservar el empalme de la corrección.");
  if (!openingPlan && correctionSource?.url && (splice || changesAppearance(currentReason)) && ["hf_mult_motion_control", "hf_mult_replace_object", "wan3_0_prime", "happy_wan_prime"].includes(model)) {
    approvedJobId = await correctionOpening(user, video, correctionWindow ?? { startMs: 0, endMs: video.segmentDurationMs! }, currentReason, { generationId: correctionSource.generationId, url: correctionSource.url, jobId: correctionSource.jobId }, deps);
  }
  const correctionSourceMs = splice ? Math.max(splice.endMs - splice.startMs, SOURCE_LIMITS[model].min * 1000) : null;
  const problem = model === SEEDANCE ? null : sourceProblem(model, correctionSourceMs ?? video.segmentDurationMs!);
  if (problem) throw new HttpError(409, problem);
  const refs = await manifestRefsFor(user, video);
  if (model === HAPPY_WAN && video.kind === "replicar" && !openingPlan && !openingOnly && !splice) {
    return { request: await happyWanReplicaRequest({ user, video, deps, analysis: analysis.result as import("@/server/videos/analysis").Analysis, refs, approvedJobId, limit, generationKind, currentReason }), count: 1, snapshot };
  }
  const manifest = clipManifest(video, refs, undefined, model);
  // Las frases de papel de lo de siempre (apertura, persona, producto…), antes de añadir las fotos de cada
  // entorno: esas llevan su propio párrafo con sus tiempos (nunca «sustituye todo el sitio»).
  // Sin escena de concepto (el gancho es el de la referencia, vídeo 10 de BecherWacht) se usa el prompt de la réplica
  // con sus segmentos de apertura, como con un cierre.
  const conceptOpening = openingOnly && !segments.some(s => s.part === "tail")
    && !!(analysis.result as { generatedBody?: { videoPrompt?: string }[] } | null)?.generatedBody?.[0]?.videoPrompt?.trim();
  let basePrompt: string;
  if (conceptOpening) {
    const scene = (analysis.result as { generatedBody?: { videoPrompt?: string }[] } | null)?.generatedBody?.[0];
    if (!scene?.videoPrompt?.trim()) throw new HttpError(409, "Falta el prompt del concepto de la apertura");
    const { resolvePlaceholders } = await import("./desde-cero");
    const personTag = new Map(manifest.filter(m => m.person).map(m => [m.person!.id, m.tag]));
    // La imagen aprobada también fija la identidad de las personas del gancho.
    const startTag = manifest.find(m => m.source.kind === "approved_frame")?.tag;
    for (const id of scene.videoPrompt.matchAll(/\{PERSON:([^}\s]+)\}/g)) {
      if (!personTag.has(id[1]) && startTag) personTag.set(id[1], startTag);
    }
    const resolvedScene = resolvePlaceholders(scene.videoPrompt, manifest, personTag);
    // Cada @ImageN del manifiesto lleva su papel aunque la escena no la cite (la comprobación de Seedance lo exige).
    const roleLine = (m: (typeof manifest)[number]) => m.role === "avatar"
      ? `${m.tag} is the real person of this opening: keep exactly that face, hair, skin and build; only the outfit described here changes.`
      : m.role === "articulo" ? `${m.tag} is the exact selected product: keep its geometry, parts, colours, markings and realistic scale.`
      : m.role === "embalaje" ? `${m.tag} is the product's exact printed retail box.`
      : m.role === "imagen_aprobada" ? `${m.tag} is the approved opening image: the first frame, its people, place and look.`
      : `${m.tag} is a real reference photo of the place and look of this opening.`;
    const uncited = manifest.filter(m => m.tag.startsWith("@Image") && !new RegExp(`${m.tag}\\b`).test(resolvedScene));
    basePrompt = resolvedScene + uncited.map(m => ` ${roleLine(m)}`).join("")
      + (manifest.some(m => m.source.kind === "reference_video") ? " Use @Video1 only for camera movement and gesture; the opening concept above determines the scene, action and place." : "");
  } else if (model === SEEDANCE) {
    // Seedance (`@ImageN`): el avatar principal es la apertura; se completan las personas que entran después.
    const beforeCast = clipManifest(video, { ...refs, people: undefined, autoAvatars: undefined, importedOpening: false }, undefined, model);
    // El desglose pudo escribir el prompt para Genjutsu (la tarjeta es de Motion Transfer y la réplica recortada quedó
    // por debajo de 3 s): se pasa a las etiquetas de Seedance antes de renumerar y comprobar.
    const seedancePrompt = genjutsuToSeedanceTags(video.videoPrompt ?? "");
    const adaptedPrompt = refs.people?.length || refs.importedOpening
      ? remapPeopleReferences(seedancePrompt, beforeCast, manifest, refs.importedOpening) : seedancePrompt;
    basePrompt = clipPromptFor(adaptedPrompt, manifest) + (refs.importedOpening ? importedPeoplePrompt(refs.people) : "");
  } else {
    // Genjutsu y Wan: el prompt del desglose se resuelve UNA vez contra el manifiesto final (`clip-manifest.ts`).
    const resolved = clipPromptFromAnalysis(video.videoPrompt ?? "", video, refs, model, manifest);
    if (resolved.unknown.length) throw new HttpError(400, `El prompt del clip cita ${resolved.unknown.map((n) => `image [${n}]`).join(", ")}, que no estaba en las referencias del desglose: se rehace el desglose.`, PROMPT_ERROR);
    basePrompt = resolved.prompt;
  }
  const places = await tramosOf(video);
  const paragraphs: string[] = [];
  const manual = (await listReferences(video.id)).filter((ref) => ref.role === "fondo");
  for (const place of places ?? []) {
    if (place.index === 0) continue;
    const approved = video.tramoApprovals?.[`frame:${place.index}`];
    if (place.shortPlaces?.length) {
      paragraphs.push(shortPlacePrompt(place));
      continue;
    }
    if (model === SEEDANCE) continue;
    const sources = await placeSources(video, place, manual);
    const first = manifest.length;
    for (const source of sources) {
      const index = manifest.length; // includes source video: first additional image gets the next image number
      if (index > MAX_IMAGE_REFS[model]) break;
      manifest.push({ index, tag: genjutsuImageTag(index), source, role: "entorno", ownerSelected: place.ownerEnvironment || !!approved });
    }
    if (place.ownerEnvironment && manifest.length > first) paragraphs.push(`From ${place.startMs / 1000}s to ${place.endMs / 1000}s: ${ownerEnvironmentParagraph(genjutsuImageTag(first))}`);
    if (manifest.length > first) paragraphs.push(`From ${place.startMs / 1000}s to ${place.endMs / 1000}s the scene takes place in ${place.place}: rebuild that setting from images [${first}]..[${manifest.length - 1}] (real photos of it), localized to the target country; keep the action (${place.action}) and ${place.keepObjects.join(", ")}. Image [1] only supplies the opening cast, the product, the outfit and the look; follow the per-person identity schedule for later entrants; do not carry its background there.${placeChanges(place.videoPrompt, first, place.startMs, place.endMs)}`);
  }
  // La foto del producto funcionando (su efecto: la proyección de FalterPfote), como la adjuntaba Codex al clip
  // de Object Swap: sin ella, Genjutsu conserva el efecto de la fuente o lo inventa (lote 10, 25/11/2026).
  if (model !== SEEDANCE && !manifest.some((item) => item.role === "funcionamiento")) {
    const working = refs.photos.find((photo) => photo.role === "funcionamiento");
    if (working && manifest.length <= MAX_IMAGE_REFS[model]) {
      const index = manifest.length;
      manifest.push({ index, tag: genjutsuImageTag(index), source: { kind: "photo", photoId: working.id }, role: "funcionamiento" });
      paragraphs.push(`${genjutsuImageTag(index)} shows the exact selected product working: whenever the product works in the source, its effect is exactly the one in ${genjutsuImageTag(index)} (same shape, colours and light), replacing the original effect completely; never physical objects, floating graphics or pasted flat artwork. Do not copy the animal, person or background of ${genjutsuImageTag(index)}.`);
    }
  }
  // Se anexan al manifiesto final: los índices anteriores no se desplazan.
  if (functional.knowledge) {
    // Unos pocos fotogramas bastan para la geometría y el contacto; con todos se pasaba del límite de medios (22 en
    // ReifenGlanz 22, 05/12/2026).
    const evidence = (await import("@/server/videos/estilo-competencia")).functionalEvidenceFrames(functional.knowledge).slice(0, MAX_FUNCTIONAL_FRAMES);
    for (const frame of evidence) {
      const index = manifest.filter(item => item.tag.startsWith("@Image") || item.tag.startsWith("image")).length + 1;
      if (index > MAX_IMAGE_REFS[model]) break;
      const tag = model === SEEDANCE ? `@Image${index}` : genjutsuImageTag(index);
      manifest.push({ index, tag, source: { kind: "functional_frame", objectKey: frame.key, sourceHash: frame.sourceHash }, role: "funcionamiento" });
      paragraphs.push(`${tag}: verified physical evidence, ${frame.start}–${frame.end}s. Use ONLY product geometry, installation contact/orientation and control/result; never copy the competitor identity, background or text. Preserve the selected product variant in every shot.`);
    }
  }
  const [lastClip] = await getDb().select({ reason: schema.generations.rejectReason }).from(schema.generations)
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.kind, generationKind)))
    .orderBy(desc(schema.generations.id)).limit(1);
  // Las correcciones del dueño mandan: no se les miran las frases (sí los números). TODAS las que dio a este clip,
  // en orden, no solo la última (orden de Emmanuel, 29/11/2026); si el último intento lo corrigió el sistema, esa
  // corrección también va, como siempre.
  const owned = await ownerCorrections(video.id, generationKind);
  const correction = correctionsPrompt(owned, "clip");
  if (correction) paragraphs.push(correction);
  if (lastClip?.reason && !owned.includes(lastClip.reason.trim()) && !lastClip.reason.startsWith(OWNER_CORRECTION_PREFIX)) paragraphs.push(`Correction for this new clip: ${withoutAddresses(lastClip.reason)}`);
  const settingPrompt = paragraphs.length ? `\n\n${paragraphs.join("\n\n")}` : "";
  if (manifest.some((item) => item.source.kind === "avatar_pending")) throw new HttpError(409, NO_AUTO_AVATAR);
  // Correcciones aprendidas de los reportes («Mejoras», `src/server/videos/mejoras/`): van literales al final.
  // Regla del dueño (26/11/2026): salón navideño con tele → encendida con una película de Navidad
  // (genérica si Higgsfield bloqueó el clip anterior); el entorno del dueño manda (`tele-navidad.ts`).
  const tv = christmasTvLine(`${video.videoPrompt ?? ""} ${video.imagePrompt ?? ""}`, {
    ownerRoom: video.environmentPhotoId !== null || manifest.some((item) => item.ownerSelected),
    blockedBefore: await lastWasBlocked(video.id, generationKind),
    seen: await christmasTvSeen(video.id),
  });
  const ownerOrders = `${await learnedSuffix("clip", video.productId)}${(await preferencesFor("clip", { videoId: video.id, tramo: 0 })).text}${phaseOrders(cardPlanOf(analysis.result), "clip", openingPlan ? (openingOnly ? "opening" : "body") : limit == null ? undefined : "opening")}`;
  const language = model === SEEDANCE || video.adaptedFrom ? await getProductFor(user, video.productId).then((p) => p.language, () => "") : "";
  const sound = model === SEEDANCE ? `\n\n${seedanceSound(language)}` : "";
  const countdown = isCountdownTemplate(video.conceptSnapshot) ? countdownClipConstraint(language, revealCorrection([video.note, video.adaptation].filter(Boolean).join("\n"))) : video.adaptedFrom ? await (await import("@/server/videos/adaptation-context")).adaptationCountdownRule(video, "clip", language) : "";
  const physicalAnalysis = analysis.result as PhysicalAnalysis | null;
  const physicalProduct = await getProductFor(user, video.productId);
  if (manifest.some(item => item.backgroundExtras?.length)) basePrompt += ` Background extras must look local to ${physicalProduct.countries.join(", ")}.`;
  const physicalFacts = physicalFactsFor(physicalProduct, physicalAnalysis);
  const physics = physicalProduct.kind === "cancion" ? "" : productPhysicsPrompt(physicalFacts, "clip", physicalAnalysis?.installationShots);
  const openingSegments = segmentPrompt(openingPlan && !openingOnly ? segments.filter(s => s.startS * 1000 >= range.startMs && s.endS * 1000 <= range.endMs).map(s => ({ ...s, startS: (Math.round(s.startS * 1000) - range.startMs) / 1000, endS: (Math.round(s.endS * 1000) - range.startMs) / 1000 })) : segments, openingPlan && !openingOnly ? "body" : "opening");
  const generated = `${countdown ? countdown + "\n\n" : ""}${openingPlan ? `Generate ONLY ${openingOnly ? `the opening 0–${openingPlan.endMs / 1000}` : `the replicated body ${range.startMs / 1000}–${range.endMs / 1000}`}s. Local time 0 corresponds to that range start. Ignore all shots outside this range.\n\n` : ""}${!openingPlan && limit != null ? `The source has been trimmed to the requested prefix, 0 to ${limit}s. Replicate ONLY this prefix; ignore instructions for later shots.\n\n` : ""}${openingPlan ? "" : wholeVideoPreamble(model, video.segmentDurationMs)}${basePrompt + settingPrompt}${openingSegments ? `\n${openingSegments}` : ""}${tv ? `\n\n${tv}` : ""}${productEverywhere(model, manifest, video.variantId !== null)}${physics}\n\n${NO_FLOATING_LOGOS}\n\n${NO_SOURCE_TEXT}${sound}`;
  // Seedance bloqueado por el filtro de Higgsfield con el vídeo de referencia adjunto (vídeo 34, lote 21, 30/11/2026:
  // los 4 intentos con @Video1 bloqueados, los que no lo llevaban pasaron): el reintento va SIN el vídeo de
  // referencia; los [Planos] ya describen cada toma, sus tiempos, la cámara y la acción.
  const withoutSourceVideo = model === SEEDANCE && limit == null && (await lastWasBlocked(video.id, generationKind));
  const scoped = splice ? `Generate ONLY the supplied cropped shot (${splice.startMs / 1000}–${splice.endMs / 1000}s in the full video). Local time 0 is original time ${splice.startMs / 1000}s. Ignore all instructions for shots outside this range. The rest is preserved by splicing. Any frozen tail in the supplied source only meets the provider minimum: finish the requested action within the original shot duration and hold the last frame afterwards.\n\n${generated.replace(wholeVideoPreamble(model, video.segmentDurationMs), "")}` : generated;
  const rawPrompt = prioritizeCorrection(withoutBlacklist(withoutSourceVideo ? withoutVideoReference(`${scoped}${ownerOrders}`) : `${scoped}${ownerOrders}`), [currentReason, correction].filter(Boolean).join("\n\n"));
  const prompt = applyStoreIdentity(rawPrompt, await storeIdentityForVideo(video.id));
  const physicalErrors = checkProductPhysicsPrompt(prompt, physicalFacts, physicalAnalysis?.installationShots);
  if (physicalErrors.length) throw new HttpError(400, physicalErrors.map(issue => issue.message).join(" "), PROMPT_ERROR);
  if (withoutSourceVideo) manifest.splice(0, manifest.length, ...manifest.filter((item) => item.source.kind !== "reference_video"));
  if (model === SEEDANCE) {
    const error = checkVideoPrompt(prompt, manifest).find((issue) => issue.level === "error");
    if (error) throw new HttpError(400, error.message, PROMPT_ERROR);
  } else {
    // Antes de gastar: los números en el prompt entero; las frases, sin las órdenes del dueño (mandan).
    const options = { people: refs.people, importedOpening: refs.importedOpening };
    const errors = [
      ...checkClipPrompt(prompt, manifest, { ...options, phrases: false }),
      ...checkClipPrompt(withoutBlacklist(correction ? generated.replace(correction, "") : generated), manifest, options).filter((issue) => issue.message.startsWith("Frase incompatible")),
    ].filter((issue) => issue.level === "error");
    if (errors.length) throw new HttpError(400, [...new Set(errors.map((issue) => issue.message))].join(" "), PROMPT_ERROR);
  }

  if (video.adaptedFrom) {
    const errors = checkAdaptationPrompt(prompt, manifest, { ...(await adaptationCheckOptions(video, refs.people)), phase: "clip" });
    if (errors.length) throw new HttpError(400, errors.map((issue) => issue.message).join(" "), PROMPT_ERROR);
  }
  const medias: HfMediaRef[] = [];
  // Una a una y en orden: así la numeración de `@ImageN` / `image [N]` es la del manifiesto.
  const openingReferenceEndMs = openingPlan && conceptOpening
    ? Math.min(openingPlan.endMs, ...(video.cutsMs ?? []).filter(c => c > openingPlan.startMs && c < openingPlan.endMs))
    : openingPlan?.endMs;
  for (const item of manifest) {
    const cropRange = splice ?? (openingPlan ? (openingOnly ? { startMs: openingPlan.startMs, endMs: openingReferenceEndMs! } : range) : undefined);
    medias.push(item.source.kind === "reference_video" && (limit != null || splice || openingPlan)
      ? { role: "video_references", value: await referenceWithoutCaptions(video, deps, cropRange ? { range: cropRange, padToMs: correctionSourceMs ?? undefined, takes: openingPlan ? (analysis.result as { referenceTakes?: import("./tomas").ReferenceTake[] } | null)?.referenceTakes : undefined } : { prefix: true }) }
      : openingOnly && item.source.kind === "approved_frame" ? { role: "start_image", value: approvedJobId } : await mediaRef(user, video, item, model, approvedJobId, deps));
  }

  const request = clipRequest(model, splice ? { ...video, segmentDurationMs: correctionSourceMs! } : video, prompt, medias);
  return { request: Object.assign(request, splice ? { correctionSplice: splice } : {}), count: 1, snapshot };
}

/**
 * La réplica con Happy Wan Prime (`happy-wan-replica.ts`): el vídeo fuente entero, las imágenes en orden fijo (frame de
 * apertura, producto, caja, una foto por entorno de varios clips y, detrás, quien entra más tarde y el producto
 * funcionando) y el prompt corto toma por toma. Sin el prompt largo de Wan, que copiaba los fondos de la referencia.
 */
async function happyWanReplicaRequest(ctx: {
  user: AuthUser; video: Video; deps: GenDeps; analysis: import("@/server/videos/analysis").Analysis;
  refs: Awaited<ReturnType<typeof manifestRefsFor>>; approvedJobId: string; limit: number | null; generationKind: "clip" | "clip:2"; currentReason: string;
}): Promise<HfVideoRequest> {
  const { user, video, deps, analysis, refs, approvedJobId, limit, generationKind } = ctx;
  const model = HAPPY_WAN;
  const durationMs = video.segmentDurationMs!;
  const base = clipManifest(video, refs, undefined, model);
  if (base.some((item) => item.source.kind === "avatar_pending")) throw new HttpError(409, NO_AUTO_AVATAR);
  const max = MAX_IMAGE_REFS[model];
  const items: ManifestItem[] = [];
  const add = (source: ManifestItem["source"], role: ManifestItem["role"], extra: Partial<ManifestItem> = {}) => {
    if (items.length >= max) return null;
    const index = items.length + 1;
    const item: ManifestItem = { index, tag: `Image ${index}`, source, role, ...extra };
    items.push(item);
    return item;
  };
  add({ kind: "approved_frame" }, "imagen_aprobada");
  const products = base.filter((item) => item.role === "articulo").map((item) => add(item.source, "articulo")!.index);
  if (!products.length) throw new HttpError(409, "Falta la foto del artículo; el producto debe aparecer siempre.");
  const boxes = base.filter((item) => item.role === "embalaje").map((item) => add(item.source, "embalaje")!.index);
  // Un entorno de varios clips → una foto suya (la del dueño manda; si no, Pinterest de ese sitio).
  const places = await tramosOf(video);
  const manual = (await listReferences(video.id)).filter((ref) => ref.role === "fondo");
  const images = new Map<number, { image: number; owner: boolean }>();
  for (const place of places ?? []) {
    if (place.index === 0 || place.shortPlaces?.length) continue;
    const [source] = await placeSources(video, place, manual);
    const item = source ? add(source, "entorno", { ownerSelected: place.ownerEnvironment || !!video.tramoApprovals?.[`frame:${place.index}`] }) : null;
    if (item) images.set(place.index, { image: item.index, owner: !!item.ownerSelected });
  }
  // Las personas que entran más tarde (las de la apertura ya están en el frame) y el producto funcionando.
  const extraImages: string[] = [];
  for (const item of base.filter((m) => m.role === "avatar" && m.person && !m.person.opening)) {
    const added = add(item.source, "avatar", { person: item.person });
    if (added) extraImages.push(`Image ${added.index} is the identity (face, hair, skin and hands) of the person who appears from ${item.person!.appearances[0]?.startS ?? 0} s (${item.person!.notes.trim().replace(/\.$/, "")}), a different person from Video 1.`);
  }
  const working = refs.photos.find((photo) => photo.role === "funcionamiento");
  if (working) {
    const added = add({ kind: "photo", photoId: working.id }, "funcionamiento");
    if (added) extraImages.push(`Image ${added.index} shows the product working: whenever it works, its effect is exactly that one; never copy its background.`);
  }
  const shots = happyWanShots(video.cutsMs, durationMs, analysis.shots ?? []);
  let prompt = happyWanReplicaPrompt({
    durationMs, shots, places: happyWanPlaces(places, durationMs, images), productImages: products, boxImages: boxes,
    productLook: analysis.productLook, variant: video.variantId !== null, extraImages,
    verb: video.adaptation?.trim() ? "Adapt" : "Replicate",
  });
  // Lo de siempre que manda: la tele navideña, la física del producto, sus correcciones y las órdenes de la tarjeta.
  const tv = christmasTvLine(`${video.videoPrompt ?? ""} ${video.imagePrompt ?? ""}`, {
    ownerRoom: video.environmentPhotoId !== null || items.some((item) => item.ownerSelected),
    blockedBefore: await lastWasBlocked(video.id, generationKind),
    seen: await christmasTvSeen(video.id),
  });
  const product = await getProductFor(user, video.productId);
  const facts = physicalFactsFor(product, analysis);
  const physics = product.kind === "cancion" ? "" : productPhysicsPrompt(facts, "clip", analysis.installationShots);
  const owned = await ownerCorrections(video.id, generationKind);
  const correction = correctionsPrompt(owned, "clip");
  const [lastClip] = await getDb().select({ reason: schema.generations.rejectReason }).from(schema.generations)
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.kind, generationKind))).orderBy(desc(schema.generations.id)).limit(1);
  const system = lastClip?.reason && !owned.includes(lastClip.reason.trim()) && !lastClip.reason.startsWith(OWNER_CORRECTION_PREFIX) ? `Correction for this new clip: ${withoutAddresses(lastClip.reason)}` : "";
  const ownerOrders = `${await learnedSuffix("clip", video.productId)}${(await preferencesFor("clip", { videoId: video.id, tramo: 0 })).text}${phaseOrders(cardPlanOf(analysis), "clip", limit == null ? undefined : "opening")}`;
  prompt = [prompt, tv, physics.trim(), correction, system].filter(Boolean).join("\n\n");
  prompt = applyStoreIdentity(prioritizeCorrection(withoutBlacklist(`${prompt}${ownerOrders}`), [ctx.currentReason, correction].filter(Boolean).join("\n\n")), await storeIdentityForVideo(video.id));
  const physicalErrors = checkProductPhysicsPrompt(prompt, facts, analysis.installationShots);
  if (physicalErrors.length) throw new HttpError(400, physicalErrors.map((issue) => issue.message).join(" "), PROMPT_ERROR);
  const problems = happyWanPromptProblems(prompt, items.length);
  if (problems.length) throw new HttpError(400, problems.join(" "), PROMPT_ERROR);
  const medias: HfMediaRef[] = [{ role: "video_references", value: await referenceWithoutCaptions(video, deps, limit != null ? { prefix: true } : undefined) }];
  for (const item of items) medias.push(await mediaRef(user, video, item, model, approvedJobId, deps));
  return { model, prompt: fitPrompt(prompt), resolution: "720p", duration: wanDurationSeconds(durationMs, model), aspectRatio: "9:16", generateAudio: true, enableThinking: false, medias };
}

/** El prompt de Seedance sin el vídeo de referencia: fuera las frases que citan `@Video1` y una línea que lo dice. */
export function withoutVideoReference(prompt: string): string {
  const stripped = prompt.replace(/[^.\n]*@Video1\b[^.\n]*\.?[ \t]*/g, "").replace(/\n{3,}/g, "\n\n");
  return `There is no reference video: follow the [Planos] below for every shot, its timing, camera and action.\n\n${stripped.trim()}`;
}

/** La entrada de una referencia del manifiesto del clip, subiendo la foto si hace falta (una vez por archivo). */
async function mediaRef(user: AuthUser, video: Video, item: ManifestItem, model: ClipModel, approvedJobId: string, deps: GenDeps): Promise<HfMediaRef> {
  const { source } = item;
  if (source.kind === "functional_frame") {
    const prefix = `competencia/owner-${video.createdBy}/${video.productId}/`;
    if (!source.objectKey.startsWith(prefix) || source.objectKey.includes("..")) throw new HttpError(403, "Evidencia funcional de otro propietario o producto");
    const store = getObjectStore();
    if (!store) throw new HttpError(409, "Falta el almacén de evidencia funcional");
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "functional-ref-"));
    try {
      const target = path.join(dir, "frame.jpg");
      await store.download(source.objectKey, target);
      return { role: "image_references", value: await ensureMedia(video.createdBy, { bytes: await fs.readFile(target), filename: `functional-${source.sourceHash}.jpg`, contentType: "image/jpeg", type: "image" }, deps) };
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  }
  if (source.kind === "reference_video") return { role: "video_references", value: await referenceWithoutCaptions(video, deps) };
  if (source.kind === "environment_frame") return { role: "image_references", value: source.jobId };
  if (source.kind === "approved_frame") {
    // Genjutsu y Wan (con referencias) no admiten `start_image`: la aprobada va como referencia (Codex).
    return { role: model === SEEDANCE && video.frameUse === "start_image" ? "start_image" : "image_references", value: approvedJobId };
  }
  if (source.kind === "photo") {
    const photo = await readProductPhoto(user, source.photoId);
    const file = { bytes: photo.data, filename: `foto-${source.photoId}.${EXTENSIONS[photo.mime] ?? "jpg"}`, contentType: photo.mime, type: "image" as const };
    return { role: "image_references", value: await ensureMedia(video.createdBy, file, deps) };
  }
  if (source.kind === "avatar") {
    const avatar = await readAvatarImage(source.avatarId);
    const file = { bytes: avatar.data, filename: `avatar-${source.avatarId}.${EXTENSIONS[avatar.mime] ?? "jpg"}`, contentType: avatar.mime, type: "image" as const };
    return { role: "image_references", value: await ensureMedia(video.createdBy, file, deps) };
  }
  if (source.kind === "pinterest") {
    const image = await readPinterestImage(source.sha256);
    const file = { bytes: image.data, filename: `pinterest-${source.sha256.slice(0, 16)}.jpg`, contentType: image.mime, type: "image" as const };
    return { role: "image_references", value: await ensureMedia(video.createdBy, file, deps) };
  }
  throw new Error(`Referencia del clip no esperada: ${source.kind}.`);
}

/**
 * El vídeo de referencia (entero o un tramo) siempre sale hacia Higgsfield por `referenceWithoutCaptions`: con sus
 * rótulos difuminados y, tras pasar a otra cuenta de Higgsfield (vídeo 303), subido de nuevo a la cuenta actual.
 */
export { referenceWithoutCaptions } from "./referencia-sin-rotulos";

/**
 * Wan 3.0 Prime copia demasiado la cuenta de referencia (orden de Emmanuel, 06/12/2026, para los vídeos nuevos con
 * este modelo): fondos y personas tienen que cambiar siempre; de la referencia solo quedan acciones, encuadre y ritmo.
 */
export const WAN_NEW_LOOK = "Make it clearly different from the source account: every place is a newly designed location of the same type (different layout, furniture, wall colours, decoration, props and light), never a copy of the source's backgrounds. Every person is a different person from the source, with the face and hair of their image, dressed for their role and place in the scene (never a helmet, cycling or sports gear, a uniform or a costume carried over from a photo unless that role needs it), with different clothing and colours from the source; nobody keeps the look of the source's people. Only the actions, framing, camera motion and timing come from the source video.";

/** La corrección del dueño sigue siendo lo primero; el cambio de fondos y personas va justo después. */
export function wanPrompt(prompt: string): string {
  return prompt.startsWith("OWNER CORRECTION") ? `${prompt}\n\n${WAN_NEW_LOOK}` : `${WAN_NEW_LOOK}\n\n${prompt}`;
}

/** La petición del modelo, con los parámetros que enviaba Codex para cada uno. */
function clipRequest(model: ClipModel, video: Video, prompt: string, medias: HfMediaRef[]): HfVideoRequest {
  const resolution = video.clipResolution as HfVideoRequest["resolution"];
  if (model === "wan3_0_prime" || model === "happy_wan_prime") {
    return { model, prompt: fitPrompt(wanPrompt(prompt)), resolution, duration: wanDurationSeconds(video.segmentDurationMs!, model), aspectRatio: "auto", generateAudio: true, enableThinking: false, medias };
  }
  if (model === "hf_mult_motion_control" || model === "hf_mult_replace_object") return { model, prompt, resolution, medias };
  return {
    model: CLIP_MODEL,
    mode: "omni_reference",
    prompt,
    aspectRatio: "9:16",
    duration: clipDurationSeconds(video.segmentDurationMs!),
    resolution,
    // Siempre con su audio: cuesta lo mismo (36 créditos a 12 s/480p con y sin, cotizado el 30/11/2026).
    generateAudio: true,
    bitrateMode: "high",
    medias,
  };
}

registerRequestBuilder("clip", buildClipRequest);

/** El clip hecho que se sube a 1080p: el aprobado o, si no hay, el último bueno; `null` si no hay. */
async function finishedClip(video: Video): Promise<{ jobId: string } | null> {
  const kind = "clip";
  const results = await getDb()
    .select({ id: schema.generationResults.id, jobId: schema.generationResults.jobId })
    .from(schema.generationResults)
    .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.kind, kind), eq(schema.generations.status, "done"), eq(schema.generationResults.ok, true)))
    .orderBy(desc(schema.generations.id), asc(schema.generationResults.index));
  return results.find((result) => result.id === video.approvedClipResultId) ?? results[0] ?? null;
}

const NO_FINISHED_CLIP = "Todavía no hay clip que subir a 1080p.";

/**
 * Topaz a 1080p sobre el clip hecho (orden de Emmanuel, 24/11/2026: todos los clips a 480p y luego
 * a 1080p, como en Codex, pedido 54): `topaz_video`, 1080p, `aspect_ratio: auto`, mejora `thd-3`,
 * sin interpolación. La entrada es el trabajo del clip: envío directo, sin previsión de créditos.
 */
export const buildUpscaleRequest: RequestBuilder = async (user, video) => {
  requireVideoOwner(user, video);
  const clip = await finishedClip(video);
  if (!clip) throw new HttpError(409, NO_FINISHED_CLIP);
  const request: HfUpscaleRequest = {
    model: "topaz_video",
    prompt: "",
    resolution: "1080p",
    aspectRatio: "auto",
    enhancement: { model: "thd-3", astra_params: null, params: null },
    frameInterpolation: null,
    medias: [{ role: "video_references", value: clip.jobId }],

  };
  return { request, count: 1 };
};

registerRequestBuilder("upscale", buildUpscaleRequest);

// ───────────────────────── Descarga ─────────────────────────

/**
 * Solo direcciones `https:` guardadas y de la red de distribución de Higgsfield (`*.cloudfront.net`,
 * como en las capturas reales), y `data:` en el modo simulado, que no existe en la nube. Así la
 * descarga nunca pide a otro sitio aunque una dirección guardada fuera rara.
 */
export function servableClipUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const { protocol, hostname, username, password, port } = new URL(url);
    if (protocol === "data:") return higgsfieldFakeMode();
    return protocol === "https:" && hostname.endsWith(".cloudfront.net") && !username && !password && port === "";
  } catch {
    return false;
  }
}

/**
 * Qué se descarga del clip de un vídeo que `user` ve: el aprobado o, si no hay (o su dirección no
 * se puede servir, `servableClipUrl`), el último terminado bien. Nombre `<producto>-video-<id>.mp4`.
 */
export async function clipDownload(user: AuthUser, videoId: number): Promise<{ url: string; jobId: string | null; filename: string }> {
  const video = await getVideoFor(user, videoId);
  const product = await getProductFor(user, video.productId);
  const chosen = await downloadableClip(video);
  if (!chosen) throw new HttpError(404, NO_CLIP);
  const { url, jobId } = chosen;
  return { url, jobId, filename: `${fileSlug(product.name, "producto")}-video-${video.id}.mp4` };
}

/**
 * La dirección del clip que se descargaría de un vídeo ya comprobado con `getVideoFor`: el aprobado
 * o, si no hay (o no se puede servir), el último terminado bien; `null` si no hay ninguno.
 */
export async function downloadableClipUrl(video: Video): Promise<string | null> {
  return (await downloadableClip(video))?.url ?? null;
}

/** Como `downloadableClipUrl`, con el trabajo de Higgsfield (para buscar su copia en el almacén propio). */
export async function downloadableClip(video: Video, index = 0): Promise<{ url: string; jobId: string } | null> {
  // `index`: la toma de un vídeo «Desde cero» (`clip:N`); 0 es la de siempre.
  const kind = index === 0 ? "clip" : `clip:${index}`;
  const approvedId = index === 0 ? video.approvedClipResultId : (video.tramoApprovals?.[kind] ?? null);
  const results = await getDb()
    .select({ id: schema.generationResults.id, url: schema.generationResults.url, jobId: schema.generationResults.jobId })
    .from(schema.generationResults)
    .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(
      and(
        eq(schema.generations.videoId, video.id),
        eq(schema.generations.kind, kind),
        eq(schema.generations.status, "done"),
        eq(schema.generationResults.ok, true),
      ),
    )
    .orderBy(desc(schema.generations.id), asc(schema.generationResults.index));
  const approved = results.find((result) => result.id === approvedId);
  const chosen = [approved, ...results].find((result) => result && servableClipUrl(result.url));
  if (!chosen?.url) return null;
  // El montaje y la descarga van con el clip subido a 1080p con Topaz, si ya está (orden de Emmanuel,
  // 24/11/2026); si Topaz no pudo, con el de 480p.
  return (await upscaledOf(video, chosen.jobId, index)) ?? { url: chosen.url, jobId: chosen.jobId };
}

/** La subida a 1080p (Topaz) terminada de ese clip, o `null`. */
async function upscaledOf(video: Video, clipJobId: string, index = 0): Promise<{ url: string; jobId: string } | null> {
  const rows = await getDb()
    .select({ url: schema.generationResults.url, jobId: schema.generationResults.jobId, request: schema.generations.request })
    .from(schema.generationResults)
    .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(
      and(
        eq(schema.generations.videoId, video.id),
        eq(schema.generations.kind, index === 0 ? "upscale" : `upscale:${index}`),
        eq(schema.generations.status, "done"),
        eq(schema.generationResults.ok, true),
      ),
    )
    .orderBy(desc(schema.generations.id));
  const found = rows.find(
    (row) => servableClipUrl(row.url) && (row.request as { medias?: Array<{ value: string }> } | null)?.medias?.[0]?.value === clipJobId,
  );
  return found?.url ? { url: found.url, jobId: found.jobId } : null;
}

/** Tope para que Higgsfield empiece a responder. */
export const CLIP_CONNECT_TIMEOUT_MS = 60_000;
/** Tope de la descarga entera (también mientras pasa el archivo). */
export const CLIP_DOWNLOAD_DEADLINE_MS = 10 * 60 * 1000;
/** Un clip de 30 s a 1080p no llega ni de lejos; más que esto no se reenvía. */
export const MAX_CLIP_BYTES = 500 * 1024 * 1024;
const UNAVAILABLE = "No se pudo descargar el clip de Higgsfield. Inténtalo de nuevo.";
export const CLIP_TOO_BIG = "El clip es demasiado grande para descargarlo.";
export const CLIP_TOO_SLOW = "La descarga del clip ha tardado demasiado.";

/**
 * Deja pasar el archivo y lo corta con error si pasa de `max` bytes (por si no dice su tamaño o
 * miente) o si salta `signal` (el tope de la descarga entera) a mitad. Al cortar se cancela también
 * la descarga de Higgsfield (el error se propaga hacia atrás por la tubería).
 */
function guarded(max: number, signal: AbortSignal): TransformStream<Uint8Array, Uint8Array> {
  let seen = 0;
  let onAbort: (() => void) | null = null;
  const stop = () => {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  };
  // `cancel` (quien descarga cortó) es del estándar y Node 22 lo llama, pero los tipos de TypeScript aún no lo traen.
  const transformer: Transformer<Uint8Array, Uint8Array> & { cancel: () => void } = {
    start(controller) {
      onAbort = () => controller.error(new Error(CLIP_TOO_SLOW));
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    },
    transform(chunk, controller) {
      seen += chunk.byteLength;
      if (seen > max) {
        stop();
        controller.error(new Error(CLIP_TOO_BIG));
      } else controller.enqueue(chunk);
    },
    flush: stop,
    cancel: stop,
  };
  return new TransformStream(transformer);
}

/** Solo para las pruebas: el tramo que vigila el tope de tamaño y de tiempo. */
export const guardedClipStreamForTests = guarded;

/**
 * Pide un clip a su dirección guardada (tiene que pasar `servableClipUrl`): sin seguir
 * redirecciones, con tope hasta que responda y para la descarga entera, y sin pasar de `maxBytes`
 * (por su `Content-Length` y, si no lo dice, contando). Devuelve el cuerpo en flujo y el tamaño a
 * reenviar, solo si viene sin `Content-Encoding` (comprimido, ese tamaño no es el del archivo).
 * Si Higgsfield falla, 502.
 */
export async function openClipStream(
  url: string,
  options: { fetch?: typeof fetch; connectTimeoutMs?: number; deadlineMs?: number; maxBytes?: number } = {},
): Promise<{ body: ReadableStream<Uint8Array>; length: string | null }> {
  if (!servableClipUrl(url)) throw new HttpError(404, NO_CLIP);
  const maxBytes = options.maxBytes ?? MAX_CLIP_BYTES;
  const connect = new AbortController();
  const timer = setTimeout(() => connect.abort(), options.connectTimeoutMs ?? CLIP_CONNECT_TIMEOUT_MS);
  const deadline = AbortSignal.timeout(options.deadlineMs ?? CLIP_DOWNLOAD_DEADLINE_MS);
  let upstream: Response;
  try {
    upstream = await (options.fetch ?? fetch)(url, { signal: AbortSignal.any([connect.signal, deadline]), redirect: "error" });
  } catch {
    throw new HttpError(502, UNAVAILABLE);
  } finally {
    clearTimeout(timer);
  }
  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel().catch(() => {});
    throw new HttpError(502, UNAVAILABLE);
  }
  const declared = upstream.headers.get("content-length");
  const length = declared && /^\d+$/.test(declared) ? declared : null;
  if (length !== null && Number(length) > maxBytes) {
    await upstream.body.cancel().catch(() => {});
    throw new HttpError(502, CLIP_TOO_BIG);
  }
  return {
    body: upstream.body.pipeThrough(guarded(maxBytes, deadline)),
    length: upstream.headers.get("content-encoding") ? null : length,
  };
}
