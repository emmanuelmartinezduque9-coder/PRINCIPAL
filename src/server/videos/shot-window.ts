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

interface TomaMontaje {
  durationMs: number; startMs?: number; speed?: number; description?: string;
  ventana?: { startMs: number; endMs: number };
  golpe?: boolean; golpeMs?: number; speech?: unknown;
}

export function velocidadCamara(descripcion: string | undefined, speed: number) {
  return /\b(?:push(?:es|ing)?[ -]?in|zoom(?:s|ing)?|punch[ -]?in|dolly[ -]in)\b/i.test(descripcion ?? "") ? Math.min(speed, 1.15) : speed;
}

/** Un archivo, intervalos semiabiertos en tiempo fuente. Conserva los índices del montaje original. */
export function sinRepetir<T extends TomaMontaje>(tomas: T[], cortes: number[], ms: number,
  extremos = [0, tomas.length - 1]) {
  const limites = [0, ...cortes.filter(c => c > 0 && c < ms).sort((a, b) => a - b), ms];
  const fin = (t: TomaMontaje) => (t.startMs ?? 0) + Math.ceil(t.durationMs * (t.speed ?? 1) - 1e-8);
  const entradas = tomas.map((t, i) => {
    const speed = velocidadCamara(t.description, t.speed ?? 1);
    // Al limitar un zoom, desplazar la ventana dentro del tramo original para conservar el golpe real.
    let startMs = Math.round(t.startMs ?? 0);
    if (t.golpe && t.golpeMs != null && t.golpeMs >= startMs + speed * t.durationMs && t.golpeMs < fin(t)) {
      startMs = Math.min(fin(t) - Math.ceil(speed * t.durationMs), Math.round(t.golpeMs - speed * t.durationMs / 2));
    }
    const previsto = t.ventana?.startMs ?? startMs;
    const fija = !!(t.speech || t.golpe || extremos.includes(i));
    return { i, t: { ...t, startMs, speed }, previsto, fija };
  });
  const prioridad = [...entradas].sort((a, b) => Number(!!b.t.golpe) - Number(!!a.t.golpe)
    || Number(!!b.t.speech) - Number(!!a.t.speech)
    || Math.abs(a.t.startMs - a.previsto) - Math.abs(b.t.startMs - b.previsto) || a.i - b.i);
  const usadas = new Map<number, typeof entradas[number]["t"]>();
  for (const { i, t } of prioridad) {
    if (t.startMs >= 0 && fin(t) <= ms && t.durationMs >= 400 &&
        ![...usadas.values()].some(u => t.startMs < fin(u) && u.startMs < fin(t))) usadas.set(i, t);
  }
  // Primero las imprescindibles. Si hace falta, liberamos las opcionales y las recolocamos después.
  for (const obligatoria of [true, false]) {
    for (const { i, t, previsto, fija } of entradas) {
      if (usadas.has(i) || fija !== obligatoria) continue;
      const buscar = () => {
        const huecos = [];
        for (let j = 1; j < limites.length; j++) {
          let desde = limites[j - 1] + 40;
          const hasta = limites[j] - 40;
          const ocupadas = [...usadas.values()].filter(u => fin(u) > desde && u.startMs < hasta).sort((a, b) => a.startMs - b.startMs);
          for (const u of [...ocupadas, undefined]) {
            const libre = (u?.startMs ?? hasta) - desde;
            if (libre >= 400) {
              const durationMs = Math.min(libre, Math.max(400, t.durationMs));
              const speed = Math.min(t.speed, libre / durationMs);
              const startMs = Math.max(desde, Math.min(previsto, desde + libre - Math.ceil(durationMs * speed - 1e-8)));
              const fuera = [...usadas].filter(([k, v]) => k < i ? v.startMs > startMs : v.startMs < startMs).length;
              huecos.push({ startMs, durationMs, speed, fuera, usado: ocupadas.length > 0 });
            }
            if (u) desde = fin(u);
          }
        }
        // Una opcional solo se mueve a un hueco entre sus vecinas: fuera de ahí puede haber un gancho rodado otra vez
        // (los primeros 4 s del cuerpo de los vídeos 591 y 592) y se repetiría la escena. Antes, se quita.
        const entreVecinas = [...usadas.keys()].some(k => k < i) && [...usadas.keys()].some(k => k > i);
        return huecos.filter(h => fija || (entreVecinas && h.fuera === 0)).sort((a, b) => a.fuera - b.fuera || Number(a.usado) - Number(b.usado) ||
          Math.abs(a.startMs - previsto) - Math.abs(b.startMs - previsto) || b.durationMs - a.durationMs)[0];
      };
      let sitio = buscar();
      if (!sitio && fija) {
        for (const k of usadas.keys()) if (!entradas[k].fija) usadas.delete(k);
        sitio = buscar();
        // Último recurso: acortar extremos sin voz, dentro del material ya reservado.
        if (!sitio) for (const [k, u] of usadas) {
          if (u.speech || u.golpe || fin(u) - u.startMs <= 400) continue;
          if (k > i) u.startMs = fin(u) - 400;
          u.durationMs = 400;
          u.speed = 1;
          sitio = buscar();
          if (sitio) break;
        }
        if (!sitio) throw new Error("No hay espacio sin repetir para conservar las tomas obligatorias.");
      }
      if (sitio) usadas.set(i, { ...t, startMs: sitio.startMs, durationMs: sitio.durationMs, speed: sitio.speed });
    }
  }
  return entradas.flatMap(({ i }) => {
    const t = usadas.get(i);
    if (!t) return [];
    if (t.golpe && (t.golpeMs == null || t.golpeMs < t.startMs || t.golpeMs >= fin(t))) t.golpeMs = (t.startMs + fin(t)) / 2;
    return [t];
  });
}
