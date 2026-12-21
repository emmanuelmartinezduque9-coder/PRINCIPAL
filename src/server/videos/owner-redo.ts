import { porTomas } from "@/lib/video-por-tomas";
import { releaseStopPatch, stopPatch, readStop, classifyRecovery, completedRedoPatch, failedRedoPatch, repairAnalysis, BLOCK_REWRITE } from "./paradas";
import { waitedForCredits } from "@/server/videos/credit-rejection";
import { batchPaused } from "@/server/videos/batch-pause";
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getActiveUser, type AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getProductFor } from "@/server/products";
import { getVideoFor, requireVideoOwner } from "@/server/videos/videos";
import { BLOCKED, MAX_REASON, NO_CREDITS, generationLock, rejectRound, requestGeneration, SYSTEM_REJECT_PREFIX, type GenDeps, type GenerationGuard, type GenerationKind } from "@/server/videos/generations";
import { ALREADY_RUNNING, queueEdit } from "@/server/videos/edits";
import { MAX_UPSCALE_ATTEMPTS } from "@/server/videos/lote";
import { getBatchFor } from "@/server/videos/batches";
import { correctionRange } from "./correccion-tramo";
import { grupoDeHistoria, ISOLATED_SHOT_BASE, pairAt, shotSourceIndex, type ShotPlace } from "./tomas";

/** Índices de fuentes Seedance afectados, sin volver a pedir las tomas restantes. */
export function correctionClipIndices(text: string, shots: ShotPlace[], durationMs: number): number[] {
  if (shots[0]?.historia) durationMs = Math.round(shots.at(-1)!.endS * 1000);
  const cortes = shots.slice(1).map(shot => Math.round(shot.startS * 1000));
  const range = correctionRange(text, cortes, durationMs);
  const porTiempo = shots[0]?.historia && range && correctionRange(text, cortes, durationMs, true);
  if (shots[0]?.historia) return [...new Set(shots.flatMap((t, i) => {
    if (range && (t.startS * 1000 >= range.endMs || t.endS * 1000 <= range.startMs)) return [];
    const grupo = grupoDeHistoria(shots, i);
    const entero = !porTiempo || !range || grupo.every(j => shots[j].startS * 1000 >= range.startMs && shots[j].endS * 1000 <= range.endMs);
    return [entero ? grupo[0] : ISOLATED_SHOT_BASE + i];
  }))];
  return [...new Set(shots.flatMap((shot, index) => !range || shot.startS * 1000 < range.endMs && shot.endS * 1000 > range.startMs ? [pairAt(shots, index) || shotSourceIndex(shots, index) !== index ? ISOLATED_SHOT_BASE + index : index] : []))];
}

/**
 * La inicia quien creó el vídeo, dueño o colaborador (mismos permisos, orden de Emmanuel del 16/12/2026), desde la
 * tarjeta o la revisión de imágenes; el avance automático no la solicita.
 * Sin límite de rondas. Sin motivo nuevo («Volver a generar» tras rechazar él la imagen, orden de Emmanuel del
 * 29/11/2026), el intento nuevo lleva el motivo con el que la rechazó.
 */
export async function redoFromCard(user: AuthUser, batchId: number | null, videoId: number, kind: unknown, reason: unknown, deps: GenDeps = {}) {
  if (kind === "frame" && typeof reason === "object" && reason !== null && "sceneIndex" in reason) {
    const correction = reason as { sceneIndex: number; text: string };
    const video = await getVideoFor(user, videoId);
    requireVideoOwner(user, video);
    if (!porTomas(video.kind) || video.batchId !== batchId) throw new HttpError(400, "Escena no válida.");
    const { currentShots, shotKind } = await import("./desde-cero");
    const shots = await currentShots(video);
    if (!shots?.some(s => s.sceneIndex === correction.sceneIndex)) throw new HttpError(400, "Escena no válida.");
    const frameKind = shotKind("frame", correction.sceneIndex);
    const { rejectFrame } = await import("./frame");
    const [last] = await getDb().select().from(schema.generations).where(and(eq(schema.generations.videoId, videoId), eq(schema.generations.kind, frameKind))).orderBy(desc(schema.generations.id)).limit(1);
    if (!last) throw new HttpError(409, "Todavía no hay imagen que corregir.");
    await rejectFrame(user, videoId, correction.text, frameKind, async (tx) => {
      const [current] = await tx.select().from(schema.videos).where(eq(schema.videos.id, videoId));
      if (current.ownerRedo) throw new HttpError(409, "Ya hay una corrección en marcha.");
      const active = await tx.select().from(schema.generations).where(eq(schema.generations.videoId, videoId)).orderBy(asc(schema.generations.id));
      if (active.some(g => ["intent", "submitting", "submitted", "unknown"].includes(g.status))) throw new HttpError(409, "Ya hay una generación en marcha.");
      await tx.update(schema.videos).set({ ownerRedo: { kind: "frame", sceneIndex: correction.sceneIndex, afterId: last.id }, autoSkipped: false, ...releaseStopPatch() }).where(eq(schema.videos.id, videoId));
    });
    await advanceOwnerRedo(videoId, deps);
    return;
  }
  const video = await getVideoFor(user, videoId);
  requireVideoOwner(user, video);
  if (video.batchId !== batchId) throw new HttpError(404, "Vídeo fuera del lote.");
  if (kind !== "frame" && kind !== "clip") throw new HttpError(400, "Elige imagen o vídeo.");
  // Pide otro modo o modelo para todo el vídeo («en modo replicar con Wan 3.0 Prime»): se cambia como en la tarjeta,
  // no se rehacen las tomas con el modo viejo (Vídeo 80 de EisWerk, 08/12/2026).
  const asked = typeof reason === "string" ? reason.trim() : "";
  const { applyModeChange, requestedModeChange, wholeVideoChange } = await import("./cambio-modo");
  const change = wholeVideoChange(video, requestedModeChange(asked), asked);
  if (change) {
    await applyModeChange(user, video, change, asked);
    return;
  }
  if (video.ownerRedo) throw new HttpError(409, "Ya hay una petición manual en marcha.");
  if (kind === "clip" && !video.approvedFrameResultId) throw new HttpError(409, "Aprueba primero la imagen.");
  const all = await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, videoId)).orderBy(asc(schema.generations.id));
  if (all.some((g) => ["intent", "submitting", "submitted", "unknown"].includes(g.status))) throw new HttpError(409, "Ya hay una generación en marcha.");
  const typed = typeof reason === "string" ? reason.trim() : "";
  let targetKind: GenerationKind = kind;
  let clipIndices: number[] | undefined;
  let correctionShots: ShotPlace[] | null = null;
  if (kind === "clip" && porTomas(video.kind)) {
    const { currentShots, shotKind } = await import("./desde-cero");
    const shots = await currentShots(video);
    if (!shots?.length) throw new HttpError(409, "Haz primero el desglose.");
    correctionShots = shots;
    clipIndices = correctionClipIndices(typed, shots, video.segmentDurationMs ?? 0);
    targetKind = shotKind("clip", clipIndices[0] ?? 0);
  }
  const rootKind = (index: number): GenerationKind => {
    const source = index >= ISOLATED_SHOT_BASE && correctionShots ? shotSourceIndex(correctionShots, index - ISOLATED_SHOT_BASE) : index;
    return source ? `clip:${source}` : "clip";
  };
  const rejectKind = all.some(g => g.kind === targetKind) ? targetKind : clipIndices ? rootKind(clipIndices[0]) : targetKind;
  const last = all.filter((g) => g.kind === rejectKind).at(-1);
  if (!last) throw new HttpError(409, "Todavía no hay una ronda que rehacer.");
  const text = typed || last.rejectReason?.trim() || "";
  if (!text || text.length > MAX_REASON) throw new HttpError(400, `Escribe qué quieres cambiar (máximo ${MAX_REASON} caracteres).`);
  // El rechazo y la intención manual quedan bajo el mismo cerrojo que las generaciones.
  const reserve: GenerationGuard = async (tx) => {
    const [current] = await tx.select().from(schema.videos).where(eq(schema.videos.id, videoId));
    if (current.ownerRedo) throw new HttpError(409, "Ya hay una petición manual en marcha.");
    const active = await tx.select().from(schema.generations).where(eq(schema.generations.videoId, videoId)).orderBy(asc(schema.generations.id));
    if (active.some((g) => ["intent", "submitting", "submitted", "unknown"].includes(g.status))) throw new HttpError(409, "Ya hay una generación en marcha.");
    if (kind === "frame") {
      const clip = active.filter((g) => g.kind === "clip").at(-1);
      if (clip && !clip.rejectReason) await tx.update(schema.generations).set({ rejectReason: `${SYSTEM_REJECT_PREFIX}apertura rehecha por el dueño` }).where(eq(schema.generations.id, clip.id));
      await tx.delete(schema.videoPinterestRefs).where(and(eq(schema.videoPinterestRefs.videoId, videoId), eq(schema.videoPinterestRefs.tramo, 0)));
    }
    if (clipIndices) {
      const selectedKinds = clipIndices.map(index => index ? `clip:${index}` : "clip");
      for (const selectedKind of selectedKinds) {
        const selected = active.filter(g => g.kind === selectedKind).at(-1);
        if (selected) await tx.update(schema.generations).set({ rejectReason: text }).where(eq(schema.generations.id, selected.id));
      }
      const approvals = { ...current.tramoApprovals };
      for (const index of clipIndices) delete approvals[index ? `clip:${index}` : "clip"];
      await tx.update(schema.videos).set({ tramoApprovals: approvals }).where(eq(schema.videos.id, videoId));
    }
    // Un montaje anterior en cola o trabajando ya no puede publicar el clip sustituido.
    await tx.update(schema.editRuns).set({ status: "failed", error: "Sustituido por la petición manual del dueño.", finishedAt: new Date() })
      .where(and(eq(schema.editRuns.videoId, videoId), inArray(schema.editRuns.status, ["queued", "running"])));
    await tx.update(schema.videos).set({ ownerRedo: { kind, afterId: Math.max(...all.map(g => g.id)), ...(clipIndices ? { clipIndices, clipCorrection: text } : {}) }, autoSkipped: false, ...releaseStopPatch(),
      ...(kind === "frame" ? { approvedFrameResultId: null } : {}),
      approvedClipResultId: null, editStatus: null, editRunId: null, updatedAt: new Date() }).where(eq(schema.videos.id, videoId));
  };
  if (rejectKind !== targetKind) {
    // Primera corrección aislada: la fuente compartida sigue siendo buena para la toma vecina.
    await getDb().transaction(async tx => { await generationLock(tx, videoId); await reserve(tx, video); });
  } else await rejectRound(user, videoId, rejectKind, text, { guard: reserve });
  const batch = batchId === null ? null : await getBatchFor(user, batchId);
  const maxPause = batch?.status === "pausado" && batch.pause?.videoId === videoId && batch.pause.reason.includes("llegado al máximo");
  if (batch && (maxPause || ["listo", "montado"].includes(batch.status))) {
    await getDb().update(schema.batches).set({ status: kind === "frame" ? "imagenes" : "clips", pause: null }).where(and(eq(schema.batches.id, batch.id), eq(schema.batches.status, batch.status), batch.pause ? eq(schema.batches.pause, batch.pause) : isNull(schema.batches.pause)));
  }
  await advanceOwnerRedo(videoId, deps);
}

/** Peticiones persistidas: Pinterest → imagen → revisión normal; clip → Topaz → montaje. */
const STALE_FOR_REDO = ["Las indicaciones del vídeo cambiaron; repite el desglose.", "Haz primero el desglose.", "La referencia cambió; vuelve a pedir el desglose."];

export async function advanceOwnerRedo(videoId: number, deps: GenDeps = {}) {
  const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, videoId));
  if (!video?.ownerRedo || readStop(video.autoStop) || await batchPaused(video.id, true)) return;
  const user = await getActiveUser(video.createdBy);
  if (!user) return;
  const pending = video.ownerRedo;
  const rows = await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, videoId)).orderBy(asc(schema.generations.id));
  // Solo las tomas seleccionadas: cada una conserva su Topaz; se monta una vez al completar todas.
  const incompleteIndex = pending.clipIndices?.find(index => {
    const clipKind = index ? `clip:${index}` : "clip";
    const clip = rows.filter(g => g.id > pending.afterId && g.kind === clipKind).at(-1);
    if (clip?.status !== "done") return true;
    const upscales = rows.filter(g => g.id > clip.id && g.kind === (index ? `upscale:${index}` : "upscale"));
    return upscales.at(-1)?.status !== "done" && upscales.filter(g => ["failed", "not_sent"].includes(g.status) && !waitedForCredits(g)).length < MAX_UPSCALE_ATTEMPTS;
  });
  const selectedIndex = incompleteIndex ?? pending.clipIndices?.at(-1);
  const pendingKind = (selectedIndex !== undefined ? selectedIndex ? `clip:${selectedIndex}` : "clip" : pending.sceneIndex ? `frame:${pending.sceneIndex}` : pending.kind) as GenerationKind;
  const upscaleKind = pendingKind.replace(/^clip/, "upscale") as GenerationKind;
  const generation = rows.filter((g) => g.id > pending.afterId && g.kind === pendingKind).at(-1);
  try {
    if (!generation) {
      await requestGeneration(user, videoId, pendingKind, { ownerOverride: true, sceneCorrection: pending.kind === "frame" && pending.sceneIndex !== undefined }, deps);
      return;
    }
    if (["failed", "not_sent"].includes(generation.status)) {
      if (generation.recheckUntil && generation.recheckUntil > new Date()) return;
      if (generation.error === NO_CREDITS) return;
      if (generation.error === BLOCKED) {
        if (!await repairAnalysis(user, videoId, BLOCK_REWRITE, `sys:bloqueo-${generation.id}`)) await requestGeneration(user, videoId, pendingKind, { ownerOverride: true, sceneCorrection: pending.kind === "frame" && pending.sceneIndex !== undefined }, deps);
        return;
      }
      if (generation.status === "not_sent") {
        if (Date.now() - (generation.finishedAt ?? generation.intentAt).getTime() < 30_000) return;
        await requestGeneration(user, videoId, pendingKind, { ownerOverride: true, sceneCorrection: pending.kind === "frame" && pending.sceneIndex !== undefined }, deps);
        return;
      }
      await getDb().update(schema.videos).set({ ...completedRedoPatch(pending, generation), ...stopPatch("fallo_con_coste", `${generation.error ?? "La generación falló."} ¿Quieres repetirla? El nuevo intento cuesta créditos.`) }).where(and(eq(schema.videos.id, videoId), eq(schema.videos.ownerRedo, pending)));
      return;
    }
    if (generation.status !== "done") return;
    if (pending.kind === "frame") {
      await getDb().update(schema.videos).set({ ...completedRedoPatch(pending, generation) }).where(and(eq(schema.videos.id, videoId), eq(schema.videos.ownerRedo, pending)));
      return;
    }
    const upscales = rows.filter((g) => g.id > generation.id && g.kind === upscaleKind);
    const upscale = upscales.at(-1);
    const failed = upscales.filter((g) => ["failed", "not_sent"].includes(g.status)).length;
    const retry = upscale && ["failed", "not_sent"].includes(upscale.status) && failed < MAX_UPSCALE_ATTEMPTS;
    if (!upscale || retry) {
      // Igual que el lote: esperar las generaciones que aún pueden llegar tarde.
      if (upscale?.recheckUntil && upscale.recheckUntil > new Date()) return;
      const old = rows.filter((g) => g.kind === upscaleKind).at(-1);
      if (old && !old.rejectReason) await rejectRound(user, videoId, upscaleKind, `${SYSTEM_REJECT_PREFIX}clip rehecho por el dueño`);
      await requestGeneration(user, videoId, upscaleKind, { ownerOverride: true }, deps);
      return;
    }
    if (upscale.status !== "done" && failed < MAX_UPSCALE_ATTEMPTS) return;
    if (pending.clipIndices && incompleteIndex !== undefined) return;
    if (video.editStatus === null) await queueEdit(video, await getProductFor(user, video.productId), user.id, new Date(), { ownerOverride: true });
    if (video.editStatus === "hecho" || video.editStatus === "fallido") await getDb().update(schema.videos).set({ ...completedRedoPatch(pending, generation) }).where(and(eq(schema.videos.id, videoId), eq(schema.videos.ownerRedo, pending)));
  } catch (error) {
    if (error instanceof HttpError && ["CLIP_PEOPLE_CAPACITY", "CORRECTION_OPENING_PENDING"].includes(error.code ?? "")) return;
    if (error instanceof HttpError && error.code === "CORRECTION_OPENING_FAILED") {
      await getDb().update(schema.videos).set(failedRedoPatch(error.message)).where(eq(schema.videos.id, videoId));
      return;
    }
    if (error instanceof HttpError && error.message === ALREADY_RUNNING) return;
    if (error instanceof HttpError && /Buscando referencias de Pinterest|No se encontraron referencias de Pinterest|Ya hay/.test(error.message)) return;
    // El desglose está desfasado (cambió la tarjeta o falta): se rehace y la corrección del dueño SIGUE pendiente; el
    // barrido la pide en cuanto el desglose esté listo. Antes se borraba la petición y el vídeo quedaba parado con
    // «repite el desglose» (EisWerk 61 del lote 43 y PlusterMaler 14 del lote 47, 05/12/2026).
    if (error instanceof HttpError && STALE_FOR_REDO.includes(error.message)) {
      const { requestAnalysis } = await import("@/server/videos/analysis");
      const [latest] = await getDb().select({ status: schema.videoAnalyses.status }).from(schema.videoAnalyses)
        .where(eq(schema.videoAnalyses.videoId, videoId)).orderBy(desc(schema.videoAnalyses.id)).limit(1);
      if (!["queued", "running", "paused"].includes(latest?.status ?? "")) {
        await requestAnalysis(user, videoId).catch((e) => { if (!(e instanceof HttpError)) throw e; });
      }
      return;
    }
    if (error instanceof HttpError && error.code === "higgsfield_connect") {
      await getDb().update(schema.videos).set(stopPatch("conexion", error.message)).where(eq(schema.videos.id, videoId));
      return;
    }
    if (error instanceof Error && ["analysis", "model"].includes(classifyRecovery(error.message, error instanceof HttpError ? error.code : undefined))) {
      await repairAnalysis(user, videoId, error.message);
      return;
    }
    // Un error previo al envío conserva íntegra la intención y la corrección del dueño.
    throw error;
  }
}

export async function sweepOwnerRedos(deps: GenDeps = {}) {
  const rows = await getDb().select({ id: schema.videos.id }).from(schema.videos).where(isNotNull(schema.videos.ownerRedo));
  for (const row of rows) {
    try { await advanceOwnerRedo(row.id, deps); } catch (error) { console.error(`[videos] Rehacer ${row.id}:`, error); }
  }
}

/**
 * Aprobar él la imagen de un vídeo de un lote en pausa es una orden suya para ESE vídeo: su clip sale igual que el de una
 * petición desde la tarjeta (atraviesa la pausa, sin otra ronda), y el resto del lote sigue parado. Sin esto, la imagen
 * rehecha y aprobada se quedaba sin clip en silencio (MuffelGrün vídeo 7 del lote 53, 07/12/2026). Solo vídeos de un
 * solo clip; «desde cero» tiene sus propias tomas.
 */
export async function continueClipAfterOwnerApproval(user: AuthUser, videoId: number, deps: GenDeps = {}): Promise<boolean> {
  if (!await batchPaused(videoId)) return false;
  const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, videoId));
  if (!video || porTomas(video.kind) || video.ownerRedo || !video.approvedFrameResultId || video.approvedClipResultId) return false;
  const [last] = await getDb().select({ id: schema.generations.id }).from(schema.generations)
    .where(eq(schema.generations.videoId, videoId)).orderBy(desc(schema.generations.id)).limit(1);
  const marked = await getDb().update(schema.videos).set({ ownerRedo: { kind: "clip", afterId: last?.id ?? 0 }, autoSkipped: false, ...releaseStopPatch(), updatedAt: new Date() })
    .where(and(eq(schema.videos.id, videoId), isNull(schema.videos.ownerRedo))).returning({ id: schema.videos.id });
  if (!marked.length) return false;
  await advanceOwnerRedo(videoId, deps);
  return true;
}
