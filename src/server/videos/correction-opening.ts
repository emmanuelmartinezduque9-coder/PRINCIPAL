import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { getObjectStore } from "@/lib/object-store";
import os from "node:os";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { enqueueJob } from "@/jobs/boss";
import type { HfImageRequest } from "@/connectors/higgsfield";
import type { AuthUser } from "@/server/auth";
import { ensureMedia } from "@/server/higgsfield";
import { HttpError } from "@/server/http";
import { extractFrames } from "@/server/media/ffmpeg";
import { buildFrameRequest } from "./frame";
import { changesAppearance, prioritizeCorrection, sameCorrectionOpening, type CorrectionRange } from "./correccion-tramo";
import { generationLock, SUBMIT_JOB, type GenDeps } from "./generations";
import type { Video } from "./videos";

export const CORRECTION_OPENING_KIND = "frame:99";
export const CORRECTION_OPENING_PENDING = "CORRECTION_OPENING_PENDING";
interface OpeningMarker extends CorrectionRange { sourceGenerationId: number; reason: string; requestAfterId?: number }
const pending = () => new HttpError(409, "Preparando la imagen corregida del tramo.", CORRECTION_OPENING_PENDING);

async function previousFrame(video: Video, startMs: number, source: { url: string; jobId?: string }, deps: GenDeps, referenceFrame = false): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "correction-opening-"));
  try {
    const input = path.join(dir, "previous.mp4");
    const { storedOriginalKey } = await import("./archive");
    const store = getObjectStore();
    const key = source.jobId && store ? await storedOriginalKey(source.jobId) : null;
    if (referenceFrame && (!store || !video.referenceStorageKey)) throw new HttpError(409, "Falta el original para preparar el inicio del tramo replicado.");
    if (referenceFrame && store && video.referenceStorageKey) await store.download(video.referenceStorageKey, input);
    else if (key && store) await store.download(key, input);
    else {
      const { openClipStream } = await import("./clip");
      const { body } = await openClipStream(source.url, { fetch: deps.fetch });
      await pipeline(Readable.fromWeb(body as import("node:stream/web").ReadableStream), createWriteStream(input));
    }
    const [frame] = await extractFrames(input, [startMs]);
    return await ensureMedia(video.createdBy, { bytes: frame.jpeg, filename: `tramo-${video.id}-${startMs}.jpg`, contentType: "image/jpeg", type: "image" }, deps);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

/** Imagen auxiliar del tramo: nunca cambia la apertura aprobada del vídeo. Se envía una sola vez. */
export async function correctionOpening(
  user: AuthUser, video: Video, range: CorrectionRange, reason: string,
  source: { generationId: number; url: string; jobId?: string }, deps: GenDeps = {},
  options: { imageRequest?: () => Promise<HfImageRequest>; usePreviousFrame?: boolean; referenceFrame?: boolean } = {},
): Promise<string> {
  if (!changesAppearance(reason) && !options.referenceFrame) {
    if (range.startMs > 0 || options.usePreviousFrame) return previousFrame(video, range.startMs, source, deps);
    const [approved] = await getDb().select({ jobId: schema.generationResults.jobId }).from(schema.generationResults)
      .where(and(eq(schema.generationResults.id, video.approvedFrameResultId ?? 0), eq(schema.generationResults.ok, true)));
    if (!approved) throw new HttpError(409, "Aprueba primero la imagen inicial.");
    return approved.jobId;
  }
  const marker: OpeningMarker = { ...range, sourceGenerationId: source.generationId, reason, requestAfterId: video.ownerRedo?.afterId ?? video.review?.action?.sourceRunId };
  // jsonb no conserva el orden de las claves: la identidad se compara por valores.
  const find = (rows: Array<typeof schema.generations.$inferSelect>) => rows.find(row => {
    const stored = (row.request as { _correctionOpening?: OpeningMarker })._correctionOpening;
    return sameCorrectionOpening(stored, marker);
  });
  const rows = await getDb().select().from(schema.generations)
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.kind, CORRECTION_OPENING_KIND))).orderBy(desc(schema.generations.id));
  const existing = find(rows);
  if (existing) {
    if (existing.status === "done") {
      const [result] = await getDb().select({ jobId: schema.generationResults.jobId }).from(schema.generationResults)
        .where(and(eq(schema.generationResults.generationId, existing.id), eq(schema.generationResults.ok, true)));
      if (result) return result.jobId;
    }
    if (["failed", "not_sent"].includes(existing.status)) throw new HttpError(409, existing.error ?? "Falló la imagen de corrección. Revisa su resultado antes de repetirla.", "CORRECTION_OPENING_FAILED");
    throw pending();
  }
  // Construcción habitual: conserva producto, reparto y referencias reales de Pinterest.
  const request = options.imageRequest ? await options.imageRequest() : (await buildFrameRequest(user, { ...video, frameCount: 1 }, deps)).request as HfImageRequest;
  const first = range.startMs > 0 || options.usePreviousFrame || options.referenceFrame ? await previousFrame(video, range.startMs, source, deps, options.referenceFrame) : null;
  const imagePrompt = first
    ? `Edit ONLY the requested appearance in image [${request.medias.length + 1}], the exact first frame of this shot. Preserve its camera, background, composition and people except what the owner's correction changes. Other attached images are product and environment references. Do not reconstruct the video's opening.\n\n${request.prompt}`
    : request.prompt;
  const prepared = { ...request, prompt: prioritizeCorrection(imagePrompt, reason), medias: [...request.medias, ...(first ? [{ role: "image_references" as const, value: first }] : [])], _correctionOpening: marker };
  const result = await getDb().transaction(async tx => {
    await generationLock(tx, video.id);
    const current = await tx.select().from(schema.generations)
      .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.kind, CORRECTION_OPENING_KIND))).orderBy(desc(schema.generations.id));
    const already = find(current);
    if (already) return { id: already.id, created: false };
    if (current.some(row => ["intent", "submitting", "submitted", "unknown"].includes(row.status))) throw pending();
    const [inserted] = await tx.insert(schema.generations).values({ videoId: video.id, userId: video.createdBy,
      kind: CORRECTION_OPENING_KIND, round: Math.max(0, ...current.map(row => row.round)) + 1,
      ownerOverride: true, status: "intent", count: 1, quotedCredits: 0, request: prepared }).returning({ id: schema.generations.id });
    return { id: inserted.id, created: true };
  });
  if (result.created) await enqueueJob(SUBMIT_JOB, { userId: video.createdBy, productId: video.productId }, { generationId: result.id });
  throw pending();
}
