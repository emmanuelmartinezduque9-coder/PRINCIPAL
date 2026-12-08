/** Única puerta de escritura de paradas. Lista cerrada de CLAUDE.md, regla 5. */
export const STOP_TYPES = ["avatar", "variante", "cancion", "articulo", "saldo", "conexion", "fallo_con_coste", "salto_dueno"] as const;
export type StopType = typeof STOP_TYPES[number];
export interface VideoStop { type: StopType; text: string }
const PREFIX = "parada:";
export function readStop(value: string | null | undefined): VideoStop | null {
  if (!value?.startsWith(PREFIX)) return null;
  try {
    const stop = JSON.parse(value.slice(PREFIX.length)) as VideoStop;
    return STOP_TYPES.includes(stop.type) && typeof stop.text === "string" && !!stop.text.trim() ? stop : null;
  } catch { return null; }
}
export function stopPatch(type: StopType, text: string) {
  if (!STOP_TYPES.includes(type) || !text.trim()) throw new Error("Parada fuera de la lista o sin texto.");
  return { autoStop: PREFIX + JSON.stringify({ type, text: text.trim().slice(0, 1500) }), ...(type === "salto_dueno" ? { autoSkipped: true as const } : {}), updatedAt: new Date() };
}
export function releaseStopPatch() { return { autoStop: null }; }
/** Todas las paradas usan un tipo que shownQuestion muestra durante todas las fases. */
export function stopQuestion(stop: VideoStop) {
  const capacity = stop.type === "avatar" ? stop.text.match(/^Wan no admite todas las personas con el producto\. ¿Wan con las (\d+) principales/)?.[1] : undefined;
  if (capacity) return { key: "clip:personas-principales", kind: "cumplimiento" as const, text: stop.text,
    options: [{ value: capacity, label: `Wan con las ${capacity} principales` }, { value: "genjutsu", label: "Genjutsu con todas" }], freeText: false, href: null };
  return { key: "sys:parada", kind: "cumplimiento" as const, text: stop.text,
    options: [{ value: "continuar", label: "Continuar" }], freeText: false, href: null };
}
export type Recovery = "analysis" | "model" | "rewrite_block" | "retry";
/** Ninguna excepción previa al envío demuestra por sí sola un fallo pagado. */
export function classifyRecovery(message: string, code?: string): Recovery {
  if (code === "SEGMENT_MODEL_CONFLICT") return "model";
  if (/filtro|ip_detected|bloque.*Higgsfield/i.test(message)) return "rewrite_block";
  if (code === "prompt" || code === "SEGMENT_AUDIO_CONFLICT" || /desglose|Plan de|prompt|manifiesto|instrucciones|texto de generación/i.test(message)) return "analysis";
  return "retry";
}
/** Cerrar exige un resultado terminal de la petición, nunca una excepción de espera. */
export function completedRedoPatch(pending: { afterId: number }, generation: { id: number; status: string; recheckUntil?: Date | null }, now = new Date()) {
  if (generation.id <= pending.afterId || !["done", "failed"].includes(generation.status) || (generation.recheckUntil && generation.recheckUntil > now)) throw new Error("La corrección sigue pendiente.");
  return { ownerRedo: null };
}
/** La apertura auxiliar de una corrección falló: se cierra la petición con una parada visible. */
/** Un cambio de modo o modelo pedido en la corrección sustituye la petición por tomas pendiente (`cambio-modo.ts`). */
export function replacedRedoPatch() { return { ownerRedo: null }; }

export function failedRedoPatch(text: string) {
  return { ownerRedo: null, ...stopPatch("fallo_con_coste", text) };
}

/** Corrección interna persistida, sin tocar ni cerrar la petición manual. Comparte la espera de 30 minutos. */
export async function repairAnalysis(user: import("@/server/auth").AuthUser, videoId: number, reason: string, key = "sys:reparacion-interna"): Promise<boolean> {
  const { getDb, schema } = await import("@/db/client");
  const { and, desc, eq } = await import("drizzle-orm");
  const { requestAnalysis } = await import("./analysis");
  const db = getDb();
  const [video] = await db.select().from(schema.videos).where(eq(schema.videos.id, videoId));
  if (!video) return true;
  const analyses = await db.select().from(schema.videoAnalyses).where(eq(schema.videoAnalyses.videoId, videoId)).orderBy(desc(schema.videoAnalyses.id));
  const latest = analyses[0];
  if (latest && ["queued", "running", "paused"].includes(latest.status)) return true;
  const existing = video.ownerAnswers.find(a => a.key === key && a.answer === reason);
  if (existing && latest?.status === "done") {
    const { staleness, withProductNotes } = await import("./videos");
    if (!staleness(latest, await withProductNotes(video)).staleReason) return false;
  }
  const recent = analyses.filter(a => Date.now() - a.createdAt.getTime() < 86_400_000);
  if (recent.length > 2 && latest && Date.now() - latest.updatedAt.getTime() < 30 * 60_000) return true;
  if (!existing) {
    await db.transaction(async tx => {
      const [current] = await tx.select().from(schema.videos).where(eq(schema.videos.id, videoId)).for("update");
      if (!current) return;
      await tx.update(schema.videos).set({ ownerAnswers: [...current.ownerAnswers.filter(a => a.key !== key), { key, question: "Corrección interna del desglose", answer: reason, inBrief: true }], updatedAt: new Date() }).where(and(eq(schema.videos.id, videoId)));
    });
  }
  await requestAnalysis(user, videoId);
  return true;
}
export const BLOCK_REWRITE = "Higgsfield bloqueó este intento. Reescribe sus prompts sin nombres de marcas, películas ni personajes y sin logotipos; describe su aspecto genéricamente. Conserva el resto de las instrucciones de la tarjeta y las correcciones del dueño.";

/** Las pausas del lote también pasan por la lista cerrada. */
export function batchStopPatch(batch: { status: import("@/server/videos/batches").Batch["status"] }, pause: import("@/server/videos/lote").BatchPause, type: "saldo" | "conexion") {
  if (pause.videoId === null || !pause.reason.trim()) throw new Error("La pausa necesita un vídeo y una pregunta visible.");
  if ((type === "saldo" && pause.kind !== "saldo") || (type === "conexion" && pause.kind !== "fallo")) throw new Error("Pausa fuera de la lista.");
  return { status: "pausado" as const, pause: { ...pause, from: batch.status } };
}
