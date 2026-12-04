import { z } from "zod";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { imagePart, textPart, type LlmContent } from "@/llm/content";
import { extractFrames, probeVideo } from "@/server/media/ffmpeg";

export interface ShotWindow { startMs: number; speed: number }
export function validateShotWindow(value: Partial<ShotWindow> | null | undefined, durationMs: number, clipMs: number, speech = false): ShotWindow {
  const speed = speech ? 1 : Math.max(1, Math.min(1.25, Number.isFinite(value?.speed) ? value!.speed! : 1, clipMs / durationMs));
  const startMs = Math.max(0, Math.min(Number.isFinite(value?.startMs) ? value!.startMs! : 0, clipMs - durationMs * speed));
  return { startMs, speed };
}
export async function safeShotWindow(choose: () => Promise<ShotWindow>, durationMs: number, clipMs: number, speech = false): Promise<ShotWindow> {
  try { return validateShotWindow(await choose(), durationMs, clipMs, speech); }
  catch { return { startMs: 0, speed: 1 }; }
}
export async function inspectShotWindow(input: { file: string; durationMs: number; description: string; speech?: string; context?: string; stepKey: string; userId: number; productId: number; gateway?: LlmGateway }): Promise<ShotWindow> {
  const clip = await probeVideo(input.file);
  return safeShotWindow(async () => {
    const frames = await extractFrames(input.file, Array.from({ length: Math.ceil(clip.durationMs / 250) }, (_, i) => i * 250));
    const content: Exclude<LlmContent, string> = [textPart(JSON.stringify({ action: input.description, speech: input.speech, context: input.context, durationMs: input.durationMs, clipMs: clip.durationMs }))];
    for (const frame of frames) content.push(textPart(`Fotograma ${frame.timeMs} ms`), imagePart(frame.jpeg, "image/jpeg"));
    const answer = await (input.gateway ?? getGateway()).call({ tier: "medium", stepKey: input.stepKey, userId: input.userId, productId: input.productId, rules: [], maxTokens: 1000,
      instructions: "Elige startMs del tramo donde ocurre ENTERA la acción pedida sin defectos. Localiza los cortes visibles: para una pareja selecciona solo el plano solicitado, nunca cruces el corte. speed=1 por defecto; hasta 1.25 SOLO si la acción completa no cabe en durationMs. Con speech speed=1 y la ventana debe contener la frase entera, incluyendo la preparación y el final del habla. Devuelve startMs y speed; no cambies duración ni cortes del montaje.", content,
      schema: z.object({ startMs: z.number().nonnegative(), speed: z.number().min(1).max(1.25) }),
    });
    if (!answer.data) throw new Error("Sin decisión visual");
    return answer.data;
  }, input.durationMs, clip.durationMs, !!input.speech);
}
