import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { enqueueJob } from "@/jobs/boss";
import { defineJob } from "@/jobs/registry";
import { MAX_ATTEMPTS } from "@/jobs/steps";
import { reviewVideo } from "@/server/videos/revisor";

const REVIEW_JOB = "video.revisar";

defineJob<{ videoId: number; editRunId: number }>(REVIEW_JOB, async ({ videoId, editRunId }, ctx) => {
  if (!Number.isSafeInteger(videoId) || !Number.isSafeInteger(editRunId)) throw new Error("Revisión sin vídeo o montaje válido");
  await reviewVideo(videoId, editRunId, ctx);
}, "Revisar el vídeo terminado");

export async function queueReview(userId: number, productId: number, videoId: number, editRunId: number): Promise<void> {
  await enqueueJob(REVIEW_JOB, { userId, productId }, { videoId, editRunId });
}

/** La recuperación se detiene cuando un paso agota sus reintentos técnicos. */
export async function reviewAttemptsExhausted(editRunId: number): Promise<boolean> {
  const failed = await getDb().select({ key: schema.jobSteps.key }).from(schema.jobSteps)
    .where(and(sql`${schema.jobSteps.key} like ${`video.revisar:${editRunId}:%`}`, eq(schema.jobSteps.status, "failed"), sql`${schema.jobSteps.attempts} >= ${MAX_ATTEMPTS}`)).limit(1);
  return failed.length > 0;
}
