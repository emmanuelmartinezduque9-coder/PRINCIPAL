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


// ───────────────────────── Cuerpo generado de un «Solo gancho» ─────────────────────────

/**
 * Orden de Emmanuel (29/11/2026, vídeo 125 de ReifenGlanz): cuando la tarjeta de un «Solo gancho» pide que el resto
 * del vídeo se genere («el gancho con Genjutsu y el resto con Seedance 2.5 mostrando cómo saca el producto…»), el
 * desglose devuelve ese cuerpo en tomas (`Analysis.generatedBody`). El gancho se hace como siempre (su imagen y su
 * clip); cada toma del cuerpo es un clip de Seedance 2.5 (`clip:N`, N ≥ 1) sin imagen propia, con su Topaz, y el
 * montaje las pone como cuerpo, en lugar de los cuerpos de la biblioteca.
 */
export interface BodyShot {
  durationS: number;
  description: string;
  place: string;
  action: string;
  keepObjects: string[];
  peopleIds: string[];
  productVisible: boolean;
  packagingVisible: boolean;
  workingVisible: boolean;
  search: string;
  videoPrompt: string;
}

/** Lo que dura como mucho y como poco una toma del cuerpo generado. */
export const BODY_SHOT_MIN_S = 1.5;
export const BODY_SHOT_MAX_S = 8;

/**
 * Las tomas del vídeo de un «Solo gancho» con cuerpo generado, en el mismo formato que «Desde cero»: la 0 es el gancho
 * (de 0 al final del tramo) y las siguientes, el cuerpo a continuación. `null` si no lleva cuerpo generado.
 */
export function bodyShotsOf(result: Record<string, unknown> | null | undefined, segmentMs: number | null): ShotPlace[] | null {
  const body = result?.generatedBody as BodyShot[] | null | undefined;
  if (!Array.isArray(body) || body.length === 0 || !segmentMs) return null;
  const hook: ShotPlace = { startS: 0, endS: segmentMs / 1000, place: "hook", action: "gancho", keepObjects: [], ownerEnvironment: false, imagePrompt: "", videoPrompt: "" };
  const out: ShotPlace[] = [hook];
  let at = segmentMs / 1000;
  for (const shot of body.slice(0, MAX_SHOTS)) {
    const length = Math.min(BODY_SHOT_MAX_S, Math.max(BODY_SHOT_MIN_S, Number(shot.durationS) || 3));
    out.push({
      startS: at,
      endS: at + length,
      place: shot.place,
      action: shot.action,
      keepObjects: shot.keepObjects ?? [],
      ownerEnvironment: false,
      imagePrompt: "",
      videoPrompt: shot.videoPrompt,
      description: shot.description,
      peopleIds: shot.peopleIds ?? [],
      productVisible: shot.productVisible,
      packagingVisible: shot.packagingVisible,
      workingVisible: shot.workingVisible,
      search: shot.search,
    });
    at += length;
  }
  return out;
}

/** Las tomas de un vídeo con varias (un «Desde cero», o un «Solo gancho» con cuerpo generado), o `null`. */
export function multiShotsOf(kind: string, result: Record<string, unknown> | null | undefined, segmentMs: number | null): ShotPlace[] | null {
  if (kind === "desde_cero") return shotsOf(result, segmentMs);
  if (kind === "solo_gancho") return bodyShotsOf(result, segmentMs);
  return null;
}
