import { releaseStopPatch, readStop, repairAnalysis, classifyRecovery, BLOCK_REWRITE } from "./paradas";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, getPool, getSetting, schema, setSetting } from "@/db/client";
import { getActiveUser } from "@/server/auth";
import { requestLinkDownload } from "@/server/agent";
import { requestAnalysis } from "./analysis";
import { startEdit } from "./edits";
import { answerQuestion, batchQuestions, kickBatchOfVideo, stageOf } from "./lote";

export type Remedy = "analysis" | "clear_check" | "persona" | "download" | "edit" | "kick" | "wait";
export interface VigilanteState {
  idleMinutes: number;
  ownerWaiting?: boolean;
  reviewing?: boolean;
  analysisStatus?: string;
  analysisIdleMinutes?: number;
  analysisRetryMinutes?: number;
  internalCheck?: boolean;
  persona?: boolean;
  failedLink?: boolean;
  downloadRetryMinutes?: number;
  failedEdit?: boolean;
  editRetriesToday?: number;
}
/** Decisión sin efectos. Los límites también se aplican a intentos que arrojan un error. */
export function decideRemedy(s: VigilanteState): Remedy {
  if (s.ownerWaiting || s.reviewing || s.idleMinutes <= 20) return "wait";
  if (s.internalCheck) return "clear_check";
  if (s.persona) return "persona";
  if ((s.analysisRetryMinutes ?? Infinity) >= 30 &&
      (["paused", "failed"].includes(s.analysisStatus ?? "") ||
       (["queued", "running"].includes(s.analysisStatus ?? "") && (s.analysisIdleMinutes ?? 0) > 30))) return "analysis";
  if (s.failedLink && (s.downloadRetryMinutes ?? Infinity) >= 60) return "download";
  if (s.failedEdit && (s.editRetriesToday ?? 0) < 2) return "edit";
  return "kick";
}
interface RetryLog { analysis?: string; download?: string; edits?: string[] }
export interface VigilanteEntry { videoId: number; minutesStopped: number; remedy: Remedy; error?: string }
export interface VigilanteBatch { batchId: number; stuckVideos: VigilanteEntry[]; error?: string }
export interface VigilanteSummary { at: string; batches: VigilanteBatch[] }
const SUMMARY_KEY = "vigilante.ultimo-pase";
export function getVigilanteSummary(): Promise<VigilanteSummary | null> { return getSetting(SUMMARY_KEY); }
const minutes = (now: Date, date?: string | Date | null) => date ? (now.getTime() - new Date(date).getTime()) / 60_000 : Infinity;
const message = (e: unknown) => e instanceof Error ? e.message : String(e);

/** Un cerrojo de sesión impide pases solapados entre workers; no mantiene una transacción durante llamadas externas. */
export async function runVigilante(now = new Date()): Promise<VigilanteSummary | null> {
  const connection = await getPool().connect();
  let locked = false;
  try {
    locked = (await connection.query("select pg_try_advisory_lock(hashtextextended('principal.vigilante', 0)) as locked")).rows[0].locked;
    if (!locked) return null;
    await (await import("./revisor")).recoverPendingReviews(now);
    const summary: VigilanteSummary = { at: now.toISOString(), batches: [] };
    const batches = await getDb().select().from(schema.batches).where(inArray(schema.batches.status, ["preguntas", "imagenes", "revision_imagenes", "clips"]));
    for (const batch of batches) {
      const report: VigilanteBatch = { batchId: batch.id, stuckVideos: [] };
      summary.batches.push(report);
      try {
        const user = await getActiveUser(batch.createdBy);
        if (!user) throw new Error("El creador del lote no está activo");
        const questions = await batchQuestions(user, batch.id);
        const videos = await getDb().select().from(schema.videos).where(and(eq(schema.videos.batchId, batch.id), eq(schema.videos.autoSkipped, false), sql`coalesce(${schema.videos.editStatus}, '') <> 'hecho'`));
        for (const video of videos) {
          let entry: VigilanteEntry | undefined;
          let shouldKick = false;
          try {
            const [analysis] = await getDb().select().from(schema.videoAnalyses).where(eq(schema.videoAnalyses.videoId, video.id)).orderBy(desc(schema.videoAnalyses.id)).limit(1);
            const generations = await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, video.id)).orderBy(schema.generations.id);
            const [edit] = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id)).orderBy(desc(schema.editRuns.id)).limit(1);
            // edit_runs no tiene updated_at: sus señales reales son heartbeat/started/finished/created.
            const dates = [video.review?.at ? new Date(video.review.at) : null, video.updatedAt, analysis?.updatedAt, ...generations.flatMap(g => [g.finishedAt, g.submittedAt, g.intentAt]), edit?.heartbeatAt, edit?.startedAt, edit?.finishedAt, edit?.createdAt].filter((d): d is Date => !!d);
            const idleMinutes = minutes(now, new Date(Math.max(...dates.map(d => d.getTime()))));
            if (idleMinutes <= 20) continue;
            const ownQuestions = questions.filter(q => q.videoId === video.id);
            const persona = ownQuestions.find(q => q.kind === "persona" && q.options.some(o => o.value.startsWith("bib:")));
            const frames = generations.filter(g => g.kind === "frame");
            const clips = generations.filter(g => g.kind === "clip");
            const frameStage = stageOf(frames, !!video.approvedFrameResultId, now);
            const clipStage = stageOf(clips, !!video.approvedClipResultId, now);
            const ownerWaiting = frameStage === "correction" || clipStage === "correction" || frameStage === "done" || ownQuestions.some(q => q.kind === "cancion" || q.kind === "variante");
            const key = `vigilante.video.${video.id}`;
            const log = await getSetting<RetryLog>(key) ?? {};
            const edits = (log.edits ?? []).filter(d => d.slice(0, 10) === now.toISOString().slice(0, 10));
            const remedy = decideRemedy({ idleMinutes, reviewing: (!video.autoStop || !!readStop(video.autoStop)) && !!video.review && ["pendiente", "reparando", "no_cumple"].includes(video.review.status), ownerWaiting: !!readStop(video.autoStop) || (ownerWaiting && !video.autoStop), analysisStatus: analysis?.status, analysisIdleMinutes: minutes(now, analysis?.updatedAt), analysisRetryMinutes: minutes(now, log.analysis), internalCheck: !!video.autoStop && !readStop(video.autoStop), persona: !!persona, failedLink: video.referenceStatus === "failed" && (!!video.referenceUrl || video.linkTaskId !== null), downloadRetryMinutes: minutes(now, log.download), failedEdit: edit?.status === "failed", editRetriesToday: edits.length });
            if (remedy === "wait") continue;
            shouldKick = true;
            entry = { videoId: video.id, minutesStopped: Math.floor(idleMinutes), remedy };
            report.stuckVideos.push(entry);
            // Reservar antes de actuar: ni una caída ni un fallo de red permiten saltarse el tope.
            if (remedy === "analysis") log.analysis = now.toISOString();
            if (remedy === "download") log.download = now.toISOString();
            if (remedy === "edit") log.edits = [...edits, now.toISOString()];
            if (["analysis", "download", "edit"].includes(remedy)) await setSetting(key, log);
            console.warn(`[vigilante] lote=${batch.id} video=${video.id} minutos=${entry.minutesStopped} remedio=${remedy}`);
            if (remedy === "analysis") {
              if (analysis && ["paused", "running", "queued"].includes(analysis.status)) {
                const moved = await getDb().update(schema.videoAnalyses).set({ status: "failed", error: "[vigilante] Desglose sin señales de avance", updatedAt: now }).where(and(eq(schema.videoAnalyses.id, analysis.id), eq(schema.videoAnalyses.status, analysis.status), eq(schema.videoAnalyses.updatedAt, analysis.updatedAt))).returning({ id: schema.videoAnalyses.id });
                // Si acaba de dar señales o terminar, no lo sustituimos.
                if (!moved.length) continue;
              }
              await requestAnalysis(user, video.id);
            } else if (remedy === "clear_check") {
              await getDb().update(schema.videos).set({ ...releaseStopPatch(), updatedAt: now }).where(and(eq(schema.videos.id, video.id), eq(schema.videos.autoStop, video.autoStop!)));
              const recovery = classifyRecovery(video.autoStop!);
              if (recovery !== "retry") await repairAnalysis(user, video.id, recovery === "rewrite_block" ? BLOCK_REWRITE : video.autoStop!);
            } else if (remedy === "persona" && persona) {
              await answerQuestion(user, batch.id, { videoId: video.id, key: persona.key, value: persona.options.find(o => o.value.startsWith("bib:"))!.value });
            } else if (remedy === "download") {
              // Un enlace que falló al traerse no guarda reference_url: se toma de su tarea (vídeo 59 del lote 41).
              const url = video.referenceUrl ?? (video.linkTaskId === null ? null : (await getPool().query("select url from agent_tasks where id = $1", [video.linkTaskId])).rows[0]?.url ?? null);
              if (url) await requestLinkDownload(user, video.id, url, now);
            }
            else if (remedy === "edit") await startEdit(user, video.id, now);
          } catch (error) {
            if (!entry) { entry = { videoId: video.id, minutesStopped: 0, remedy: "wait" }; report.stuckVideos.push(entry); }
            entry.error = message(error);
            console.warn(`[vigilante] lote=${batch.id} video=${video.id}: ${entry.error}`);
          } finally {
            if (shouldKick) try { await kickBatchOfVideo(video.id); } catch (error) {
              if (entry) entry.error = [entry.error, `Avance: ${message(error)}`].filter(Boolean).join("; ");
              console.warn(`[vigilante] avance video=${video.id}: ${message(error)}`);
            }
          }
        }
      } catch (error) { report.error = message(error); console.warn(`[vigilante] lote=${batch.id}: ${report.error}`); }
    }
    await setSetting(SUMMARY_KEY, summary);
    return summary;
  } finally {
    try { if (locked) await connection.query("select pg_advisory_unlock(hashtextextended('principal.vigilante', 0))"); }
    finally { connection.release(); }
  }
}
