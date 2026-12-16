/**
 * Lo que Muse ve de los lotes: en qué punto está cada vídeo, las preguntas abiertas (que solo responde Emmanuel en la
 * app) y los vídeos montados con su enlace de descarga y su descripción para publicar.
 */
import { desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { batchEditFiles, batchView, getBatchFor, listBatchesFor } from "@/server/videos/batches";
import { batchQuestions } from "@/server/videos/lote";
import { enlaceVideo } from "./acceso";

const ESTADOS_LOTE: Record<string, string> = {
  borrador: "Borrador: aún no se ha enviado.",
  preguntas: "Desglosando y esperando respuestas obligatorias.",
  imagenes: "Generando las imágenes de apertura.",
  revision_imagenes: "Imágenes listas: Emmanuel las mira en la app.",
  clips: "Generando los clips.",
  listo: "Clips hechos: montando.",
  montado: "Montado: los vídeos están listos (o con el motivo de su fallo).",
  pausado: "En pausa.",
};

/** La fase de un vídeo en palabras, a partir de su fila del tablero. */
function faseDe(row: Awaited<ReturnType<typeof batchView>>["rows"][number]): string {
  if (row.skipped) return "fuera del envío («Saltar»)";
  if (row.edit.status === "hecho" || row.edit.latest) return row.edit.status === "montando" || row.edit.status === "en_cola" ? "montado (volviendo a montar)" : "montado";
  if (row.edit.status === "montando" || row.edit.status === "en_cola") return "montando";
  if (row.edit.status === "fallido") return `montaje fallido: ${row.edit.error ?? "sin motivo"}`;
  if (row.clip.current) return row.clipReady ? "clip hecho" : `clip: ${row.clip.current.status}`;
  if (row.frame.current) return row.frame.approvedResultId ? "imagen aprobada" : `imagen: ${row.frame.current.status}`;
  if (row.analysis) return row.analysis.status === "done" ? "desglose hecho" : `desglose: ${row.analysis.status}${row.analysis.error ? ` (${row.analysis.error})` : ""}`;
  if (row.link) return `trayendo la referencia (${row.link.status})`;
  return `referencia: ${row.referenceStatus}`;
}

/** Los lotes creados desde planes de Muse, del más nuevo al más viejo (para cuando Muse no sabe el id). */
export async function lotesDeMuse(user: AuthUser, limite = 10) {
  const ids = await getDb().selectDistinct({ batchId: schema.museConceptos.batchId }).from(schema.museConceptos);
  const deMuse = new Set(ids.map((r) => r.batchId));
  return (await listBatchesFor(user)).filter((b) => deMuse.has(b.id)).slice(0, limite);
}

export async function estadoLote(user: AuthUser, batchId: number) {
  const batch = await getBatchFor(user, batchId);
  const view = await batchView(user, batchId);
  const conceptos = await conceptosDe(batchId);
  const preguntas = await batchQuestions(user, batchId).catch(() => []);
  return {
    lote: { id: batch.id, nombre: batch.name, estado: batch.status, que_significa: ESTADOS_LOTE[batch.status] ?? batch.status, pausa: batch.pause?.reason ?? null },
    videos: view.rows.map((row, i) => ({
      numero: i + 1,
      video_id: row.id,
      producto: row.productName,
      tipo: row.kind,
      concepto: conceptos.get(row.id)?.numero ?? null,
      referencia: row.referenceUrl ?? row.link?.url ?? null,
      fase: faseDe(row),
      montado: !!row.edit.latest,
    })),
    preguntas_abiertas: preguntas.map((q) => ({ video_id: q.videoId, pregunta: q.text })),
    nota: preguntas.length
      ? "Hay preguntas que solo puede responder Emmanuel en la app (PRINCIPAL → Lotes). Díselo en una frase; no las respondas tú."
      : "Sin preguntas abiertas: el lote sigue solo.",
  };
}

async function conceptosDe(batchId: number): Promise<Map<number, { numero: number | null; descripcion: string | null }>> {
  const rows = await getDb().select().from(schema.museConceptos).where(eq(schema.museConceptos.batchId, batchId));
  return new Map(rows.map((r) => [r.videoId, { numero: typeof r.concepto.numero === "number" ? r.concepto.numero : null, descripcion: r.descripcionPost }]));
}

/**
 * Los vídeos montados del lote (última versión de cada uno) con un enlace de descarga firmado y la descripción para
 * publicar: la del concepto de Muse o, si no hay, la de la cola de publicación de la app.
 */
export async function videosListos(user: AuthUser, batchId: number, base: string, clave: string, now: Date = new Date()) {
  // Muse publica sin nadie delante: solo recibe lo que la revisión dio por bueno.
  const files = (await batchEditFiles(user, batchId)).filter((file) => file.reviewOk);
  const conceptos = await conceptosDe(batchId);
  const ids = files.map((f) => f.edit.id);
  const publicadas = ids.length
    ? await getDb()
        .select({ editId: schema.publications.editId, description: schema.publications.description })
        .from(schema.publications)
        .where(inArray(schema.publications.editId, ids))
        .orderBy(desc(schema.publications.id))
    : [];
  const descPublicacion = new Map<number, string>();
  for (const p of publicadas) if (!descPublicacion.has(p.editId)) descPublicacion.set(p.editId, p.description);
  const total = (await batchView(user, batchId)).rows.length;
  return {
    lote_id: batchId,
    montados: files.length,
    total,
    videos: files.map((f) => {
      const enlace = enlaceVideo(base, clave, f.edit.id, now);
      return {
        numero: f.number,
        video_id: f.videoId,
        cuenta: f.account,
        archivo: f.fileName,
        version: f.version,
        megas: Math.round((f.size / 1024 / 1024) * 10) / 10,
        descargar: enlace.url,
        enlace_caduca: enlace.caduca,
        concepto: conceptos.get(f.videoId)?.numero ?? null,
        descripcion: conceptos.get(f.videoId)?.descripcion ?? descPublicacion.get(f.edit.id) ?? null,
      };
    }),
  };
}

/** El montaje que pide un enlace firmado (`/api/muse/videos/[editId]`), o `null`. */
export async function montajeParaDescarga(editId: number) {
  const [edit] = await getDb()
    .select({ id: schema.edits.id, size: schema.edits.size, storageKey: schema.edits.storageKey, videoId: schema.edits.videoId })
    .from(schema.edits)
    .where(eq(schema.edits.id, editId));
  return edit ?? null;
}
