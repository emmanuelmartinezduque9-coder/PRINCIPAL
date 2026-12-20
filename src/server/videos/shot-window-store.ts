import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { inspectShotWindow, shotSpeed, type ShotWindow } from "./shot-window";

/** La clave incluye acción y duración: un nuevo desglose nunca reutiliza una decisión vieja. */
export async function storedShotWindow(input: Parameters<typeof inspectShotWindow>[0] & { jobId: string | null; videoId: number; shotIndex: number }): Promise<ShotWindow> {
  const pace = input.historia ? "fast" : input.speech ? "normal" : input.pace ?? "fast";
  try {
    const [row] = await getDb().select({ id: schema.generations.id, raw: schema.generations.raw }).from(schema.generations)
      .innerJoin(schema.generationResults, eq(schema.generationResults.generationId, schema.generations.id))
      .where(and(eq(schema.generations.videoId, input.videoId), eq(schema.generationResults.jobId, input.jobId ?? ""))).limit(1);
    const key = JSON.stringify([input.shotIndex, input.description, input.speech, input.context, input.durationMs, ...(input.golpe ? ["golpe"] : [])]);
    const raw = row?.raw as { shotWindows?: Record<string, ShotWindow> } | null;
    if (raw?.shotWindows?.[key]) return { ...raw.shotWindows[key], speed: shotSpeed(raw.shotWindows[key].speed, pace) };
    const decision = await inspectShotWindow({ ...input, stepKey: `${input.stepKey}:${createHash("sha256").update(key).digest("hex").slice(0, 16)}` });
    if (row) await getDb().update(schema.generations).set({ raw: sql`jsonb_set(coalesce(${schema.generations.raw}, '{}'::jsonb), '{shotWindows}', coalesce(${schema.generations.raw}->'shotWindows', '{}'::jsonb) || ${JSON.stringify({ [key]: decision })}::jsonb)` }).where(eq(schema.generations.id, row.id));
    return decision;
  } catch { return { startMs: input.historia ? -1 : 0, speed: shotSpeed(undefined, pace) }; }
}

export async function readShotWindow(videoId: number, jobId: string, shotIndex: number, description: string, speech: string | undefined, context: string | undefined, durationMs: number): Promise<ShotWindow | undefined> {
  const [row] = await getDb().select({ raw: schema.generations.raw }).from(schema.generations)
    .innerJoin(schema.generationResults, eq(schema.generationResults.generationId, schema.generations.id))
    .where(and(eq(schema.generations.videoId, videoId), eq(schema.generationResults.jobId, jobId))).limit(1);
  return (row?.raw as { shotWindows?: Record<string, ShotWindow> } | null)?.shotWindows?.[JSON.stringify([shotIndex, description, speech || undefined, context, durationMs])];
}
