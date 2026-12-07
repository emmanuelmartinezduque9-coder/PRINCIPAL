import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { HttpError } from "@/server/http";

/** Una pausa de lote requiere reanudación explícita, también para trabajo ya encolado. */
export async function batchPaused(videoId: number, onlyCredits = false): Promise<boolean> {
  const [row] = await getDb().select({ status: schema.batches.status, pause: schema.batches.pause }).from(schema.videos)
    .innerJoin(schema.batches, eq(schema.batches.id, schema.videos.batchId))
    .where(eq(schema.videos.id, videoId));
  return row?.status === "pausado" && (!onlyCredits || row.pause?.kind === "saldo");
}

export async function requireBatchRunning(videoId: number): Promise<void> {
  if (await batchPaused(videoId)) throw new HttpError(409, "El lote está en pausa.");
}

/** Solo el trabajo concreto pedido desde la tarjeta puede atravesar una pausa manual. */
export async function ownerRedoPending(videoId: number, kind: "frame" | "clip", sceneIndex?: number): Promise<boolean> {
  const [video] = await getDb().select({ redo: schema.videos.ownerRedo }).from(schema.videos).where(eq(schema.videos.id, videoId));
  return video?.redo?.kind === kind && (sceneIndex === undefined || (video.redo.sceneIndex ?? 0) === sceneIndex);
}

/**
 * El desglose que necesita una petición del dueño desde la tarjeta también atraviesa la pausa del lote. Sin esto, rehacer la
 * imagen de un vídeo de un lote en pausa con el desglose desfasado se quedaba parado sin avisar (MuffelGrün vídeo 7 del
 * lote 53, 07/12/2026: «El lote está en pausa» tragado por el barrido).
 */
export async function analysisBlockedByPause(videoId: number): Promise<boolean> {
  if (!await batchPaused(videoId)) return false;
  const [video] = await getDb().select({ redo: schema.videos.ownerRedo }).from(schema.videos).where(eq(schema.videos.id, videoId));
  return !video?.redo;
}
