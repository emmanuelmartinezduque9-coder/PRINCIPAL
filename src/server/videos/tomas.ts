import type { AnalysisPlace } from "@/server/videos/analysis";

/**
 * Las tomas de un vídeo «Desde cero» (`desde-cero.ts`), sin dependencias: las usan `tramos.ts`, Pinterest, el lote y
 * el montaje.
 */

/** Como mucho, tomas por vídeo. */
export const MAX_SHOTS = 8;
/** Lo mínimo que dura una toma en el montaje. */
export const MIN_SHOT_MS = 600;
/** Un inicio de toma a menos de esto de un corte de la referencia cae justo en el corte. */
const SNAP_MS = 450;
/** Seedance no hace clips de menos de 4 s ni de más de 15. */
const SEEDANCE_MIN_S = 4;
const SEEDANCE_MAX_S = 15;

/** Lo que una toma lleva además de lo de un sitio (`AnalysisPlace`). */
export interface ShotPlace extends AnalysisPlace {
  /** Qué se ve, en español (para el dueño y para los rótulos). */
  description?: string;
  /** Las personas (ids de `people`) que salen en la toma. */
  peopleIds?: string[];
  /** Si se ve el producto, su caja o el producto funcionando. */
  productVisible?: boolean;
  packagingVisible?: boolean;
  workingVisible?: boolean;
  /** Qué foto real se busca en Pinterest para esta toma (sitio, luz, época), en español. */
  search?: string;
  /** La frase que dicen en voz alta en esta toma, ya en el idioma del anuncio; vacía si nadie habla. */
  speech?: string;
  /** Quién la dice (ids de `people`); vacío si es la voz de quien graba en primera persona. */
  speakers?: string[];
}

// ───────────────────────── Tomas ─────────────────────────

/**
 * Las tomas del desglose, en orden, sin huecos ni solapes y cubriendo el vídeo entero: cada inicio cae en el corte de la
 * referencia más cercano (si está a menos de `SNAP_MS`), la primera empieza en 0, la última acaba al final y lo que
 * quede por debajo de `MIN_SHOT_MS` se junta con la anterior.
 */
export function normalizeShots<T extends { startS: number; endS: number }>(shots: T[], segmentMs: number, cutsMs: number[] = []): T[] {
  const sorted = shots.filter((s) => Number.isFinite(s.startS)).toSorted((a, b) => a.startS - b.startS).slice(0, MAX_SHOTS);
  const out: T[] = [];
  for (const shot of sorted) {
    let startMs = out.length === 0 ? 0 : Math.round(shot.startS * 1000);
    const cut = cutsMs.reduce<number | null>((best, c) => (Math.abs(c - startMs) <= SNAP_MS && (best === null || Math.abs(c - startMs) < Math.abs(best - startMs)) ? c : best), null);
    if (out.length > 0 && cut !== null) startMs = cut;
    startMs = Math.min(segmentMs, Math.max(0, startMs));
    const previous = out.at(-1);
    if (previous) {
      if (startMs - Math.round(previous.startS * 1000) < MIN_SHOT_MS) continue;
      previous.endS = startMs / 1000;
    }
    out.push({ ...shot, startS: startMs / 1000, endS: segmentMs / 1000 });
  }
  const last = out.at(-1);
  if (last && segmentMs - Math.round(last.startS * 1000) < MIN_SHOT_MS && out.length > 1) {
    out.pop();
    out[out.length - 1].endS = segmentMs / 1000;
  }
  // Seedance no pasa de 15 s: una toma más larga se parte en trozos iguales (misma toma, continuada), para que el
  // empalme dure lo mismo que la referencia y los cortes y el drop no se muevan.
  return out.flatMap((shot) => {
    const ms = Math.round((shot.endS - shot.startS) * 1000);
    const pieces = Math.ceil(ms / (SEEDANCE_MAX_S * 1000));
    if (pieces <= 1) return [shot];
    return Array.from({ length: pieces }, (_, i) => ({ ...shot, startS: shot.startS + (i * ms) / pieces / 1000, endS: i === pieces - 1 ? shot.endS : shot.startS + ((i + 1) * ms) / pieces / 1000 }));
  });
}

/** Las tomas guardadas en un desglose de «Desde cero» (sus `places`), o `null`. */
export function shotsOf(result: Record<string, unknown> | null | undefined, segmentMs: number | null): ShotPlace[] | null {
  const places = result?.places as ShotPlace[] | null | undefined;
  if (!Array.isArray(places) || places.length === 0 || !segmentMs) return null;
  return normalizeShots(places.map((p) => ({ ...p })), segmentMs);
}

/** Segundos que se piden a Seedance para una toma (lo que sobra se corta al empalmar). */
export function shotClipSeconds(durationMs: number): number {
  return Math.min(SEEDANCE_MAX_S, Math.max(SEEDANCE_MIN_S, Math.ceil(durationMs / 1000)));
}

