import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { productNamesByIds } from "@/server/products";
import { getActiveUser } from "@/server/auth";
import { imageManifest, clipManifest } from "@/server/videos/manifest";
import { manifestRefsFor } from "@/server/videos/videos";
import { HttpError } from "@/server/http";
import { learningError, type Signal } from "./preferencias";
import { shotTypesFor } from "./contexto";

/** Captura lo enviado, sin regenerar referencias ni llamar a servicios externos. Nunca rompe la aprobación. */
export async function recordExampleFromSignal(signal: Signal): Promise<void> {
  try {
    if (!signal.videoId || !["aprobado", "rechazado", "montaje_aprobado", "montaje_rechazado"].includes(signal.kind)) return;
    const db = getDb();
    const [video] = await db.select().from(schema.videos).where(eq(schema.videos.id, signal.videoId));
    if (!video) return;
    const montaje = signal.stage === "montaje";
    const resultId = /^res:(\d+):aprobado$/.exec(signal.sourceKey)?.[1];
    const generationId = /^gen:(\d+):rechazo$/.exec(signal.sourceKey)?.[1];
    const [result] = resultId ? await db.select().from(schema.generationResults).where(eq(schema.generationResults.id, Number(resultId))) : [];
    const [generation] = !montaje && (result || generationId) ? await db.select().from(schema.generations).where(and(eq(schema.generations.id, result?.generationId ?? Number(generationId)), eq(schema.generations.videoId, video.id))) : [];
    const editId = montaje ? Number(signal.sourceKey.split(":").at(-1)) : null;
    const [edit] = editId ? await db.select().from(schema.editRuns).where(and(eq(schema.editRuns.id, editId), eq(schema.editRuns.videoId, video.id))) : [];
    // Sin la generación (borrada) se guarda igual lo de la tarjeta y el motivo: así el barrido no vuelve a por ella.
    const request = (generation?.request ?? {}) as Record<string, unknown>;
    const { prompt, model, medias, ...settings } = request;
    // Los roles enviados sirven de respaldo si ya no se pueden reconstruir las referencias.
    const references = (Array.isArray(medias) ? medias : []).map((m: { role?: string; value?: unknown }) => ({ papel: m.role ?? "referencia", origen: m.value }));
    try {
      const user = await getActiveUser(signal.userId);
      if (user && !montaje) {
        const refs = await manifestRefsFor(user, video);
        const manifest = signal.stage === "imagen" ? imageManifest(video, refs) : clipManifest(video, refs);
        references.push(...manifest.map((item) => ({ papel: item.role, origen: item.source })));
      }
    } catch (error) { learningError(error); }
    const pinterest = await db.select().from(schema.videoPinterestRefs).where(eq(schema.videoPinterestRefs.videoId, video.id));
    for (const p of pinterest) for (const ref of Array.isArray(p.refs) ? p.refs : []) references.push({ papel: "pinterest", origen: ref });
    const manual = await db.select().from(schema.videoReferences).where(eq(schema.videoReferences.videoId, video.id));
    for (const ref of manual) references.push({ papel: ref.role, origen: { tipo: "manual", sha256: ref.sha256 } });
    const productName = (await productNamesByIds([video.productId])).get(video.productId);
    const approved = signal.kind === "aprobado" || signal.kind === "montaje_aprobado";
    await db.insert(schema.approvedExamples).values({
      sourceKey: signal.sourceKey, stage: signal.stage, outcome: approved ? "aprobado" : "rechazado", reason: approved ? null : signal.text.replace(/^Corrección automática:\s*del dueño:\s*/i, ""),
      videoId: video.id, productId: video.productId, batchId: video.batchId, generationId: generation?.id, resultId: result?.id, editRunId: edit?.id,
      cardKind: video.kind, note: video.note, adaptation: video.adaptation,
      prompt: montaje ? JSON.stringify({ ficha: edit?.spec ?? null, notas: edit?.notes ?? [], montaje: edit?.id ?? null }) : typeof prompt === "string" ? prompt : "",
      references, model: typeof model === "string" ? model : null,
      settings: { ...settings, count: generation?.count, clipModel: video.clipModel, clipResolution: video.clipResolution, frameUse: video.frameUse, frameCount: video.frameCount },
      songId: video.songId, variantId: video.variantId, sceneTypes: await shotTypesFor(video.id),
      card: { id: video.id, titulo: video.title, producto: productName ?? String(video.productId), productoId: video.productId, lote: video.batchId, tipo: video.kind, nota: video.note, adaptacion: video.adaptation, respuestas: video.ownerAnswers, cancion: video.songId, variante: video.variantId, modelo: video.clipModel, duracionMs: video.segmentDurationMs, cortesMs: video.cutsMs, segundosGancho: video.hookSeconds, cuerpos: video.bodyClipIds.map((id) => ({ id, recorte: video.bodyClipTrims[String(id)] ?? null })), ajustesMontaje: video.editOverride, doblarDialogo: video.dubDialogue },
      caseStatus: montaje && approved ? "propuesto" : null, createdAt: signal.occurredAt,
    }).onConflictDoNothing({ target: schema.approvedExamples.sourceKey });
  } catch (error) { learningError(error); }
}

/** Los ejemplos ayudan a redactar; no convierten una corrección en una regla. */
export async function examplesFor(videoId: number): Promise<{ text: string; ids: number[] }> {
  try {
    const db = getDb();
    const [video] = await db.select().from(schema.videos).where(eq(schema.videos.id, videoId));
    if (!video) return { text: "", ids: [] };
    const scenes = await shotTypesFor(videoId);
    const rows = await db.select().from(schema.approvedExamples).where(and(ne(schema.approvedExamples.videoId, videoId), inArray(schema.approvedExamples.stage, ["imagen", "clip"]))).orderBy(desc(schema.approvedExamples.id));
    const rank = (r: typeof rows[number]) => r.productId === video.productId ? 0 : r.cardKind === video.kind ? r.sceneTypes.some((s) => scenes.includes(s)) ? 1 : 2 : 3;
    const similar = rows.filter((r) => rank(r) < 3).sort((a, b) => rank(a) - rank(b));
    const approved = similar.filter((r) => r.outcome === "aprobado").slice(0, 2);
    const rejected = similar.filter((r) => r.outcome === "rechazado" && r.reason).slice(0, 3);
    if (!approved.length && !rejected.length) return { text: "", ids: [] };
    const names = await productNamesByIds([...new Set([...approved, ...rejected].flatMap((r) => (r.productId ? [r.productId] : [])))]);
    const whose = (r: (typeof rows)[number]) => (r.productId === video.productId ? "mismo producto" : `otro producto (${names.get(r.productId ?? 0) ?? "otro"}): no copies su producto, personas ni textos`);
    return { text: "\n\nEjemplos que Emmanuel aprobó en vídeos parecidos (guía del nivel de detalle y de cómo se escribieron; no copies personas, caras, marcas, producto ni texto de otro producto; la tarjeta de este vídeo manda). Son casos concretos, no reglas nuevas; se permite nombrar y mostrar marcas de terceros.\n" + approved.map((r) => `- ${r.stage}, vídeo ${r.videoId}, ${whose(r)}: ${r.prompt.slice(0, 900)}`).join("\n") + "\nLo que rechazó en vídeos parecidos (evítalo en este contexto, sin generalizar):\n" + rejected.map((r) => `- ${r.stage}, vídeo ${r.videoId}: ${r.reason!.slice(0, 900)}`).join("\n"), ids: [...approved, ...rejected].map((r) => r.id) };
  } catch (error) { learningError(error); return { text: "", ids: [] }; }
}

export async function caseProposals() {
  const rows = await getDb().select().from(schema.approvedExamples).where(eq(schema.approvedExamples.caseStatus, "propuesto")).orderBy(desc(schema.approvedExamples.id));
  return rows.map((r) => ({ id: r.id, videoId: r.videoId, productId: r.productId, template: {
    caso: `producto-${r.productId}-video-${r.videoId}`, titulo: `Montaje aprobado · ${r.card.titulo ?? r.videoId}`,
    aprobado: { fecha: r.createdAt.toISOString().slice(0, 10), palabras: "Aprobado en la app", montaje: r.editRunId },
    video: r.card, resultadoAprobado: {}, comprobaciones: [], sinAutomatizar: [],
  } }));
}

export async function caseProposalMarkdown(): Promise<string> {
  return "# Casos propuestos para el banco\n\n" + (await caseProposals()).map((p) => `## ${p.template.titulo}\n\n[Ver vídeo](/productos/${p.productId}/videos/${p.videoId})\n\n\`\`\`json\n${JSON.stringify(p.template, null, 2)}\n\`\`\`\n`).join("\n");
}

export async function updateCaseProposal(id: number, status: unknown): Promise<void> {
  if (!Number.isSafeInteger(id) || id <= 0 || (status !== "creado" && status !== "descartado")) throw new HttpError(400, "Estado o caso no válido.");
  const rows = await getDb().update(schema.approvedExamples).set({ caseStatus: status }).where(and(eq(schema.approvedExamples.id, id), eq(schema.approvedExamples.caseStatus, "propuesto"))).returning({ id: schema.approvedExamples.id });
  if (!rows.length) throw new HttpError(404, "Caso propuesto no encontrado.");
}

/**
 * Para el barrido: las aprobaciones y rechazos que ya eran señales antes de este cambio (o cuyo ejemplo falló) también
 * dejan su ejemplo. Idempotente por `source_key`; como mucho 50 por pasada.
 */
export async function backfillExamples(limit = 50): Promise<number> {
  try {
    const rows = await getDb()
      .select({ signal: schema.learningSignals })
      .from(schema.learningSignals)
      .leftJoin(schema.approvedExamples, eq(schema.approvedExamples.sourceKey, schema.learningSignals.sourceKey))
      .where(and(inArray(schema.learningSignals.kind, ["aprobado", "rechazado", "montaje_aprobado", "montaje_rechazado"]), isNull(schema.approvedExamples.id)))
      .orderBy(desc(schema.learningSignals.id))
      .limit(limit);
    for (const { signal } of rows) await recordExampleFromSignal(signal);
    return rows.length;
  } catch (error) {
    learningError(error);
    return 0;
  }
}
