import { z } from "zod";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { imagePart, textPart, type LlmContent } from "@/llm/content";
import { extractFrames, probeVideo } from "@/server/media/ffmpeg";

export interface ShotWindow { startMs: number; speed: number }
export type Pace = "fast" | "normal" | "legacy";
export function shotSpeed(speed: number | undefined, pace: Pace): number {
  if (pace === "normal") return 1;
  const requested = Number.isFinite(speed) ? speed! : 1;
  return pace === "fast" ? Math.max(1.3, Math.min(1.5, requested)) : Math.max(1, Math.min(1.25, requested));
}
export function validateShotWindow(value: Partial<ShotWindow> | null | undefined, durationMs: number, clipMs: number, speech = false, pace: Pace = "fast"): ShotWindow {
  const speed = Math.max(1, Math.min(shotSpeed(value?.speed, speech ? "normal" : pace), clipMs / durationMs));
  const startMs = Math.max(0, Math.min(Number.isFinite(value?.startMs) ? value!.startMs! : 0, clipMs - durationMs * speed));
  return { startMs, speed };
}
export async function safeShotWindow(choose: () => Promise<ShotWindow>, durationMs: number, clipMs: number, speech = false, pace: Pace = "fast"): Promise<ShotWindow> {
  try { return validateShotWindow(await choose(), durationMs, clipMs, speech, pace); }
  catch { return validateShotWindow(null, durationMs, clipMs, speech, pace); }
}
export async function inspectShotWindow(input: { pace?: Pace; file: string; durationMs: number; description: string; speech?: string; context?: string; stepKey: string; userId: number; productId: number; gateway?: LlmGateway }): Promise<ShotWindow> {
  const pace = input.speech ? "normal" : input.pace ?? "fast";
  const clip = await probeVideo(input.file);
  return safeShotWindow(async () => {
    const frames = await extractFrames(input.file, Array.from({ length: Math.ceil(clip.durationMs / 250) }, (_, i) => i * 250));
    const content: Exclude<LlmContent, string> = [textPart(JSON.stringify({ action: input.description, speech: input.speech, context: input.context, durationMs: input.durationMs, clipMs: clip.durationMs }))];
    for (const frame of frames) content.push(textPart(`Fotograma ${frame.timeMs} ms`), imagePart(frame.jpeg, "image/jpeg"));
    const answer = await (input.gateway ?? getGateway()).call({ tier: "medium", stepKey: input.stepKey, userId: input.userId, productId: input.productId, rules: [], maxTokens: 1000,
      instructions: `Elige startMs del tramo donde ocurre ENTERA la acción pedida sin defectos. Localiza los cortes visibles: para una pareja selecciona solo el plano solicitado, nunca cruces el corte. speed=${shotSpeed(undefined, pace)} por defecto; hasta ${shotSpeed(2, pace)} SOLO si la acción completa no cabe en durationMs. Con speech speed=1 y la ventana debe contener la frase entera, incluyendo la preparación y el final del habla. Devuelve startMs y speed; no cambies duración ni cortes del montaje.`, content,
      schema: z.object({ startMs: z.number().nonnegative(), speed: z.number().min(1).max(shotSpeed(2, pace)) }),
    });
    if (!answer.data) throw new Error("Sin decisión visual");
    return answer.data;
  }, input.durationMs, clip.durationMs, !!input.speech, pace);
}
