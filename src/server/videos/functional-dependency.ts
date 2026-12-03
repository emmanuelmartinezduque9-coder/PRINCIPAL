import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { withProductNotes, type Video } from "@/server/videos/videos";
import { functionalKnowledgeDependency, functionalPlanNeedsRefresh, type FunctionalDependency } from "@/server/videos/estilo-competencia";

/** Misma clave para análisis, frame y clip: las correcciones del dueño invalidan evidencia antigua. */
export async function ensureVideoFunctionalKnowledge(video: Video): Promise<FunctionalDependency> {
  if (!["adaptacion_concepto", "desde_cero", "solo_gancho"].includes(video.kind)) return { ready: true, missing: [], revision: "not-required" };
  const brief = await withProductNotes(video);
  const text = [brief.note, brief.adaptation, brief.answers, brief.productNotes].filter(Boolean).join("\n");
  const dependency = await functionalKnowledgeDependency({ jobName: "video.desglose", userId: video.createdBy, productId: video.productId }, text,
    { variantId: video.variantId, corrections: text });
  if (dependency.ready && dependency.revision !== "not-required") await invalidatePendingFunctionalPlans(video.id, dependency.revision);
  return dependency;
}

/** Cambia solo las instantáneas pendientes, bajo el mismo bloqueo del vídeo; nunca reenvía trabajos aceptados. */
export async function invalidatePendingFunctionalPlans(videoId: number, revision: string): Promise<number> {
  return getDb().transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(${videoId})`);
    const [video] = await tx.select().from(schema.videos).where(eq(schema.videos.id, videoId)).for("update");
    if (!video || video.approvedFrameResultId !== null || video.approvedClipResultId !== null || Object.keys(video.tramoApprovals).length) return 0;
    const accepted = await tx.select({ id: schema.generations.id }).from(schema.generations).where(and(eq(schema.generations.videoId, videoId), inArray(schema.generations.status, ["intent", "submitting", "submitted", "unknown", "done"])));
    if (accepted.length) return 0;
    const plans = await tx.select().from(schema.videoAnalyses).where(and(eq(schema.videoAnalyses.videoId, videoId), eq(schema.videoAnalyses.status, "done")));
    let invalidated = 0;
    for (const plan of plans) {
      const result = plan.result && typeof plan.result === "object" ? plan.result as Record<string, unknown> : {};
      if (result.functionalInvalidated === revision || !functionalPlanNeedsRefresh(typeof result.functionalRevision === "string" ? result.functionalRevision : undefined, revision, false)) continue;
      await tx.update(schema.videoAnalyses).set({
        result: { ...result, functionalInvalidated: revision },
        // Se usa el detector de obsolescencia existente: el siguiente avance rehace el desglose.
        productNotes: `${plan.productNotes ?? ""}\n[Dependencia funcional actualizada: ${revision}]`,
        updatedAt: new Date(),
      }).where(eq(schema.videoAnalyses.id, plan.id));
      invalidated++;
    }
    return invalidated;
  });
}

/** El análisis de competencia despierta la cola de vídeo/lote existente, nunca crea otra. */
export async function resumeFunctionalDependents(userId: number, productId: number, variantId: number | null): Promise<void> {
  const videos = await getDb().select().from(schema.videos).where(and(eq(schema.videos.createdBy, userId), eq(schema.videos.productId, productId)));
  for (const video of videos) {
    if (video.variantId !== variantId || video.approvedClipResultId !== null) continue;
    const dependency = await ensureVideoFunctionalKnowledge(video);
    if (!dependency.ready) continue;
    const { kickVideo } = await import("@/server/videos/autopilot");
    await kickVideo(video.id);
  }
}
