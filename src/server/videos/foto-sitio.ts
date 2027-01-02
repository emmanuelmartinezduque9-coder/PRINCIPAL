import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { awaitsOwnerPhoto, enqueuePinterest, ownerPhotoKey, type PinterestScene } from "@/server/videos/pinterest";
import { checkReferences } from "@/server/videos/referencias";

/**
 * «No encontré una foto del sitio»: la búsqueda terminó sin ninguna que valga, así que se para con una pregunta y él sube
 * la foto (orden de Emmanuel, 02/01/2027, lote 224: el vídeo se quedaba cargando sin decir nada). Nunca se sustituye por
 * un sitio parecido. Con su foto el vídeo sigue solo.
 */
export interface PlacePhotoQuestion { key: string; text: string }

const runs = schema.videoPinterestRefs;

async function waitingRuns(videoId: number) {
  const [analysis] = await getDb()
    .select({ id: schema.videoAnalyses.id })
    .from(schema.videoAnalyses)
    .where(and(eq(schema.videoAnalyses.videoId, videoId), eq(schema.videoAnalyses.status, "done")))
    .orderBy(desc(schema.videoAnalyses.version))
    .limit(1);
  if (!analysis) return [];
  const rows = await getDb().select().from(runs).where(and(eq(runs.videoId, videoId), eq(runs.analysisId, analysis.id))).orderBy(runs.tramo);
  return rows.filter(awaitsOwnerPhoto);
}

export async function placePhotoQuestions(videoId: number): Promise<PlacePhotoQuestion[]> {
  return (await waitingRuns(videoId)).map((run) => {
    const scene = run.scene as PinterestScene | null;
    return { key: ownerPhotoKey(run), text: `No encontré ninguna foto real de este sitio: ${scene?.namedPlace ?? scene?.place ?? "el de la toma"}. Sube una y el vídeo sigue solo.` };
  });
}

/** Guarda la foto del sitio que subió (ya en el almacén, por su huella) y pone la búsqueda en marcha con ella. */
export async function savePlacePhoto(user: AuthUser, videoId: number, input: { key?: unknown; sha256?: unknown }): Promise<void> {
  const [video] = await getDb().select({ createdBy: schema.videos.createdBy }).from(schema.videos).where(eq(schema.videos.id, videoId));
  if (!video || video.createdBy !== user.id) throw new HttpError(404, "Vídeo no encontrado.");
  const [photo] = await checkReferences([{ sha256: input.sha256, role: "fondo" }]);
  const run = (await waitingRuns(videoId)).find((item) => ownerPhotoKey(item) === input.key);
  if (!run) throw new HttpError(409, "Este vídeo ya no necesita la foto.");
  const key = ownerPhotoKey(run);
  await getDb().transaction(async (tx) => {
    const [current] = await tx.select({ answers: schema.videos.ownerAnswers }).from(schema.videos).where(eq(schema.videos.id, videoId)).for("update");
    const answers = (current?.answers ?? []).filter((answer) => answer.key !== key);
    await tx
      .update(schema.videos)
      .set({ ownerAnswers: [...answers, { key, question: "Foto del sitio", answer: photo.sha256, inBrief: false }], updatedAt: new Date() })
      .where(eq(schema.videos.id, videoId));
    await tx.update(runs).set({ status: "pending", attempts: 0, error: null, refs: null, updatedAt: new Date() }).where(eq(runs.id, run.id));
  });
  // Si la cola falla, el seguimiento de cada minuto la vuelve a encolar.
  await enqueuePinterest(run).catch((error) => console.error(`[pinterest] No se pudo encolar la búsqueda ${run.id}:`, error));
}
