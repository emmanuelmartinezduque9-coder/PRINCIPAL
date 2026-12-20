import { z } from "zod";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { imagePart, textPart, type LlmContent } from "@/llm/content";
import { extractFrames, probeVideo } from "@/server/media/ffmpeg";

export interface ShotWindow { golpeMs?: number; startMs: number; speed: number }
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
export async function inspectShotWindow(input: { historia?: boolean; golpe?: boolean; pace?: Pace; file: string; durationMs: number; description: string; speech?: string; context?: string; stepKey: string; userId: number; productId: number; gateway?: LlmGateway }): Promise<ShotWindow> {
  const pace = input.historia ? "fast" : input.speech ? "normal" : input.pace ?? "fast";
  const clip = await probeVideo(input.file);
  const elegir = async () => {
    const frames = await extractFrames(input.file, Array.from({ length: Math.ceil(clip.durationMs / 250) }, (_, i) => i * 250));
    const content: Exclude<LlmContent, string> = [textPart(JSON.stringify({ action: input.description, speech: input.speech, context: input.context, durationMs: input.durationMs, clipMs: clip.durationMs }))];
    for (const frame of frames) content.push(textPart(`Fotograma ${frame.timeMs} ms`), imagePart(frame.jpeg, "image/jpeg"));
    const answer = await (input.gateway ?? getGateway()).call({ tier: "medium", stepKey: input.stepKey, userId: input.userId, productId: input.productId, rules: [], maxTokens: 1000,
      instructions: input.historia ? `Localiza el plano indicado por context entre los cortes reales. Devuelve startMs dentro del plano al inicio de la acción, incluyendo la frase completa si existe. speed=1. ${input.golpe ? "Devuelve también golpeMs absoluto en el clip cuando el producto toca el suelo, se enciende o hace efecto." : ""}` : `Elige startMs del tramo donde ocurre ENTERA la acción pedida sin defectos. Localiza los cortes visibles: para una pareja selecciona solo el plano solicitado, nunca cruces el corte. speed=${shotSpeed(undefined, pace)} por defecto; hasta ${shotSpeed(2, pace)} SOLO si la acción completa no cabe en durationMs. Con speech speed=1 y la ventana debe contener la frase entera, incluyendo la preparación y el final del habla. Devuelve startMs y speed; no cambies duración ni cortes del montaje.`, content,
      schema: z.object({ golpeMs: z.number().nonnegative().optional(), startMs: z.number().nonnegative(), speed: z.number().min(1).max(shotSpeed(2, pace)) }),
    });
    if (!answer.data) throw new Error("Sin decisión visual");
    return answer.data;
  };
  return input.historia ? elegir() : safeShotWindow(elegir, input.durationMs, clip.durationMs, !!input.speech, pace);
}

/** Sin decisión visual solo se corrige el desfase de un corte cercano al inicio previsto. */
export function inicioDeHistoria(elegido: number, previsto: number, cortes: number[], clipMs: number) {
  if (elegido > 0 && elegido < clipMs) return elegido;
  if (!previsto) return 0;
  return cortes.filter(c => c > 0 && Math.abs(c - previsto) <= 800)
    .sort((a, b) => Math.abs(a - previsto) - Math.abs(b - previsto))[0] ?? previsto;
}

/** El margen se descuenta antes de acelerar. Un plano corto se usa entero a velocidad normal. */
export function ajustarAVentana(startMs: number, cortes: number[], clipMs: number, durationMs: number, speech = false): { startMs: number; speed: number; durationMs: number } {
  const limites = (validos: number[]) => [Math.max(0, ...validos.filter(c => c <= startMs)) + 40, Math.min(clipMs, ...validos.filter(c => c > startMs)) - 40];
  let [inicio, fin] = limites(cortes);
  // Dos cortes a menos de medio segundo son un destello o un corte mal detectado: nunca tiran un montaje ya pagado.
  // Se parte del corte que cierra ese trozo, que es donde empieza el plano de verdad.
  if (fin - inicio < 400) {
    const siguiente = cortes.filter(c => c > startMs).sort((a, b) => a - b)[0];
    if (siguiente !== undefined && clipMs - siguiente >= 480) return ajustarAVentana(siguiente, cortes, clipMs, durationMs, speech);
    [inicio, fin] = [Math.min(inicio, Math.max(0, clipMs - 480)), clipMs - 40];
    startMs = inicio;
  }
  const hueco = fin - inicio;
  const duracion = Math.min(hueco, Math.max(400, durationMs));
  const speed = Math.min(speech ? 1.1 : 1.5, hueco / duracion);
  return { startMs: Math.max(inicio, Math.min(startMs, fin - Math.ceil(duracion * speed - 1e-8))), speed, durationMs: duracion };
}
