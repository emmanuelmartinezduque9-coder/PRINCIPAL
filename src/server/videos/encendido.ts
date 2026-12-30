/**
 * El instante en que se enciende una lámpara de pared dentro de su clip (orden de Emmanuel, 30/12/2026: «no está
 * sincronizando el boom de la canción cuando se enciende la lámpara»).
 *
 * La vista mira un fotograma cada 0,25 s y dice cuál es el último apagado y el primero encendido; el montador lo afina
 * al fotograma por el salto de luz (`montador/montaje_lampara.py`). Se guarda por clip: volver a montar no pregunta otra
 * vez. Si no se ve el encendido, se monta como cualquier réplica.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSetting, schema, setSetting } from "@/db/client";
import { imagePart, textPart, type LlmContent } from "@/llm/content";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { extractFrames, probeVideo } from "@/server/media/ffmpeg";
import { isWallLamp } from "@/server/videos/lampara-pared";

export interface SwitchOn { apagadoMs: number; encendidoMs: number }

const STEP_MS = 250;
const answerSchema = z.object({ apagadoMs: z.number().nullable(), encendidoMs: z.number().nullable() });

const INSTRUCTIONS = `Ves, en orden, los fotogramas de un vídeo de una lámpara de pared. Busca el MOMENTO en que se enciende por primera vez en cámara: justo antes está apagada y justo después sale su luz y su sombra en la pared, en el mismo plano.
Devuelve apagadoMs (el último fotograma en que sigue apagada) y encendidoMs (el primero en que ya está encendida), con los números rotulados. Una luz de la habitación, un dibujo pintado, una caja o un corte a otro sitio no son el encendido. Si solo se ve ya encendida tras un corte, encendidoMs es el primer fotograma encendido y apagadoMs el anterior. Si no se enciende nunca, devuelve null en los dos.`;

/** Solo valen dos fotogramas de los enseñados, en orden y juntos. */
export function validSwitchOn(answer: z.infer<typeof answerSchema> | null | undefined, clipMs: number): SwitchOn | null {
  if (answer?.encendidoMs == null) return null;
  const on = Math.min(answer.encendidoMs, clipMs);
  if (!(on > 0)) return null;
  const off = answer.apagadoMs != null && answer.apagadoMs < on && on - answer.apagadoMs <= 4 * STEP_MS ? answer.apagadoMs : on - STEP_MS;
  return { apagadoMs: Math.max(0, off), encendidoMs: on };
}

export async function isLampProduct(productId: number): Promise<boolean> {
  const [product] = await getDb().select({ kind: schema.products.kind, name: schema.products.name, summary: schema.products.summary, physicalFacts: schema.products.physicalFacts })
    .from(schema.products).where(eq(schema.products.id, productId));
  return !!product && product.kind !== "cancion" && isWallLamp(product);
}

export async function lampSwitchOn(input: { file: string; productId: number; userId: number; videoId: number; jobId: string | null; gateway?: LlmGateway }): Promise<SwitchOn | null> {
  if (!(await isLampProduct(input.productId))) return null;
  const key = input.jobId ? `encendido:${input.jobId}` : null;
  const saved = key ? await getSetting<SwitchOn>(key) : null;
  if (saved) return saved;
  try {
    const clip = await probeVideo(input.file);
    const frames = await extractFrames(input.file, Array.from({ length: Math.ceil(clip.durationMs / STEP_MS) }, (_, i) => i * STEP_MS));
    const content: Exclude<LlmContent, string> = [];
    for (const frame of frames) content.push(textPart(`Fotograma ${frame.timeMs} ms`), imagePart(frame.jpeg, "image/jpeg"));
    const answer = await (input.gateway ?? getGateway()).call({
      tier: "medium", stepKey: `video:${input.videoId}:encendido:${input.jobId ?? "clip"}`, userId: input.userId, productId: input.productId,
      rules: [], instructions: INSTRUCTIONS, content, maxTokens: 1_000, schema: answerSchema,
    });
    const found = validSwitchOn(answer.data, clip.durationMs);
    if (found && key) await setSetting(key, found);
    return found;
  } catch (error) {
    console.warn(`[encendido] Vídeo ${input.videoId}: no se pudo mirar cuándo se enciende:`, error instanceof Error ? error.message : error);
    return null;
  }
}
