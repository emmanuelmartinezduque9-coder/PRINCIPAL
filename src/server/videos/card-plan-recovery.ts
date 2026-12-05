import { releaseStopPatch, stopPatch, repairAnalysis } from "./paradas";
import { and, asc, eq, inArray, isNotNull, isNull, like } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getActiveUser } from "@/server/auth";
import { getProductFor } from "@/server/products";
import { requestAnalysis } from "@/server/videos/analysis";
import { queueEdit } from "@/server/videos/edits";
import { BLOCKED, MAX_REGENERATIONS, rejectRound, SYSTEM_REJECT_PREFIX, type GenerationKind } from "@/server/videos/generations";
import type { cardRepairDecision } from "@/server/videos/card-plan-check";
import { sameCardPlan } from "@/server/videos/card-plan";
import { currentCardPlan } from "@/server/videos/card-plan-current";
import type { EditSpec } from "@/server/videos/edits";

type Decision = Exclude<ReturnType<typeof cardRepairDecision>, { kind: "pass" }>;
type Run = typeof schema.editRuns.$inferSelect;
export const CARD_QUESTION_PREFIX = "Plan de la tarjeta: ";
/** Motivo de la reparación cuando de verdad cambió el plan de la tarjeta durante el montaje. */
export const PLAN_CHANGED_REASON = "Las indicaciones de la tarjeta cambiaron durante el montaje; hay que aplicar el plan vigente antes de entregar.";
const PLAN_CHANGED_MARK = "Las indicaciones de la tarjeta cambiaron durante el montaje";

/** Rejecting with SYSTEM_REJECT_PREFIX would waive a paid round. These corrections MUST count. */
export function cardRejectionReason(reason: string): string {
  return `Plan de la tarjeta: ${reason.replace(/[\r\n]+/g, " ")}`.slice(0, 500);
}

async function pause(run: Run, question: string, now: Date, paid = false) {
  const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, run.videoId));
  if (!video) return;
  const user = await getActiveUser(video.createdBy);
  await getDb().transaction(async tx => {
    const [closed] = await tx.update(schema.editRuns).set({ status: "failed", error: question.slice(0, 500), finishedAt: now }).where(and(eq(schema.editRuns.id, run.id), eq(schema.editRuns.status, "running"))).returning({ id: schema.editRuns.id });
    if (!closed) return;
    await tx.update(schema.videos).set({ ...(paid ? stopPatch("fallo_con_coste", `${question} Un nuevo intento cuesta créditos. ¿Quieres repetirlo?`) : releaseStopPatch()), editStatus: null, editRunId: null, editError: null, updatedAt: now }).where(and(eq(schema.videos.id, run.videoId), eq(schema.videos.editRunId, run.id)));
  });
  if (!paid && user) await repairAnalysis(user, video.id, question);
}

/** Return only the affected stage to the existing automatic pipeline; it retains caps and fresh quotes. */
async function recover(run: Run, decision: Decision, now: Date): Promise<void> {
  if (decision.kind === "question") return pause(run, decision.question, now);
  const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, run.videoId));
  const user = video ? await getActiveUser(video.createdBy) : null;
  if (!video || !user) return pause(run, "No se puede repetir con la cuenta actual. ¿Quién debe hacerse cargo de este vídeo?", now);
  const visual = ["desglose", "imagen", "clip"].includes(decision.phase);
  if (visual) {
    const all = await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, video.id)).orderBy(asc(schema.generations.id));
    const base = decision.phase === "imagen" || decision.phase === "desglose" ? "frame" : "clip";
    const kinds = [...new Set(all.filter((generation) => generation.kind.split(":")[0] === base).map((generation) => generation.kind))] as GenerationKind[];
    if (!kinds.length) return pause(run, `No hay una generación que corregir para ${decision.phase}. ¿Qué cambio concreto quieres para resolver ${decision.reason.slice(0, 120)}?`, now);
    const required = base === "frame" ? [...new Set([...kinds, ...all.filter((g) => g.kind.split(":")[0] === "clip").map((g) => g.kind)])] : kinds;
    for (const kind of required) {
      const counted = all.filter((generation) => generation.kind === kind && ["submitted", "done", "failed"].includes(generation.status) && !generation.ownerOverride && !(generation.status === "failed" && generation.error === BLOCKED) && (!generation.rejectReason?.startsWith(SYSTEM_REJECT_PREFIX) || generation.rejectReason.startsWith(`${SYSTEM_REJECT_PREFIX}personas:`))).length;
      if (counted >= 1 + MAX_REGENERATIONS) return pause(run, `Se agotaron las rondas de ${decision.phase} sin cumplir ${decision.reason.slice(0, 140)}. ¿Qué cambio concreto quieres para resolverlo?`, now, true);
    }
    // Reject dependants as stale as well, so an old Topaz can never be mistaken for the repaired clip.
    const dependants = [...new Set(all.filter((g) => base === "frame" ? ["clip", "upscale"].includes(g.kind.split(":")[0]) : g.kind.split(":")[0] === "upscale").map((g) => g.kind))] as GenerationKind[];
    for (const kind of [...dependants, ...kinds]) {
      const last = all.filter((g) => g.kind === kind).at(-1);
      if (last && !last.rejectReason) await rejectRound(user, video.id, kind, cardRejectionReason(decision.reason));
    }
    if (decision.phase === "desglose") await requestAnalysis(user, video.id);
  }
  await getDb().transaction(async (tx) => {
    const [closed] = await tx.update(schema.editRuns).set({ status: "failed", error: `plan-tarjeta:reparacion:${decision.phase}:${decision.reason}`.slice(0, 500), finishedAt: now }).where(and(eq(schema.editRuns.id, run.id), eq(schema.editRuns.status, "running"))).returning({ id: schema.editRuns.id });
    if (!closed) return;
    const correction = `\n\nCorrección obligatoria del plan de la tarjeta: ${decision.reason}`;
    await tx.update(schema.videos).set({ editStatus: null, editRunId: null, editError: null, ...releaseStopPatch(), autoSkipped: false,
      ...((decision.phase === "imagen" || decision.phase === "desglose") ? { approvedFrameResultId: null, approvedClipResultId: null, imagePrompt: `${video.imagePrompt ?? ""}${correction}` } : {}),
      ...(visual && decision.phase === "clip" ? { approvedClipResultId: null, videoPrompt: `${video.videoPrompt ?? ""}${correction}` } : {}),
      ...(!visual ? { editOverride: { ...video.editOverride, rotulos: video.editOverride?.rotulos ?? null, cambios: video.editOverride?.cambios ?? [], pendiente: { texto: `Corrige solo ${decision.phase}: ${decision.reason}`, por: user.id, reportId: null, at: now.toISOString() } } } : {}),
      updatedAt: now }).where(and(eq(schema.videos.id, video.id), eq(schema.videos.editRunId, run.id)));
    if (video.batchId && visual) await tx.update(schema.batches).set({ status: (decision.phase === "imagen" || decision.phase === "desglose") ? "imagenes" : "clips", pause: null }).where(and(eq(schema.batches.id, video.batchId), inArray(schema.batches.status, ["listo", "montado", "clips", "imagenes", "revision_imagenes"])));
  });
  if (!visual) {
    const [fresh] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, video.id));
    await queueEdit(fresh, await getProductFor(user, video.productId), user.id, now);
  }
}

export async function recoverCardCompliance(run: Run, decision: Decision, now: Date): Promise<void> {
  try { await recover(run, decision, now); }
  catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    await pause(run, `No se pudo repetir la fase afectada (${detail.slice(0, 130)}). Se reintentará automáticamente.`, now);
  }
}

/**
 * Reparación (29/11/2026, lote 17, vídeos 143–145): hasta este arreglo, el montaje comparaba el plan de
 * su ficha (leído de `jsonb`, con otro orden de claves) con el del desglose como texto y siempre daba
 * «las indicaciones cambiaron»: rehacía el desglose y, a la segunda, paraba con una pregunta. Cada vídeo
 * parado así cuyo plan en realidad no cambió vuelve solo al flujo (sin pregunta, sin otro desglose y sin
 * gastar): se quita la parada para que el lote lo monte, y los rechazos que hizo esa falsa reparación
 * dejan de contar como rondas pagadas. Un cambio real de la tarjeta no se toca.
 */
export async function releaseFalsePlanChangeStops(now: Date = new Date()): Promise<number[]> {
  const db = getDb();
  const stopped = await db.select().from(schema.videos).where(like(schema.videos.autoStop, `${CARD_QUESTION_PREFIX}%${PLAN_CHANGED_MARK}%`));
  const released: number[] = [];
  for (const video of stopped) {
    const runs = await db.select({ spec: schema.editRuns.spec, error: schema.editRuns.error }).from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id)).orderBy(asc(schema.editRuns.id));
    const planned = runs.map((run) => (run.spec as EditSpec | null)?.cardPlan).filter((plan) => plan != null);
    const current = await currentCardPlan(video);
    if (!current || current.referenceChanged || planned.some((plan) => !sameCardPlan(plan, current.plan))) continue;
    await db.transaction(async (tx) => {
      const [freed] = await tx.update(schema.videos).set({ ...releaseStopPatch(), editStatus: null, editError: null, updatedAt: now })
        .where(and(eq(schema.videos.id, video.id), eq(schema.videos.autoStop, video.autoStop!))).returning({ id: schema.videos.id });
      if (!freed) return;
      await tx.update(schema.generations).set({ rejectReason: `${SYSTEM_REJECT_PREFIX}falso cambio del plan de la tarjeta durante el montaje (no cuenta)` })
        .where(and(eq(schema.generations.videoId, video.id), like(schema.generations.rejectReason, `${CARD_QUESTION_PREFIX}${PLAN_CHANGED_MARK}%`)));
      released.push(video.id);
    });
  }
  // El lote estaba confirmado y solo volvió a «Preguntas» por esta parada: vuelve a «Clips», donde monta
  // cada vídeo con su clip hecho (sin otro presupuesto ni otra ronda). Con otra pregunta de la tarjeta abierta, espera.
  const batchIds = [...new Set(stopped.filter((video) => released.includes(video.id) && video.batchId !== null).map((video) => video.batchId!))];
  for (const batchId of batchIds) {
    const open = await db.select({ id: schema.videos.id }).from(schema.videos)
      .where(and(eq(schema.videos.batchId, batchId), eq(schema.videos.autoSkipped, false), like(schema.videos.autoStop, `${CARD_QUESTION_PREFIX}%`)));
    if (open.length) continue;
    await db.update(schema.batches).set({ status: "clips" })
      .where(and(eq(schema.batches.id, batchId), eq(schema.batches.status, "preguntas"), isNotNull(schema.batches.confirmedAt), isNull(schema.batches.pause)));
  }
  return released;
}
