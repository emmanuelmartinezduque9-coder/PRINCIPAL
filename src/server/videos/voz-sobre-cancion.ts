/**
 * La voz doblada de unas frases concretas encima de la canción elegida (vídeo 166, 30/11/2026: «genera la traducción al
 * alemán con ElevenLabs solamente del "tres, dos, uno, vamos a ver cómo sale"… a partir del segundo clip no se tiene que
 * escuchar ninguna voz»). Con una canción elegida el montaje no lleva el audio de la referencia; las frases elegidas
 * (`edit_override.dobladoSolo`, en tiempos de la referencia) se colocan en el vídeo montado donde cae ese momento del
 * gancho replicado (el gancho es la réplica de la referencia desde su principio: su fotograma f es el segundo f/fps de la
 * referencia) y `doblar.py encima` las mezcla sobre la canción y comprueba que se oyen.
 */

/** Lo que hace falta del `plan-aplicado.json` del montador. */
export interface AppliedPlan {
  frames?: number;
  duration_s?: number;
  planos?: Array<{ role: string; in_frame: number; out_frame: number; speed: number; start_s: number; end_s: number }>;
}

export interface Placed {
  /** [desde, hasta] de la frase en la referencia y el segundo del vídeo montado en el que empieza. */
  tramos: Array<{ desde: number; hasta: number; en: number; texto: string; speed?: number }>;
  /** Frases que no caen en ningún plano del gancho (no se pueden colocar). */
  fuera: Array<{ desde: number; hasta: number; texto: string }>;
}

const FPS_DEFAULT = 30;

/** Dónde suena cada frase de la referencia en el vídeo montado (por los planos del gancho, con su velocidad). */
export function placeOnEdit(phrases: Array<{ desde_s: number; hasta_s: number; texto: string }>, applied: AppliedPlan, synchronized = false, selectedSong = false): Placed {
  const fps = applied.frames && applied.duration_s ? applied.frames / applied.duration_s : FPS_DEFAULT;
  const hooks = (applied.planos ?? []).filter((p) => p.role === "hook" || ((synchronized || selectedSong) && p.role === "replica"));
  const placed: Placed = { tramos: [], fuera: [] };
  for (const f of phrases) {
    if (synchronized || selectedSong) {
      const before = placed.tramos.length;
      for (const p of hooks) {
        const desde = Math.max(f.desde_s, p.in_frame / fps);
        const hasta = Math.min(f.hasta_s, p.out_frame / fps);
        if (hasta <= desde) continue;
        const speed = p.speed || 1;
        placed.tramos.push({ desde, hasta, en: p.start_s + (desde - p.in_frame / fps) / speed, speed, texto: f.texto });
      }
      if (selectedSong && placed.tramos.length === before) placed.fuera.push({ desde: f.desde_s, hasta: f.hasta_s, texto: f.texto });
      // Una frase recortada fuera de la referencia no pertenece al vídeo final.
      continue;
    }
    const plano = hooks.find((p) => f.desde_s >= p.in_frame / fps - 0.05 && f.desde_s < p.out_frame / fps);
    if (!plano) {
      placed.fuera.push({ desde: f.desde_s, hasta: f.hasta_s, texto: f.texto });
      continue;
    }
    const en = plano.start_s + (f.desde_s - plano.in_frame / fps) / (plano.speed || 1);
    placed.tramos.push({ desde: f.desde_s, hasta: f.hasta_s, en: Math.max(0, Math.round(en * 1000) / 1000), texto: f.texto });
  }
  return placed;
}

/** Lo que responde `doblar.py encima`. */
export interface OverSongResult {
  ok: boolean;
  error?: string;
  bien?: boolean;
  problemas?: string[];
  tramos?: Array<{ desde: number; hasta: number; en: number; colocado: boolean; oir?: [number, number]; oido?: string; idiomas?: string[]; se_oye?: boolean }>;
  fuera_igual?: number;
  pico?: number;
}

/** Una frase con lo que Whisper oyó en cada tramo (para las notas y la comprobación). */
export function describeOverSong(r: OverSongResult): string {
  const heard = (r.tramos ?? []).filter((t) => t.colocado).map((t) => `${t.oir?.[0]}–${t.oir?.[1]} s: «${t.oido || "nada"}» (${(t.idiomas ?? []).join(", ") || "?"})`);
  return `${heard.join(" · ")}; fuera de la voz, la canción igual (correlación ${r.fuera_igual ?? "?"}); pico ${r.pico ?? "?"}`;
}

/** Ruta automática: un único intento de mezcla; nunca publica una voz sin confirmar. */
export async function selectedSongOverlay(
  placed: Placed,
  render: () => Promise<OverSongResult>,
  publish: () => Promise<void>,
  notes: string[],
  language: string,
): Promise<void> {
  if (placed.fuera.length) notes.push(`Traducción con canción elegida: se omiten frases fuera de lo montado: ${placed.fuera.map(f => `«${f.texto}» (${f.desde}–${f.hasta} s)`).join(", ")}`);
  try {
    const over = placed.tramos.length ? await render() : null;
    if (over?.ok && over.bien && placed.tramos.length) {
      await publish();
      notes.push(`Traducción con canción elegida: voz comprobada: ${describeOverSong(over)}`);
      return;
    }
    notes.push(`Traducción con canción elegida: no se confirmó habla en ${language} en ninguna ventana; queda la canción. ${over?.error ?? over?.problemas?.join("; ") ?? "Sin ventanas montadas"}`);
  } catch {
    notes.push(`Traducción con canción elegida: no se confirmó habla en ${language}; queda la canción (falló la mezcla o su comprobación)`);
  }
}

export function reuseSpeechSkip(selectedSong: boolean, decision: number | undefined, current: number): boolean {
  return !selectedSong && decision === current;
}
