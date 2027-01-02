import { ERROR_ADAPTACION } from "./adaptar-control";
import { porTomas } from "@/lib/video-por-tomas";
import { DESDE_CERO_ANALYSIS_STOP } from "./desde-cero-analysis-policy";
import { waitedForCredits } from "@/server/videos/credit-rejection";
import { releaseStopPatch, stopPatch, readStop, classifyRecovery, repairAnalysis, BLOCK_REWRITE } from "./paradas";
import { placePhotoQuestions } from "./foto-sitio";
import { referenceReady } from "./reference-state";
import { and, asc, desc, eq, gte, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { enqueueJob } from "@/jobs/boss";
import { getActiveUser, type AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { missingForAnalysis, requestAnalysis } from "@/server/videos/analysis";
import { briefOf } from "@/server/videos/brief";
// Registra los constructores de la imagen (`frame`) y del clip en las generaciones.
import "@/server/videos/frame";
import "@/server/videos/clip";
import { emergencyQuestion } from "@/lib/clip-models";
import { BLOCKED, NO_CREDITS, requestGeneration, type GenDeps, type GenerationKind } from "@/server/videos/generations";
import { kickBatchOfVideo, retryable, stageOf, type Stage } from "@/server/videos/lote";
import { getVideoFor, latestDoneAnalysis, referenceOutdated, requireVideoOwner, withProductNotes, type Video } from "@/server/videos/videos";

/**
 * Flujo automático de un vídeo suelto (sin lote). Regla fija del dueño (23/11/2026): el vídeo va
 * solo de principio a fin, sin avisos ni botones de «¿generar?»:
 *
 *   referencia lista → desglose → imagen inicial (1 por defecto) → [aprobación visual] → clip → montaje
 *
 * La única parada humana rutinaria es mirar la imagen (regla 2 del motor: «tras la aprobación
 * visual, clips y ediciones sin otra ronda»). Fuera de eso solo se para con **una** pregunta
 * concreta y obligatoria que solo el dueño puede resolver (quién sale, falta la foto del artículo,
 * no hay saldo, Higgsfield sin conectar, un fallo que no se repite solo porque cada intento
 * cuesta); se guarda en `videos.auto_stop` y en cuanto se responde (cambiando el vídeo o con
 * «Seguir») continúa sola.
 *
 * El dinero sigue pasando por el núcleo (`requestGeneration`: permisos, envío único y
 * el máximo de regeneraciones); el desglose, por el tope mensual de gasto (`spend.ts`). Los vídeos
 * de un lote los lleva el lote (`lote.ts`), sin presupuesto previo.
 */

export const AUTO_JOB = "video.automatico";

/** Cuántos vídeos sueltos mira como mucho el seguimiento en cada pasada. */
const SWEEP_LIMIT = 50;
/** Un vídeo suelto sin novedades desde hace más que esto ya no lo mira el seguimiento (sí al abrirlo). */
const SWEEP_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

const ACTIVE_ANALYSIS = ["queued", "running", "paused"];

/** Lo que el flujo automático está haciendo con un vídeo, para la pantalla. */
export type AutoStatus =
  /** De un lote: lo lleva el lote. */
  | { state: "lote" }
  /** Vídeo de antes del flujo automático que aún no ha abierto quien lo creó. */
  | { state: "off" }
  | { state: "error"; text: string }
  /** Algo en marcha o a punto de pedirse. */
  | { state: "working"; step: "desglose" | "imagen" | "clip" | "montaje" }
  /** La imagen espera la aprobación visual. */
  | { state: "review" }
  /** Parado con una sola pregunta obligatoria (`retry`: se resuelve con «Seguir»). */
  | { state: "question"; text: string; retry: boolean; placePhotoKey?: string }
  /** Montado. */
  | { state: "done" };

type Generation = typeof schema.generations.$inferSelect;

async function generationsOf(videoId: number): Promise<{ frames: Generation[]; clips: Generation[]; upscales: Generation[] }> {
  const rows = await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, videoId)).orderBy(asc(schema.generations.id));
  const of = (base: "frame" | "clip" | "upscale") => rows.filter((g) => g.kind === base);
  return { frames: of("frame"), clips: of("clip"), upscales: of("upscale") };
}

/**
 * Solo las generaciones únicas del vídeo: los sufijos históricos no bloquean el avance.
 */
async function placesOf(video: Video): Promise<Array<{ index: number; frameIndex?: number; video: Video; frames: Generation[]; clips: Generation[]; upscales: Generation[] }>> {
  // «Desde cero» (`desde-cero.ts`): una imagen, un clip y un Topaz por toma.
  {
    const { currentShots, shotVideo, shotKind } = await import("@/server/videos/desde-cero");
    const shots = await currentShots(video);
    if (shots) {
      const rows = await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, video.id)).orderBy(asc(schema.generations.id));
      const { shotSourceIndex, sceneIndexOf } = await import("./tomas");
      return shots.map((_, index) => ({ index, source: porTomas(video.kind) ? shotSourceIndex(shots, index) : index }))// La toma desactivada (el «resto» de una réplica con apertura aparte, vídeo 10 de BecherWacht) no se produce, como en el lote.
        .filter(item => item.index === item.source && !shots[item.index].disabled).map(({ index }) => {
        const of = (base: "frame" | "clip" | "upscale") => rows.filter((g) => g.kind === shotKind(base, base === "frame" ? sceneIndexOf(shots, index) : index));
        return { index, frameIndex: sceneIndexOf(shots, index), video: index === 0 && !porTomas(video.kind) ? video : shotVideo(video, shots, index), frames: of("frame"), clips: of("clip"), upscales: of("upscale") };
      });
    }
  }
  return [{ index: 0, video, ...(await generationsOf(video.id)) }];
}

/** El tipo de generación de un sitio o toma (`frame` en el primero, `frame:N` en los demás). */
const kindAt = (base: "frame" | "clip" | "upscale", index: number): GenerationKind => (index === 0 ? base : `${base}:${index}`) as GenerationKind;

/** Un fallo se queda parado hasta «Seguir» (cada intento cuesta): por eso la fecha de corte es el principio de los tiempos. */
const NEVER = new Date(0);

const frameStageOf = (video: Video, frames: Generation[]): Stage => stageOf(frames, video.approvedFrameResultId !== null, NEVER);
const clipStageOf = (clips: Generation[]): Stage => stageOf(clips, false, NEVER);

async function stop(videoId: number, reason: string): Promise<void> {
  await getDb().update(schema.videos).set({ ...stopPatch(reason.startsWith("No tienes créditos suficientes") ? "saldo" : "fallo_con_coste", `${reason} ¿Quieres repetirlo? El nuevo intento cuesta créditos.`) }).where(eq(schema.videos.id, videoId));
}

/** Respuestas del núcleo que solo dicen «aún no»: se vuelve a mirar en la siguiente pasada. */
function isWait(error: HttpError): boolean {
  if (error.status !== 409) return false;
  // «Buscando referencias de Pinterest…» / «No se encontraron referencias de Pinterest…»: se están
  // buscando (regla fija: la imagen nunca va sin ellas); en la siguiente pasada ya estarán.
  return ["Preparando la imagen corregida del tramo", "Ya hay", "Estamos comprobando", "El vídeo ha cambiado", "Buscando referencias de Pinterest", "No se encontraron referencias de Pinterest", "Esperando al Mac del dueño"].some(
    (start) => error.message.startsWith(start),
  );
}

/**
 * Pide directamente la siguiente ronda de `kind`. Con algo que solo el dueño
 * puede arreglar (400, Higgsfield sin conectar…), se para con ese motivo; sin enviar nada.
 */
async function requestAuto(user: AuthUser, video: Video, kind: GenerationKind, deps: GenDeps): Promise<void> {
  if (porTomas(video.kind)) {
    const [current] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, video.id));
    if (!current || readStop(current.autoStop) || current.ownerRedo) return;
  }
  try {
    await requestGeneration(user, video.id, kind, {}, deps);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    if (isWait(error)) return;
    // Un prompt interno con errores se repara con el error como corrección y espera entre intentos.
    if (error.code === "higgsfield_connect") {
      await getDb().update(schema.videos).set(stopPatch("conexion", error.message)).where(eq(schema.videos.id, video.id));
      return;
    }
    if (["analysis", "model"].includes(classifyRecovery(error.message, error.code))) {
      const repairing = await repairAnalysis(user, video.id, error.message);
      if (porTomas(video.kind) && !repairing) await stop(video.id, `La preparación sigue fallando: ${error.message.slice(0, 400)}`);
    }
  }
}

/** El vídeo suelto y quien lo creó (activo), si el flujo automático lo lleva; si no, `null`. */
async function autoVideo(videoId: number): Promise<{ user: AuthUser; video: Video } | null> {
  const [row] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, videoId));
  if (!row || row.ownerRedo || row.batchId !== null || row.autoSince === null || readStop(row.autoStop)) return null;
  if (row.autoStop) await getDb().update(schema.videos).set(releaseStopPatch()).where(and(eq(schema.videos.id, row.id), eq(schema.videos.autoStop, row.autoStop)));
  const user = await getActiveUser(row.createdBy);
  if (!user) return null;
  try {
    return { user, video: await getVideoFor(user, videoId) };
  } catch (error) {
    if (error instanceof HttpError) return null;
    throw error;
  }
}

/**
 * Un paso del flujo automático de un vídeo suelto: pide lo siguiente que toque y vuelve. Se puede
 * repetir sin miedo (cada paso se decide por lo que hay en la base de datos; el núcleo no apunta
 * dos generaciones, ni hay dos desgloses ni dos montajes a la vez). `deps`: Higgsfield simulado.
 */
export async function advanceVideo(videoId: number, deps: GenDeps = {}): Promise<void> {
  const found = await autoVideo(videoId);
  if (!found) return;
  const { user, video } = found;
  if (video.review && ["reparando", "no_cumple"].includes(video.review.status)) return;

  // 1. Referencia y lo obligatorio (quién sale, la foto del artículo, la adaptación): lo pregunta la pantalla.
  if (!referenceReady(video) || referenceOutdated(video)) return;
  const brief = briefOf(await withProductNotes(video));
  if ((await missingForAnalysis(user, video, brief)) !== null) return;

  const functional = await (await import("@/server/videos/functional-dependency")).ensureVideoFunctionalKnowledge(video);
  if (!functional.ready) return;

  // 2. Desglose: sin uno que valga para esta referencia y estas indicaciones, se pide (una vez).
  const [latest] = await getDb()
    .select({ status: schema.videoAnalyses.status })
    .from(schema.videoAnalyses)
    .where(eq(schema.videoAnalyses.videoId, video.id))
    .orderBy(desc(schema.videoAnalyses.version))
    .limit(1);
  if (latest && ACTIVE_ANALYSIS.includes(latest.status)) return;
  const done = await latestDoneAnalysis(video);
  if (!done || done.staleReason !== null) {
    // El desglose fallido se repara con espera; nunca se le pide resolverlo al dueño.
    if (latest?.status === "failed") {
      await repairAnalysis(user, video.id, "Rehacer el desglose fallido con el error anterior como corrección.");
      return;
    }
    try {
      await requestAnalysis(user, video.id);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      console.warn(`[videos] Desglose ${video.id}: espera y reintento`, error.message);
    }
    return;
  }

  // Un frame, un clip con la fuente entera y un Topaz.
  const places = await placesOf(video);
  const busy = places.some((p) => p.frames.concat(p.clips, p.upscales).some((g) => ["intent", "submitting", "submitted", "unknown"].includes(g.status)));

  const creditFailure = places.flatMap((p) => p.frames.concat(p.clips, p.upscales)).find((g) => g.status === "not_sent" && g.error?.startsWith("No tienes créditos suficientes"));
  if (creditFailure) return stop(video.id, creditFailure.error!);

  // 3. Genera todas las imágenes de escena sin esperar aprobaciones intermedias.
  for (const place of places.filter((place, i) => places.findIndex(p => (p.frameIndex ?? 0) === (place.frameIndex ?? 0)) === i)) {
    const frame = frameStageOf(place.video, place.frames);
    if (frame === "need") {
      if (!porTomas(video.kind)) return busy ? undefined : requestAuto(user, video, kindAt("frame", place.frameIndex ?? 0), deps);
      await requestAuto(user, video, kindAt("frame", place.frameIndex ?? 0), deps);
      continue;
    }
    if (frame === "failed" && place.frames.at(-1)?.status === "not_sent") {
      const last = place.frames.at(-1)!;
      if (porTomas(video.kind) && !retryable(place.frames, video)) return stop(video.id, last.error ?? "El envío de la imagen falla repetidamente.");
      if (last.recheckUntil && last.recheckUntil > new Date()) {
        if (porTomas(video.kind)) continue;
        return;
      }
      if (Date.now() - (last.finishedAt ?? last.intentAt).getTime() >= 30_000) await requestAuto(user, video, kindAt("frame", place.frameIndex ?? 0), deps);
      if (porTomas(video.kind)) continue;
      return;
    }
    if (frame === "failed" && place.frames.at(-1)?.error === BLOCKED) {
      if (!await repairAnalysis(user, video.id, BLOCK_REWRITE, `sys:bloqueo-${place.frames.at(-1)!.id}`)) await requestAuto(user, video, kindAt("frame", place.frameIndex ?? 0), deps);
      if (porTomas(video.kind)) continue;
      return;
    }
    if (frame === "failed" || frame === "maxed") return stop(video.id, frameStopReason(frame, place.frames));
  }
  if (places.some(p => frameStageOf(p.video, p.frames) !== "approved")) return;

  // 4. Clips por entorno, en cuanto el frame está aprobado.
  for (const place of places) {
    const clip = clipStageOf(place.clips);
    if (clip === "need") {
      if (emergencyQuestion(video, (done.result as import("./analysis").Analysis | null)?.cardPlan?.segments)) return;
      if (!porTomas(video.kind)) return busy ? undefined : requestAuto(user, video, kindAt("clip", place.index), deps);
      await requestAuto(user, video, kindAt("clip", place.index), deps);
      continue;
    }
    if (clip === "failed" && place.clips.at(-1)?.status === "not_sent") {
      const last = place.clips.at(-1)!;
      if (porTomas(video.kind) && !retryable(place.clips, video)) return stop(video.id, last.error ?? "El envío del clip falla repetidamente.");
      if (last.recheckUntil && last.recheckUntil > new Date()) {
        if (porTomas(video.kind)) continue;
        return;
      }
      if (Date.now() - (last.finishedAt ?? last.intentAt).getTime() >= 30_000) await requestAuto(user, video, kindAt("clip", place.index), deps);
      if (porTomas(video.kind)) continue;
      return;
    }
    if (clip === "failed" && place.clips.at(-1)?.error === BLOCKED) {
      if (!await repairAnalysis(user, video.id, BLOCK_REWRITE, `sys:bloqueo-${place.clips.at(-1)!.id}`)) await requestAuto(user, video, kindAt("clip", place.index), deps);
      if (porTomas(video.kind)) continue;
      return;
    }
    if (clip === "failed" || clip === "maxed") return stop(video.id, clipStopReason(clip, place.clips));
  }
  if (places.some((place) => clipStageOf(place.clips) !== "done")) return;

  // 5. Subida a 1080p con Topaz (orden de Emmanuel, 24/11/2026, como Codex: antes del montaje). Un
  // fallo se repite solo; tras 3, se monta con el de 480p.
  if (video.editStatus !== null) return;
  for (const place of places) {
    const lastUpscale = place.upscales.at(-1);
    if (lastUpscale && ["intent", "submitting", "submitted", "unknown"].includes(lastUpscale.status)) {
      if (porTomas(video.kind)) continue;
      return;
    }
    const failedUpscales = place.upscales.filter((g) => (g.status === "failed" || g.status === "not_sent") && !waitedForCredits(g)).length;
    if (lastUpscale?.status !== "done" && failedUpscales < 3) {
      if (!porTomas(video.kind)) return busy ? undefined : requestAuto(user, video, kindAt("upscale", place.index), deps);
      await requestAuto(user, video, kindAt("upscale", place.index), deps);
    }
  }

  if (porTomas(video.kind) && places.some(p => p.upscales.at(-1)?.status !== "done" && p.upscales.filter(g => ["failed", "not_sent"].includes(g.status) && !waitedForCredits(g)).length < 3)) return;

  // 6. Montaje, en cuanto el clip está subido (una vez: «Volver a montar» es cosa de la persona).
  const { startEdit, ALREADY_RUNNING } = await import("@/server/videos/edits");
  try {
    await startEdit(user, video.id);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    if (error.message !== ALREADY_RUNNING && ["analysis", "model"].includes(classifyRecovery(error.message, error.code))) await repairAnalysis(user, video.id, error.message);
  }
}

function frameStopReason(stage: Stage, frames: Generation[]): string {
  if (stage === "maxed") return "La imagen ha agotado sus intentos automáticos.";
  return frames.at(-1)?.error ?? "Higgsfield no ha podido generar la imagen.";
}

function clipStopReason(stage: Stage, clips: Generation[]): string {
  if (stage === "maxed") return "El clip ha agotado sus intentos automáticos.";
  return clips.at(-1)?.error ?? "Higgsfield no ha podido generar el clip.";
}

// ───────────────────────── Avisar, armar y seguir ─────────────────────────

/** Encola un paso del flujo automático de un vídeo suelto, o avisa a su lote. Nunca lanza. */
export async function kickVideo(videoId: number): Promise<void> {
  try {
    const [row] = await getDb()
      .select({ batchId: schema.videos.batchId, createdBy: schema.videos.createdBy, productId: schema.videos.productId, autoSince: schema.videos.autoSince })
      .from(schema.videos)
      .where(eq(schema.videos.id, videoId));
    if (!row) return;
    if (row.batchId !== null) return await kickBatchOfVideo(videoId);
    if (row.autoSince === null) return;
    await enqueueJob(AUTO_JOB, { userId: row.createdBy, productId: row.productId }, { videoId });
  } catch (error) {
    console.error(`[videos] No se pudo avisar al flujo automático del vídeo ${videoId}:`, error);
  }
}

/** Tras terminar una generación: el vídeo (o su lote) sigue sin esperar al seguimiento. Nunca lanza. */
export async function kickVideoOfGeneration(generationId: number): Promise<void> {
  try {
    const [row] = await getDb().select({ videoId: schema.generations.videoId }).from(schema.generations).where(eq(schema.generations.id, generationId));
    if (row) await kickVideo(row.videoId);
  } catch (error) {
    console.error(`[videos] No se pudo avisar del final de la generación ${generationId}:`, error);
  }
}

/** Tras un desglose: el vídeo sigue solo. Nunca lanza. */
export async function kickVideoOfAnalysis(analysisId: number): Promise<void> {
  try {
    const [row] = await getDb().select({ videoId: schema.videoAnalyses.videoId }).from(schema.videoAnalyses).where(eq(schema.videoAnalyses.id, analysisId));
    if (row) await kickVideo(row.videoId);
  } catch (error) {
    console.error(`[videos] No se pudo avisar del final del desglose ${analysisId}:`, error);
  }
}

/**
 * Al abrir un vídeo suelto de antes del flujo automático, quien lo creó lo pone a andar solo
 * (así publicar no gasta créditos en vídeos viejos que nadie mira). Nunca lanza.
 */
export async function armOnOpen(user: AuthUser, videoId: number): Promise<void> {
  try {
    const armed = await getDb()
      .update(schema.videos)
      .set({ autoSince: new Date() })
      .where(and(eq(schema.videos.id, videoId), eq(schema.videos.createdBy, user.id), isNull(schema.videos.batchId), isNull(schema.videos.autoSince)))
      .returning({ id: schema.videos.id });
    if (armed.length > 0) await kickVideo(videoId);
  } catch (error) {
    console.error(`[videos] No se pudo poner en automático el vídeo ${videoId}:`, error);
  }
}

/**
 * «Seguir»: la respuesta a la pregunta con la que se paró (recargó saldo, quiere reintentar un
 * fallo…). Quita la parada y pide el paso siguiente, también lo que falló. Solo quien creó el vídeo.
 */
export async function resumeVideo(user: AuthUser, videoId: number, deps: GenDeps = {}): Promise<void> {
  const video = await getVideoFor(user, videoId);
  requireVideoOwner(user, video);
  if (video.batchId !== null) return kickBatchOfVideo(video.id);
  if (porTomas(video.kind) && readStop(video.autoStop)?.text === DESDE_CERO_ANALYSIS_STOP) {
    const [last] = await getDb().select({ id: schema.videoAnalyses.id }).from(schema.videoAnalyses)
      .where(eq(schema.videoAnalyses.videoId, video.id)).orderBy(desc(schema.videoAnalyses.id)).limit(1);
    const key = "sys:desglose-desde-cero-reanudar";
    await getDb().update(schema.videos).set({ ownerAnswers: [...video.ownerAnswers.filter(a => a.key !== key),
      { key, question: "Reintentar el desglose", answer: String(last?.id ?? 0), inBrief: false }] }).where(eq(schema.videos.id, video.id));
  }
  await getDb().update(schema.generations).set({ error: null })
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.status, "not_sent"), eq(schema.generations.error, NO_CREDITS)));
  await getDb().update(schema.videos).set({ ...releaseStopPatch(), autoSince: video.autoSince ?? new Date() }).where(eq(schema.videos.id, video.id));
  const found = await autoVideo(video.id);
  if (!found) return;
  // Un fallo que ya se dio por visto: se pide otra ronda directamente (el núcleo pone el máximo de rondas).
  for (const place of await placesOf(found.video)) {
    if (frameStageOf(place.video, place.frames) === "failed") return requestAuto(found.user, found.video, kindAt("frame", place.frameIndex ?? 0), deps);
    if (place.video.approvedFrameResultId !== null && clipStageOf(place.clips) === "failed") {
      return requestAuto(found.user, found.video, kindAt("clip", place.index), deps);
    }
  }
  await advanceVideo(video.id, deps);
}

/** Cualquier cambio de quien creó el vídeo responde a la pregunta con la que se paró: sigue solo. */
export async function clearStop(videoId: number): Promise<void> {
  await getDb().update(schema.videos).set({ ...releaseStopPatch() }).where(and(eq(schema.videos.id, videoId), isNotNull(schema.videos.autoStop)));
}

/** Para el seguimiento de cada minuto: un paso de cada vídeo suelto que va solo y no ha terminado. */
export async function advanceSoloVideos(now: Date = new Date(), deps: GenDeps = {}): Promise<void> {
  const rows = await getDb()
    .select({ id: schema.videos.id })
    .from(schema.videos)
    .where(
      and(
        isNull(schema.videos.batchId),
        isNotNull(schema.videos.autoSince),
        or(isNull(schema.videos.editStatus), eq(schema.videos.editStatus, "fallido")),
        sql`(${schema.videos.referenceStatus} = 'ready' or ((${schema.videos.kind} = 'desde_cero' or ${schema.videos.conceptSnapshot} is not null) and ${schema.videos.referenceStatus} = 'not_required'))`,
        gte(sql`greatest(${schema.videos.updatedAt}, ${schema.videos.autoSince})`, new Date(now.getTime() - SWEEP_WINDOW_MS)),
      ),
    )
    .orderBy(desc(schema.videos.updatedAt))
    .limit(SWEEP_LIMIT);
  for (const { id } of rows) {
    try {
      await advanceVideo(id, deps);
    } catch (error) {
      console.error(`[videos] No se pudo avanzar el vídeo ${id}:`, error);
    }
  }
}

// ───────────────────────── Para la pantalla ─────────────────────────

/** Qué está haciendo el flujo automático con un vídeo (no pide nada). */
export async function autoStatusOf(user: AuthUser, video: Video): Promise<AutoStatus> {
  if (video.batchId !== null) return { state: "lote" };
  if (video.autoSince === null) return { state: "off" };
  const parada = readStop(video.autoStop);
  if (parada?.text.startsWith(ERROR_ADAPTACION)) return { state: "error", text: parada.text };
  if (video.autoStop !== null) return { state: "question", text: readStop(video.autoStop)?.text ?? video.autoStop, retry: true };
  if (video.review && ["pendiente", "reparando"].includes(video.review.status)) return { state: "working", step: "montaje" };
  if (video.editStatus === "hecho") return { state: "done" };
  // Un montaje fallido no se queda como «montando»: se ve el motivo y se puede repetir.
  if (video.editStatus === "fallido") return { state: "working", step: "montaje" };
  if (video.editStatus !== null) return { state: "working", step: "montaje" };
  if (!referenceReady(video) || referenceOutdated(video)) return { state: "working", step: "desglose" };
  const missing = await missingForAnalysis(user, video, briefOf(await withProductNotes(video)));
  if (missing) return { state: "question", text: missing, retry: false };
  const done = await latestDoneAnalysis(video);
  if (!done || done.staleReason !== null) {
    const [latest] = await getDb()
      .select({ status: schema.videoAnalyses.status, error: schema.videoAnalyses.error })
      .from(schema.videoAnalyses)
      .where(eq(schema.videoAnalyses.videoId, video.id))
      .orderBy(desc(schema.videoAnalyses.version))
      .limit(1);
    // Se resuelve con «Repetir desglose», en el propio paso.
    if (latest?.status === "failed") return { state: "working", step: "desglose" };
    return { state: "working", step: "desglose" };
  }
  const places = await placesOf(video);
  for (const place of places) {
    const frame = frameStageOf(place.video, place.frames);
    if (frame === "failed" || frame === "maxed") return { state: "question", text: frameStopReason(frame, place.frames), retry: frame === "failed" };
  }
  const frames = places.map((place) => frameStageOf(place.video, place.frames));
  // Las imágenes de todos los sitios se revisan juntas.
  if (frames.some((f) => f === "done") && frames.every((f) => f === "done" || f === "approved")) return { state: "review" };
  const [missingPlace] = places.some((place) => clipStageOf(place.clips) !== "done") ? await placePhotoQuestions(video.id) : [];
  if (missingPlace) return { state: "question", text: missingPlace.text, retry: false, placePhotoKey: missingPlace.key };
  if (frames.some((f) => f !== "approved")) return { state: "working", step: "imagen" };
  for (const place of places) {
    const clip = clipStageOf(place.clips);
    if (clip === "failed" || clip === "maxed") return { state: "question", text: clipStopReason(clip, place.clips), retry: clip === "failed" };
  }
  if (places.some((place) => clipStageOf(place.clips) !== "done")) return { state: "working", step: "clip" };
  return { state: "working", step: "montaje" };
}
