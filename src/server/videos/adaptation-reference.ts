import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getObjectStore } from "@/lib/object-store";
import { adaptationShots, adaptationShotTimeline, selectAdaptationShots } from "@/lib/adaptation-shots";
import type { AuthUser } from "@/server/auth";
import { ensureMedia } from "@/server/higgsfield";
import { HttpError } from "@/server/http";
import { detectCuts, extractAudio, extractFrames, frameTimesMs, normalizeClip, probeVideo, spliceVideoRanges } from "@/server/media/ffmpeg";
import { adaptationSha256, adaptationSource, type AdaptationSnapshot } from "./adaptacion-cuentas";
import { getVideoFor } from "./videos";

type SourceEdit = NonNullable<AdaptationSnapshot["sourceEdit"]>;

/** Lee exactamente la versión congelada; no cae a otra versión ni a la referencia del competidor. */
async function withSourceEdit<T>(videoId: number, edit: SourceEdit, read: (file: string, dir: string) => Promise<T>): Promise<T> {
  const [row] = await getDb().select().from(schema.edits).where(and(eq(schema.edits.id, edit.id), eq(schema.edits.videoId, videoId)));
  if (!row || row.version !== edit.version) throw new HttpError(409, "El montaje de origen ya no está disponible.");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "adaptacion-planos-"));
  try {
    const file = path.join(dir, "montaje.mp4");
    if (row.storageKey) {
      const store = getObjectStore();
      if (!store) throw new HttpError(503, "El almacén de vídeos no está disponible.");
      await store.download(row.storageKey, file);
    } else if (row.data) await fs.writeFile(file, row.data);
    else throw new HttpError(409, "Falta el archivo del montaje de origen.");
    return await read(file, dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Los planos pertenecen al MP4 terminado, no a los resultados `clip:N` del proveedor. Solo lecturas. */
export async function adaptationShotSource(user: AuthUser, videoId: number, selected?: unknown): Promise<AdaptationSnapshot> {
  const snapshot = await adaptationSource(user, videoId);
  const [edit] = await getDb().select({ id: schema.edits.id, version: schema.edits.version, durationMs: schema.edits.durationMs, storageKey: schema.edits.storageKey }).from(schema.edits)
    .where(eq(schema.edits.videoId, videoId)).orderBy(desc(schema.edits.version)).limit(1);
  if (!edit) throw new HttpError(409, "Elige un vídeo con un montaje terminado para seleccionar sus clips.");
  const cuts = await withSourceEdit(videoId, edit, (file) => detectCuts(file));
  const shots = adaptationShots(edit.durationMs, cuts);
  return selectAdaptationShotSnapshot({ ...snapshot, sourceEdit: edit, shots }, selected);
}

/** Selecciona sobre UNA captura: el hash completo y los rangos nunca proceden de lecturas distintas. */
export function selectAdaptationShotSnapshot(snapshot: AdaptationSnapshot, selected?: unknown): AdaptationSnapshot {
  let chosen;
  try { chosen = selectAdaptationShots(snapshot.shots ?? [], selected); }
  catch (error) { throw new HttpError(400, (error as Error).message); }
  const { snapshotSha256: _sha, createdAt, ...base } = snapshot;
  void _sha;
  const version = { ...base, shots: chosen };
  return { ...version, createdAt, snapshotSha256: adaptationSha256(version) };
}

/** Miniatura del instante medio en el montaje elegido, sin subida ni trabajo de generación. */
export async function readAdaptationShotFrame(user: AuthUser, videoId: number, version: number, ms: number): Promise<Buffer> {
  await getVideoFor(user, videoId);
  const [edit] = await getDb().select({ id: schema.edits.id, version: schema.edits.version, durationMs: schema.edits.durationMs, storageKey: schema.edits.storageKey }).from(schema.edits)
    .where(and(eq(schema.edits.videoId, videoId), eq(schema.edits.version, version))).limit(1);
  if (!edit || !Number.isSafeInteger(ms) || ms < 0 || ms >= edit.durationMs) throw new HttpError(400, "El fotograma no pertenece al montaje elegido.");
  return withSourceEdit(videoId, edit, async (file) => (await extractFrames(file, [ms]))[0].jpeg);
}

/** Preparación sin generación: el mismo recorte alimenta proveedor, desglose, fotogramas y audio de montaje. */
export async function prepareAdaptationReference(user: AuthUser, snapshot: AdaptationSnapshot) {
  if (!snapshot.sourceEdit || !snapshot.shots?.length) throw new HttpError(409, "Falta la selección de clips de origen.");
  return withSourceEdit(snapshot.sourceVideo.id, snapshot.sourceEdit, async (file, dir) => {
    const reference = path.join(dir, "seleccion.mp4");
    const silent = path.join(dir, "proveedor.mp4");
    const audioFile = path.join(dir, "audio.m4a");
    await spliceVideoRanges(file, reference, snapshot.shots!);
    const timeline = adaptationShotTimeline(snapshot.shots!);
    const probe = await probeVideo(reference);
    const frames = await extractFrames(reference, frameTimesMs(timeline.durationMs));
    const audio = await extractAudio(reference, audioFile, timeline.durationMs) ? await fs.readFile(audioFile) : null;
    await normalizeClip(reference, silent, timeline.durationMs);
    const store = getObjectStore();
    if (!store) throw new HttpError(503, "El almacén de vídeos no está disponible.");
    const storageKey = `adaptaciones/${user.id}/${snapshot.snapshotSha256}.mp4`;
    await store.putFile(storageKey, reference, { contentType: "video/mp4" });
    const mediaId = await ensureMedia(user.id, { bytes: await fs.readFile(silent), filename: "adaptacion.mp4", contentType: "video/mp4", type: "video" });
    return { ...timeline, width: probe.width, height: probe.height, frames, audio, storageKey, mediaId };
  });
}

export async function saveAdaptationReference(videoId: number, prepared: Awaited<ReturnType<typeof prepareAdaptationReference>>) {
  return getDb().transaction(async (tx) => {
    const [video] = await tx.update(schema.videos).set({ referenceStatus: "ready", referenceSource: "file", referenceUrl: null,
      referenceDurationMs: prepared.durationMs, segmentDurationMs: prepared.durationMs, cutsMs: prepared.cutsMs,
      referenceWidth: prepared.width, referenceHeight: prepared.height, referenceMediaId: prepared.mediaId,
      referenceStorageKey: prepared.storageKey, updatedAt: new Date() }).where(eq(schema.videos.id, videoId)).returning();
    await tx.insert(schema.videoFrames).values(prepared.frames.map((frame, index) => ({ videoId, index, timeMs: frame.timeMs, mime: "image/jpeg", size: frame.jpeg.length, data: frame.jpeg })));
    if (prepared.audio) await tx.insert(schema.videoReferenceAudio).values({ videoId, mime: "audio/mp4", size: prepared.audio.length, durationMs: prepared.durationMs, data: prepared.audio });
    return video;
  });
}

/** Composición de la primera toma incluida, leída de la versión congelada del montaje. */
export async function readSelectedAdaptationComposition(snapshot: AdaptationSnapshot): Promise<Buffer> {
  const shot = snapshot.shots?.[0];
  if (!shot || !snapshot.sourceEdit) throw new HttpError(409, "Falta el primer clip seleccionado.");
  return withSourceEdit(snapshot.sourceVideo.id, snapshot.sourceEdit, async (file) => (await extractFrames(file, [Math.floor((shot.startMs + shot.endMs) / 2)]))[0].jpeg);
}
