import { and, asc, eq, gt } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { redoProgress, type RedoProgress } from "@/lib/redo-progress";

type RedoVideo = { id: number; ownerRedo: { kind: "frame" | "clip"; afterId: number; sceneIndex?: number; clipIndices?: number[] } | null; editStatus: string | null };

/** El avance de la corrección del dueño de un vídeo (`null` si no hay ninguna en marcha). */
export async function redoProgressOf(video: RedoVideo): Promise<RedoProgress | null> {
  if (!video.ownerRedo) return null;
  const rows = await getDb().select({ kind: schema.generations.kind, status: schema.generations.status }).from(schema.generations)
    .where(and(eq(schema.generations.videoId, video.id), gt(schema.generations.id, video.ownerRedo.afterId)))
    .orderBy(asc(schema.generations.id));
  return redoProgress(video.ownerRedo, rows, video.editStatus);
}
