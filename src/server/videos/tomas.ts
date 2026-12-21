import { porTomas } from "@/lib/video-por-tomas";
import { cardPlanOf } from "./card-plan";
import { replicaRange, replicaOpeningPlan } from "./segment-plan";
import { isSeedance, type SeedanceModel, MUSE_VIDEO, wanDurationSeconds, isWan, replicaLimitMs, resolveVideoClipModel, type WanFamily } from "@/lib/clip-models";
import type { AnalysisPlace } from "@/server/videos/analysis";

/**
 * Las tomas de un vídeo «Desde cero» (`desde-cero.ts`), sin dependencias: las usan `tramos.ts`, Pinterest, el lote y
 * el montaje.
 */

/** Como mucho, tomas por vídeo. */
export const MAX_SHOTS = 8;
/** Fuentes aisladas para corregir una sola toma de una pareja sin regenerar su vecina. */
export const ISOLATED_SHOT_BASE = 80;
/** Lo mínimo que dura una toma en el montaje. */
export const MIN_SHOT_MS = 600;
/** Un inicio de toma a menos de esto de un corte de la referencia cae justo en el corte. */
const SNAP_MS = 450;
/** Seedance no hace clips de menos de 4 s ni de más de 15. */
const SEEDANCE_MIN_S = 4;
const SEEDANCE_MAX_S_INTERNAL = 15;

/** Lo que una toma lleva además de lo de un sitio (`AnalysisPlace`). */
export interface ShotPlace extends AnalysisPlace {
  historia?: true;
  clipPropio?: boolean;
  estado?: string;
  continuidad?: string;
  golpe?: boolean;
  /** Reserva de índice: no se pide ni se monta (apertura independiente sin cierre). */
  disabled?: boolean;
  /** Índice base cero de la toma anterior de la misma escena, antes/después. */
  continuesFrom?: number;
  sceneIndex?: number;
  /** Id del escenario («mcdonalds», «casa»): una sola imagen por escenario, su primer segundo (Emmanuel, 18/12/2026). */
  sitio?: string;
  /**
   * Método Wan: la acción de esta toma copia un gesto concreto de SU toma de la referencia (presionar la cabeza → levanta
   * las manos → risas). Solo entonces va el tramo de la referencia como `video_references`.
   */
  actionFromReference?: boolean;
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
  /** El resto generado: todas sus escenas, con sus segundos dentro del único clip de Seedance (`bodyScenesOf`). */
  scenes?: BodyScene[];
}

// ───────────────────────── Tomas ─────────────────────────

/**
 * Las tomas del desglose, en orden, sin huecos ni solapes y cubriendo el vídeo entero: cada inicio cae en el corte de la
 * referencia más cercano (si está a menos de `SNAP_MS`), la primera empieza en 0, la última acaba al final y lo que
 * quede por debajo de `MIN_SHOT_MS` se junta con la anterior.
 */
export function normalizeShots<T extends { startS: number; endS: number }>(shots: T[], segmentMs: number, cutsMs: number[] = [], referenceTakes?: ReferenceTake[]): T[] {
  if (referenceTakes?.length && shots.length) {
    // Orden de la idea, nunca sus tiempos alucinados. Una escena por plano real.
    const sourceOf = (i: number) => Math.min(shots.length - 1, Math.floor(i * shots.length / referenceTakes.length));
    return referenceTakes.map((take, i) => {
      const shot = { ...shots[sourceOf(i)], startS: take.desdeS, endS: take.hastaS };
      // Con más planos que escenas, una escena cubre varios planos seguidos: su frase se dice UNA vez, en el primero
      // (antes se repetía en cada plano: «Eins, zwei, drei!» dos y tres veces seguidas).
      return i > 0 && sourceOf(i - 1) === sourceOf(i) && "speech" in shot ? { ...shot, speech: "", speakers: [] } : shot;
    });
  }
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
    const pieces = Math.ceil(ms / (SEEDANCE_MAX_S_INTERNAL * 1000));
    if (pieces <= 1) return [shot];
    return Array.from({ length: pieces }, (_, i) => ({ ...shot, startS: shot.startS + (i * ms) / pieces / 1000, endS: i === pieces - 1 ? shot.endS : shot.startS + ((i + 1) * ms) / pieces / 1000 }));
  });
}

export interface ReferenceTake {
  desdeS: number;
  hastaS: number;
  duracionS: number;
  queSeVe: string;
  camara: string;
  /** Franjas (0 arriba, 1 abajo) con rótulos superpuestos en esta toma: se difuminan antes de dar el tramo a Wan. */
  rotulos?: Array<{ top: number; bottom: number }>;
  /** Id del lugar FÍSICO donde pasa esta toma en la referencia (un primer plano no es otro lugar). */
  lugar?: string;
}

/**
 * Una imagen por lugar físico (Emmanuel, 19/12/2026, vídeo 567 de WimpernSchwung: tres imágenes, una de un tocador que
 * no sale en la referencia, en un vídeo que pasa entero en el mismo salón). Si la tarjeta pide el vídeo de la
 * referencia, los lugares son los de la referencia; un lugar distinto solo vale si el dueño lo escribió
 * (`sitioPedido`, copiado literal de su texto). Si pide adaptar solo el concepto, los lugares los pone su idea.
 * Devuelve las tomas que se apartan, con el id que les toca.
 */
export function lugaresCambiados(
  shots: Array<{ sitio?: string; sitioPedido?: string }>, takes: ReferenceTake[] | undefined, ownerText: string,
): Array<{ index: number; debeSer: string; comoToma: number }> {
  if (!takes?.length || takes.some((t) => !t.lugar) || soloConcepto(ownerText)) return [];
  const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const asked = plain(ownerText);
  const ids = new Map<string, { sitio: string; toma: number }>();
  const out: Array<{ index: number; debeSer: string; comoToma: number }> = [];
  shots.forEach((shot, i) => {
    const quote = plain(shot.sitioPedido ?? "");
    if (quote.length >= 4 && asked.includes(quote)) return;
    const take = takes[Math.min(takes.length - 1, shots.length === takes.length ? i : Math.floor(i * takes.length / shots.length))];
    const own = shot.sitio?.trim() || take.lugar!;
    const first = ids.get(take.lugar!);
    if (!first) ids.set(take.lugar!, { sitio: own, toma: i });
    else if (first.sitio.toLowerCase() !== own.toLowerCase()) out.push({ index: i, debeSer: first.sitio, comoToma: first.toma });
  });
  return out;
}

/** La tarjeta pide solo la idea, no las tomas de la referencia. */
export const soloConcepto = (text: string): boolean => /\bconcepto\b|\bsolo la idea\b/i.test(text);

/** Media por toma a partir de la cual la referencia es más lenta que la cuenta de la que aprende «Desde cero». */
export const REFERENCIA_LENTA_MS = 2000;
const GANCHO_MAX_MS = 3500, TOMA_MAX_MS = 2000, FINAL_MAX_MS = 2400;
/**
 * Lo que dura cada toma en el montaje. Una referencia rápida conserva sus duraciones exactas. Una lenta (vídeo 567:
 * 32 s en 8 tomas, una de 7 s) se monta al ritmo de la cuenta de estilo: mismas tomas y mismo orden, sin tiempo
 * muerto. Una toma hablada nunca baja de lo que se tarda en decir su frase.
 */
export function ritmoDeTomas(shots: Array<{ startS: number; endS: number; speech?: string; historia?: true }>, conservar = false): number[] {
  const ms = shots.map((s) => Math.round((s.endS - s.startS) * 1000));
  if (shots[0]?.historia || conservar || !ms.length || ms.reduce((a, b) => a + b, 0) / ms.length <= REFERENCIA_LENTA_MS) return ms;
  return ms.map((own, i) => {
    const cap = i === 0 ? GANCHO_MAX_MS : i === ms.length - 1 ? FINAL_MAX_MS : TOMA_MAX_MS;
    const words = shots[i].speech?.trim().split(/\s+/).filter(Boolean).length ?? 0;
    return Math.min(own, Math.max(cap, words ? Math.round(words / 2.6 * 1000) + 300 : 0));
  });
}

/** Cuánto cambia cada fotograma respecto al anterior (`scene` de ffmpeg), para colocar los cortes en su fotograma. */
export interface SceneScore { ms: number; score: number }

/** Distancia máxima entre un corte de la verificación (sobre la rejilla de 0,5 s) y el cambio de plano real. */
export const CUT_REFINE_MS = 500;
/** Lo mínimo que tiene que cambiar un fotograma para contar como el corte real (ffmpeg, `scene`). */
export const CUT_REFINE_MIN_SCORE = 0.1;
/** Umbral de los cortes candidatos que se dan a la verificación visual (más bajo que el 0,30 de `detectCuts`). */
export const CUT_CANDIDATE_SCORE = 0.15;

/**
 * El corte real más cercano a cada corte de la verificación: el fotograma con más cambio de escena a ≤ `CUT_REFINE_MS`,
 * sin pasar de los cortes vecinos ni repetir uno ya usado. Sin cambio claro, el corte se queda donde estaba. Vídeo 80
 * de EisWerk: los cortes 6,0 / 6,5 / 8,0 / 9,0 / 10,5 s (la rejilla) eran en realidad 6,167 / 7,0 / 8,333 / 9,292 /
 * 10,625 s, y los tramos de la referencia mezclaban dos tomas.
 */
export function refineCuts(cutsMs: number[], scores: SceneScore[], segmentMs: number): number[] {
  const sorted = cutsMs.toSorted((a, b) => a - b);
  const used = new Set<number>();
  const out: number[] = [];
  for (const [i, cut] of sorted.entries()) {
    const lo = Math.max(out.at(-1) ?? 0, cut - CUT_REFINE_MS);
    const next = sorted[i + 1] ?? segmentMs;
    const best = scores
      .filter((s) => s.ms > lo && s.ms <= cut + CUT_REFINE_MS && s.ms < next &&s.ms > 0 && s.ms < segmentMs && s.score >= CUT_REFINE_MIN_SCORE && !used.has(s.ms))
      .reduce<SceneScore | null>((b, s) => (!b || s.score > b.score || (s.score === b.score && Math.abs(s.ms - cut) < Math.abs(b.ms - cut)) ? s : b), null);
    const ms = best ? best.ms : cut;
    if (best) used.add(best.ms);
    if (ms > (out.at(-1) ?? 0)) out.push(ms);
  }
  return out;
}

/**
 * La verificación visual es la autoridad: puede añadir y quitar candidatos de ffmpeg. Cada corte se coloca después en
 * el fotograma real del cambio de plano (`refineCuts`), no en la rejilla de fotogramas que vio la verificación.
 */
export function referenceTimeline(takes: Array<Omit<ReferenceTake, "rotulos"> & { rotulos?: ReferenceTake["rotulos"] }>, segmentMs: number, frameTimesMs: number[], scores: SceneScore[] = [], conservarCortes = false): ReferenceTake[] {
  const ordered = takes.toSorted((a, b) => a.desdeS - b.desdeS);
  const snap = (s: number) => scores.length ? Math.round(s * 1000) : frameTimesMs.reduce((best, ms) => Math.abs(ms - s * 1000) < Math.abs(best - s * 1000) ? ms : best, frameTimesMs[0] ?? 0);
  const raw = [...new Set(ordered.slice(1).map(t => snap(t.desdeS)).filter(ms => ms > 0 && ms < segmentMs))].sort((a, b) => a - b);
  const refined = scores.length ? refineCuts(raw, scores, segmentMs) : raw;
  const starts = [0, ...refined];
  const timeline = starts.map((ms, i) => {
    const end = starts[i + 1] ?? segmentMs;
    // La toma de la verificación de la que sale: la del corte sin refinar.
    const anchor = i === 0 ? 0 : raw[i - 1] ?? ms;
    const source = ordered.reduce((best, t) => Math.abs(t.desdeS * 1000 - anchor) < Math.abs(best.desdeS * 1000 - anchor) ? t : best, ordered[0]);
    const bands = (source.rotulos ?? []).map((b) => ({ top: Math.max(0, Math.min(1, b.top)), bottom: Math.max(0, Math.min(1, b.bottom)) })).filter((b) => b.bottom > b.top);
    return { desdeS: ms / 1000, hastaS: end / 1000, duracionS: (end - ms) / 1000, queSeVe: source.queSeVe, camara: source.camara, ...(source.lugar?.trim() ? { lugar: source.lugar.trim() } : {}), ...(bands.length ? { rotulos: bands } : {}) };
  });
  return conservarCortes ? timeline : withoutMicroTakes(timeline);
}

/**
 * Ninguna toma de menos de `MIN_SHOT_MS` (vídeos 265 y 293: una toma de 0,033 s con su imagen y su clip; vídeo 301: un
 * gancho de 0,33 s que no se veía). La toma corta se une a su vecina: la primera, a la segunda (el gancho tiene que
 * verse); las demás, a la anterior. El total y el resto de cortes no cambian; la toma unida se describe como la más
 * larga de las dos y junta sus franjas de rótulos.
 */
export function withoutMicroTakes(takes: ReferenceTake[]): ReferenceTake[] {
  const out = takes.map((t) => ({ ...t }));
  const ms = (t: ReferenceTake) => Math.round((t.hastaS - t.desdeS) * 1000);
  for (let i = out.findIndex((t) => ms(t) < MIN_SHOT_MS); i >= 0 && out.length > 1; i = out.findIndex((t) => ms(t) < MIN_SHOT_MS)) {
    const [a, b] = i === 0 ? [0, 1] : [i - 1, i];
    const longer = ms(out[a]) >= ms(out[b]) ? out[a] : out[b];
    const bands = [...(out[a].rotulos ?? []), ...(out[b].rotulos ?? [])].filter((band, k, all) => all.findIndex((o) => o.top === band.top && o.bottom === band.bottom) === k);
    const merged: ReferenceTake = { desdeS: out[a].desdeS, hastaS: out[b].hastaS, duracionS: Math.round((out[b].hastaS - out[a].desdeS) * 1000) / 1000, queSeVe: longer.queSeVe, camara: longer.camara, ...(longer.lugar ? { lugar: longer.lugar } : {}), ...(bands.length ? { rotulos: bands } : {}) };
    out.splice(a, 2, merged);
  }
  return out;
}

/** Las tomas guardadas en un desglose de «Desde cero» (sus `places`), o `null`. */
export function shotsOf(result: Record<string, unknown> | null | undefined, segmentMs: number | null): ShotPlace[] | null {
  const places = result?.places as ShotPlace[] | null | undefined;
  if (places?.[0]?.historia) return normalizeScenes(places);
  if (!Array.isArray(places) || places.length === 0 || !segmentMs) return null;
  return normalizeScenes(normalizeShots(places.map((p) => ({ ...p })), segmentMs, [], result?.referenceTakes as ReferenceTake[] | undefined));
}

/** Segundos que se piden a Seedance para una toma (lo que sobra se corta al empalmar). */
export function shotClipSeconds(durationMs: number): number {
  return Math.min(SEEDANCE_MAX_S_INTERNAL, Math.max(SEEDANCE_MIN_S, Math.ceil(durationMs / 1000)));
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
  /** La frase que dicen en voz alta, ya en el idioma del anuncio; vacía si nadie habla. */
  speech?: string;
  speakers?: string[];
  /**
   * El color de la luz o del producto que la tarjeta pide PARA ESTA escena (verde, rojo…); `null` si no pide ninguno.
   * Nunca el del entorno, la ropa u otros objetos: es lo que comprueba `colorMismatch`.
   */
  lightColor?: string | null;
}

/** Lo que dura como mucho y como poco una toma del cuerpo generado. */
export const BODY_SHOT_MIN_S = 1.5;
export const BODY_SHOT_MAX_S = 8;

/** Lo más que dura una generación de Seedance 2.5 (todas las escenas del resto van en ella). */
export function generatedModel(choice: string | null | undefined, segments: { part: string; requestedModel?: string | null }[]): SeedanceModel | WanFamily {
  const part = segments.some(s => s.part === "tail") ? "tail" : "body";
  const requested = segments.find(s => s.part === part && s.requestedModel)?.requestedModel;
  const model = requested ?? choice;
  return isWan(model) || isSeedance(model) ? model : MUSE_VIDEO;
}

export const SEEDANCE_MAX_S = SEEDANCE_MAX_S_INTERNAL;

/** Una escena del clip de Seedance: sus segundos dentro del clip y lo que pide. */
export type BodyScene = BodyShot & { startS: number; endS: number };

/**
 * Las escenas del resto generado, en orden y con sus segundos DENTRO del único clip de Seedance (orden de Emmanuel,
 * 29/11/2026: un clip por modelo y vídeo, «nunca clip por clip»). Si piden más de lo que dura una generación, se
 * acortan en proporción hasta caber (`overflowS` dice cuánto sobraba). `null` sin resto generado.
 */
export function bodyScenesOf(result: Record<string, unknown> | null | undefined): { scenes: BodyScene[]; totalS: number; overflowS: number } | null {
  const body = result?.generatedBody as BodyShot[] | null | undefined;
  if (!Array.isArray(body) || body.length === 0) return null;
  const asked = body.slice(0, MAX_SHOTS).map((shot) => Math.min(BODY_SHOT_MAX_S, Math.max(BODY_SHOT_MIN_S, Number(shot.durationS) || 3)));
  const wanted = asked.reduce((a, b) => a + b, 0);
  const scale = wanted > SEEDANCE_MAX_S ? SEEDANCE_MAX_S / wanted : 1;
  let at = 0;
  const scenes = body.slice(0, MAX_SHOTS).map((shot, i) => {
    const length = Math.round(asked[i] * scale * 1000) / 1000;
    const scene = { ...shot, speech: shot.speech?.trim() ?? "", speakers: shot.speakers ?? [], startS: at, endS: Math.round((at + length) * 1000) / 1000 };
    at = scene.endS;
    return scene;
  });
  return { scenes, totalS: at, overflowS: Math.max(0, Math.round((wanted - SEEDANCE_MAX_S) * 100) / 100) };
}

/**
 * Un vídeo con el resto generado, en el formato de «Desde cero»: la toma 0 es la parte replicada o adaptada (o el
 * gancho) y la toma 1 es el ÚNICO clip de Seedance con todas las escenas dentro (`scenes`). `null` sin resto generado.
 */
export function bodyShotsOf(result: Record<string, unknown> | null | undefined, segmentMs: number | null): ShotPlace[] | null {
  const body = bodyScenesOf(result);
  if (!body || !segmentMs) return null;
  const hook: ShotPlace = { startS: 0, endS: segmentMs / 1000, place: "hook", action: "gancho", keepObjects: [], ownerEnvironment: false, imagePrompt: "", videoPrompt: "" };
  const first = body.scenes[0];
  const rest: ShotPlace = {
    startS: segmentMs / 1000,
    endS: segmentMs / 1000 + body.totalS,
    place: body.scenes.map((scene) => scene.place).join(" / "),
    action: body.scenes.map((scene) => scene.action).join(" → "),
    keepObjects: [...new Set(body.scenes.flatMap((scene) => scene.keepObjects ?? []))],
    ownerEnvironment: false,
    imagePrompt: "",
    videoPrompt: "",
    description: body.scenes.map((scene, i) => `${i + 1}) ${scene.description}`).join(" "),
    peopleIds: [...new Set(body.scenes.flatMap((scene) => scene.peopleIds ?? []))],
    productVisible: body.scenes.some((scene) => scene.productVisible),
    packagingVisible: body.scenes.some((scene) => scene.packagingVisible),
    workingVisible: body.scenes.some((scene) => scene.workingVisible),
    search: first.search,
    speech: "",
    speakers: [],
    scenes: body.scenes,
  };
  return [hook, rest];
}

/**
 * Las tomas de un vídeo con varias, o `null`: un «Desde cero», o cualquier otro tipo cuya tarjeta pide generar el resto
 * (orden de Emmanuel, 29/11/2026, vídeos 125, 143 y 144). En ese caso la toma 0 es la parte replicada o adaptada: hasta
 * `replicarHastaS` si la tarjeta limita la réplica («los dos primeros clips»), o el tramo entero.
 */
export function multiShotsOf(kind: string, result: Record<string, unknown> | null | undefined, segmentMs: number | null, video?: { clipModel: string | null; seedanceConfirmed?: boolean | null; cutsMs?: number[] | null }): ShotPlace[] | null {
  if (porTomas(kind)) {
    let shots = shotsOf(result, segmentMs);
    if (shots?.[0]?.historia && (kind !== "desde_cero" || resolveVideoClipModel({ kind, clipModel: video?.clipModel }) !== MUSE_VIDEO)) {
      shots = withoutPairs(shots).map(s => { const copia = { ...s }; delete copia.historia; return copia; });
    }
    // Método Wan (07/12/2026): una toma = un clip = un plano continuo; nunca parejas antes/después (vídeo 297).
    return shots && video && isWan(resolveVideoClipModel({ kind, clipModel: video.clipModel })) ? withoutPairs(shots) : shots;
  }
  const segments = cardPlanOf(result, video?.seedanceConfirmed)?.segments ?? [];
  const fallback = resolveVideoClipModel({ kind, clipModel: video?.clipModel });
  const opening = replicaOpeningPlan(kind, segments, fallback);
  const range = replicaRange(kind, segments, fallback, segmentMs ?? 0, replicaLimitMs(result?.replicarHastaS, { clipModel: video?.clipModel ?? MUSE_VIDEO, cutsMs: video?.cutsMs, segmentDurationMs: segmentMs }) ?? segmentMs ?? 0);
  // Gancho de la propia referencia con otro modelo y sin concepto ni cierre («el gancho con Seedance 2.5 y el resto con
  // Wan 3.0 Prime», vídeo 10 de BecherWacht): no hay cuerpo generado; el tramo replicado y la apertura bastan.
  const plainOpening = !!opening && !segments.some(s => s.part === "tail") && !bodyScenesOf(result);
  const hookOnly: ShotPlace = { startS: 0, endS: range.endMs / 1000, place: "hook", action: "gancho", keepObjects: [], ownerEnvironment: false, imagePrompt: "", videoPrompt: "" };
  const shots = plainOpening ? [hookOnly, { ...hookOnly }] : bodyShotsOf(result, range.endMs);
  if (!opening) return shots;
  if (!shots) throw new Error("Falta el cierre generado del plan de réplica con apertura independiente");
  if (!segments.some(s => s.part === "tail")) {
    // generatedBody contiene el concepto del gancho; clip:2 conserva su índice histórico.
    shots[1] = { ...shots[0], startS: range.endMs / 1000, endS: range.endMs / 1000, disabled: true };
  }
  shots[0] = { ...shots[0], startS: range.startMs / 1000, endS: range.endMs / 1000 };
  return [...shots, { startS: 0, endS: opening.endMs / 1000, place: "opening", action: "apertura pedida", keepObjects: [], ownerEnvironment: false, imagePrompt: "", videoPrompt: "" }];
}

/**
 * La búsqueda de Pinterest de cada toma generada (su entorno real, localizado, con la tienda o el sitio que nombre la
 * tarjeta): en «Desde cero» la de su toma; en los demás tipos, a partir de 50, para no chocar con los sitios de la
 * referencia replicada (`tramos.ts`).
 */
export const BODY_TRAMO_BASE = 50;
export const pinterestTramoOf = (kind: string, index: number) => (porTomas(kind) ? index : BODY_TRAMO_BASE + index);

// ───────────────────────── Plan de producción ─────────────────────────

/**
 * Qué se va a producir, antes de gastar nada (orden de Emmanuel, 29/11/2026): el tramo de la referencia que se replica
 * (con su modelo) y las tomas que se generan aparte (con Seedance 2.5), cada una con su orden.
 */
export interface ProductionPlan {
  replicated: { fromS: number; toS: number; planes: number; model: string; whole: boolean } | null;
  /**
   * Los clips de Seedance: en «Desde cero», uno por toma; en los demás tipos, UNO solo con todas las escenas dentro
   * (`scenes`, con sus segundos en el clip y la frase de la tarjeta que cubre cada una).
   */
  generated: Array<{
    index: number; historia?: true; model: SeedanceModel | WanFamily; durationS: number; clipSeconds: number; description: string; speech: string; covers: string[];
    scenes?: Array<{ scene: number; startS: number; endS: number; description: string; speech: string; covers: string[] }>;
    /** Segundos que pedían de más las escenas sobre lo que dura una generación (se acortaron en proporción). */
    overflowS?: number;
  }>;
  /** Trazabilidad (29/11/2026): las frases literales de la tarjeta que cubre la parte replicada o adaptada. */
  replicatedCovers: string[];
  /** Las acciones que la tarjeta pide y que no están en ninguna toma o escena (se le pregunta al dueño). */
  uncovered: string[];
}

/** Una frase de la tarjeta y dónde se ve (0: la parte replicada o adaptada; N: la escena N del clip de Seedance). */
export interface CardCoverage {
  phrase: string;
  shot: number | null;
}

const folded = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ñ]+/g, " ").trim();

/**
 * Las acciones de la tarjeta sin toma (ninguna acción pedida puede perderse, orden de Emmanuel 29/11/2026, vídeo 144):
 * las que el desglose deja sin toma, o con una toma que no existe. Solo cuentan frases que están de verdad en la tarjeta.
 */
export function coverageGaps(coverage: CardCoverage[] | null | undefined, shotCount: number, cardText: string): string[] {
  const card = folded(cardText);
  return (coverage ?? [])
    .filter((item) => item.phrase && card.includes(folded(item.phrase)))
    .filter((item) => item.shot === null || !Number.isInteger(item.shot) || item.shot < 0 || item.shot >= shotCount)
    .map((item) => item.phrase);
}

/** El plan de producción de un desglose (función pura: sin base de datos ni gasto). */
export function productionPlanOf(
  video: { kind: string; clipModel: string | null; segmentDurationMs: number | null; cutsMs: number[] | null },
  result: Record<string, unknown> | null | undefined,
  resolvedModel: string,
): ProductionPlan {
  const segmentMs = video.segmentDurationMs ?? 0;
  const coverage = (result?.cardCoverage as CardCoverage[] | null | undefined) ?? [];
  const coversOf = (n: number) => coverage.filter((item) => item.shot === n).map((item) => item.phrase);
  if (porTomas(video.kind)) {
    const marcada = (result?.places as ShotPlace[] | undefined)?.[0]?.historia;
    const allShots = (marcada ? multiShotsOf(video.kind, result, video.segmentDurationMs, video) : shotsOf(result, video.segmentDurationMs)) ?? [];
    const generated = allShots.flatMap((shot, i) => {
      if (shotSourceIndex(allShots, i) !== i) return [];
      const indices = shot.historia ? grupoDeHistoria(allShots, i) : pairAt(allShots, i) ? [i, i + 1] : [i];
      const grupo = indices.map(j => allShots[j]);
      const segundos = shot.historia ? grupo.reduce((n, t) => n + t.endS - t.startS, 0) : grupo.at(-1)!.endS - shot.startS;
      const ms = Math.round(segundos * 1000);
      return [{ index: i, ...(shot.historia ? { historia: true as const } : {}), model: resolveVideoClipModel(video) as SeedanceModel | WanFamily,
        durationS: Math.round(segundos * 100) / 100, clipSeconds: shot.historia ? ventanasDeHistoria(allShots, i).at(-1)!.endS : shotClipSeconds(ms),
        description: grupo.map(t => t.description ?? t.action).filter(Boolean).join(" → "),
        speech: grupo.map(t => t.speech).filter(Boolean).join(" "), covers: indices.flatMap(coversOf) }];
    });
    const uncovered = coverage.filter((item) => item.shot === null || !allShots.some((_, index) => index === item.shot)).map((item) => item.phrase);
    return { replicated: null, generated, replicatedCovers: [], uncovered };
  }
  const body = bodyScenesOf(result);
  const generated = body
    ? [{
        index: 1, model: generatedModel(video.clipModel, cardPlanOf(result)?.segments ?? []), durationS: body.totalS, clipSeconds: shotClipSeconds(Math.round(body.totalS * 1000)),
        description: body.scenes.map((scene, i) => `${i + 1}) ${scene.description}`).join(" "), speech: body.scenes.map((scene) => scene.speech).filter(Boolean).join(" "),
        covers: body.scenes.flatMap((_, i) => coversOf(i + 1)),
        scenes: body.scenes.map((scene, i) => ({ scene: i + 1, startS: scene.startS, endS: scene.endS, description: scene.description, speech: scene.speech ?? "", covers: coversOf(i + 1) })),
        overflowS: body.overflowS,
      }]
    : [];
  const sceneCount = body?.scenes.length ?? 0;
  const uncovered = coverage.filter((item) => item.shot === null || !Number.isInteger(item.shot) || item.shot < 0 || item.shot > sceneCount).map((item) => item.phrase);
  const toMs = replicaLimitMs(result?.replicarHastaS, { clipModel: video.clipModel, cutsMs: video.cutsMs, segmentDurationMs: segmentMs }) ?? segmentMs;
  const planes = [...(video.cutsMs ?? []), segmentMs].filter((ms) => ms > 0 && ms <= toMs + 1).length;
  return { replicated: { fromS: 0, toS: toMs / 1000, planes, model: resolvedModel, whole: toMs >= segmentMs }, generated, replicatedCovers: coversOf(0), uncovered };
}

/**
 * Los tramos del clip de Seedance que entran en el montaje, uno por escena y en orden (orden de Emmanuel, 29/11/2026):
 * cada escena dura en el vídeo lo que el plano de la referencia que le toca después de la parte replicada (su ritmo y
 * sus cortes), o lo suyo si la referencia ya no tiene más planos; nunca más de lo que dura la escena (el vídeo no se
 * alarga). Se toma desde un poco después del corte de la escena, para no arrastrar el plano anterior.
 */
/** Lo mínimo que dura una escena en el montaje, para que se entienda su acción. */
export const SCENE_MIN_S = 1.2;

export function sceneTrims(
  scenes: Array<{ startS: number; endS: number; speech?: string }>,
  cutsMs: number[],
  segmentMs: number,
  hookS: number,
  exact = false,
): Array<{ fromS: number; toS: number; sceneStartS: number; sceneEndS: number; speech: string }> {
  const edges = [...cutsMs, segmentMs].filter((ms) => ms > hookS * 1000 + 100 && ms <= segmentMs).sort((a, b) => a - b);
  const planes = edges.map((end, i) => (end - (i === 0 ? hookS * 1000 : edges[i - 1])) / 1000);
  return scenes.map((scene, i) => {
    const length = scene.endS - scene.startS;
    const lead = exact ? 0 : Math.min(0.25, length * 0.1);
    const room = length - lead;
    // Un plano de la referencia muy corto (0,8 s en el 144) no deja ver una acción: como poco SCENE_MIN_S.
    const target = planes[i] !== undefined ? Math.min(Math.max(planes[i], SCENE_MIN_S), room) : room;
    const precision = exact ? 1000 : 100;
    const fromS = Math.round((scene.startS + lead) * precision) / precision;
    return { fromS, toS: Math.round((fromS + Math.max(0.5, target)) * precision) / precision, sceneStartS: scene.startS, sceneEndS: scene.endS, speech: scene.speech?.trim() ?? "" };
  });
}

// ───────────────────────── Colores pedidos por escena ─────────────────────────

/** Colores (de la luz, la variante…) en español e inglés, con su nombre en español. */
const COLOR_WORDS: Array<[RegExp, string]> = [
  [/\b(verdes?|green)\b/i, "verde"],
  [/\b(roj[oa]s?|red)\b/i, "rojo"],
  [/\b(amarill[oa]s?|yellow)\b/i, "amarillo"],
  [/\b(azul(es)?|blue)\b/i, "azul"],
  [/\b(naranjas?|orange)\b/i, "naranja"],
  [/\b(morad[oa]s?|violetas?|lilas?|purple|violet)\b/i, "morado"],
  [/\b(rosas?|rosad[oa]s?|pink)\b/i, "rosa"],
  [/\b(blanc[oa]s?|white)\b/i, "blanco"],
  [/\b(turquesas?|cian|cyan|turquoise)\b/i, "turquesa"],
];
const ANY_COLOR = new RegExp(COLOR_WORDS.map(([re]) => re.source.replace(/^\\b\(|\)\\b$/g, "")).join("|"), "gi");
const ORDER_WORDS = /\b(primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa]|últim[oa]|ultim[oa]|luego|después|despues|first|second|third|last|then)\b/i;

const colorOf = (word: string) => COLOR_WORDS.find(([re]) => re.test(word))?.[1] ?? null;

/** Los colores de un texto, en el orden en que aparecen. */
export function colorsIn(text: string): string[] {
  return [...text.matchAll(ANY_COLOR)].map((m) => colorOf(m[0])).filter((c): c is string => c !== null);
}

/**
 * La secuencia de colores que la tarjeta pide por toma, en su orden («el primer clip verde, el segundo rojo y el
 * tercero amarillo» → verde, rojo, amarillo; «en amarillo, luego azul y luego rojo»). Es la frase con dos o más
 * colores y palabras de orden; `null` si la tarjeta no enumera colores.
 */
export function requestedColors(cardText: string): string[] | null {
  const sentences = cardText.split(/(?<=[.!?\n])\s+/);
  // La enumeración puede repartirse en frases seguidas (lote 35, vídeo 194: «…en el primer clip… la luz sea color roja.
  // En el segundo amarillo y en la otra azul…»): se juntan las frases seguidas con palabras de orden y colores.
  const runs: string[][] = [];
  let run: string[] = [];
  for (const sentence of sentences) {
    const colors = ORDER_WORDS.test(sentence) ? colorsIn(sentence) : [];
    if (colors.length) run.push(...colors);
    else if (run.length) { runs.push(run); run = []; }
  }
  if (run.length) runs.push(run);
  return runs.filter((list) => list.length >= 2).sort((a, b) => b.length - a.length)[0] ?? null;
}

/** Sin repeticiones seguidas («en la otra azul, en la última azul» repite el mismo color de la misma toma). */
const collapsed = (colors: string[]) => colors.filter((color, i) => color !== colors[i - 1]);

type ColorScene = { description?: string; videoPrompt?: string; lightColor?: string | null };

/**
 * Los colores pedidos que llevan las escenas, en orden, según su campo `lightColor` (el del desglose desde el
 * 29/11/2026): solo el color de la luz o del producto de cada escena, nunca el del entorno («carril bici rojo»,
 * «camión blanco»). `null` si las escenas no traen ese campo (un desglose anterior).
 */
export function sceneColors(scenes: ColorScene[]): string[] | null {
  if (!scenes.some((scene) => scene.lightColor !== undefined)) return null;
  return scenes.flatMap((scene) => (scene.lightColor ? [colorOf(scene.lightColor) ?? scene.lightColor.toLowerCase()] : []));
}

/** ¿Están los colores de `wanted` dentro de `got`, en ese orden (aunque haya otros entre medias)? */
const inOrder = (wanted: string[], got: string[]) => {
  let at = 0;
  for (const color of got) if (color === wanted[at]) at += 1;
  return at === wanted.length;
};

/**
 * ¿Las escenas llevan EXACTAMENTE los colores que la tarjeta enumera, en su orden? (orden de Emmanuel, 29/11/2026,
 * vídeo 143: nunca se genera con colores distintos de los pedidos). Con `lightColor`, la secuencia tiene que ser igual;
 * en un desglose anterior sin ese campo, solo falla si lo pedido no aparece en el texto de las escenas en ese orden (el
 * texto nombra también colores del entorno). `null` si cuadra o si la tarjeta no enumera colores.
 */
export function colorMismatch(cardText: string, scenes: ColorScene[] | null | undefined): { expected: string[]; got: string[] } | null {
  const expected = requestedColors(cardText);
  if (!expected || !scenes?.length) return null;
  const field = sceneColors(scenes);
  const same = (wanted: string[], got: string[]) => got.length === wanted.length && got.every((c, i) => c === wanted[i]);
  if (field) return same(expected, field) || same(collapsed(expected), field) ? null : { expected, got: field };
  const text = scenes.flatMap((scene) => colorsIn(`${scene.description ?? ""}`));
  return inOrder(expected, text) ? null : { expected, got: text };
}

/** Sin referencia: conserva la duración que Claude asigna a cada toma, cerrando huecos y solapes. */
export function ideaTimeline<T extends { startS: number; endS: number }>(shots: T[], historia = false): { shots: T[]; cutsMs: number[]; segmentDurationMs: number } {
  let at = 0;
  const consecutive = shots.slice(0, historia ? 10 : MAX_SHOTS).map((shot) => {
    const duration = shot.endS - shot.startS;
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("La duración de cada toma debe ser positiva.");
    const startS = at / 1000;
    at += Math.max(MIN_SHOT_MS, Math.round(duration * 1000));
    return { ...shot, startS, endS: at / 1000 };
  });
  if (!at) throw new Error("La idea necesita al menos una toma.");
  const normalized = historia ? consecutive : normalizeShots(consecutive, at);
  return { shots: normalized, cutsMs: normalized.slice(1).map((s) => Math.round(s.startS * 1000)), segmentDurationMs: at };
}

/** Las tomas sin parejas antes/después: cada una con su propio clip (método Wan). */
export function withoutPairs<T extends ShotPlace>(shots: T[]): T[] {
  return shots.map(({ continuesFrom: _drop, ...shot }) => { void _drop; return shot as T; });
}

/** Parejas consecutivas, sin cadenas ni generaciones de más de 15 segundos. */
export function shotSourceIndex(shots: ShotPlace[], index: number): number {
  if (shots[index]?.historia) return grupoDeHistoria(shots, index)[0];
  const previous = shots[index - 1];
  return index > 0 && shots[index]?.continuesFrom === index - 1 && previous?.continuesFrom === undefined &&
    (shots[index].endS - previous.startS) <= 15 ? index - 1 : index;
}
export function pairAt(shots: ShotPlace[], index: number): ShotPlace | undefined {
  if (shots[index]?.historia) return undefined;
  return shotSourceIndex(shots, index + 1) === index ? shots[index + 1] : undefined;
}

/** Explicit scenes are consecutive runs; legacy analyses retain their single opening. */
export function normalizeScenes<T extends ShotPlace>(shots: T[]): T[] {
  if (!shots.some(s => s.sceneIndex !== undefined)) return shots;
  // Por escenario (Emmanuel, 18/12/2026): volver al mismo sitio, o cambiar de plano en él, no pide otra imagen.
  if (shots.every(s => s.sitio)) {
    const prompts = new Map<number, string>();
    for (const s of shots) if (!prompts.get(s.sceneIndex!)) prompts.set(s.sceneIndex!, s.imagePrompt ?? "");
    const vistas = new Set<number>();
    return shots.map(shot => {
      const primera = !vistas.has(shot.sceneIndex!);
      vistas.add(shot.sceneIndex!);
      return { ...shot, imagePrompt: primera ? prompts.get(shot.sceneIndex!)! : "" };
    });
  }
  if (shots[0]?.papel === "gancho") {
    const vistas = new Set<number>();
    return shots.map(shot => {
      const escena = shot.sceneIndex!;
      if (vistas.has(escena)) return { ...shot, imagePrompt: "" };
      vistas.add(escena);
      return shot;
    });
  }
  let scene = -1;
  return shots.map((shot, i) => {
    const paired = shotSourceIndex(shots, i) !== i;
    const startsScene = !paired && (i === 0 || shot.sceneIndex === undefined || shot.sceneIndex !== shots[i - 1].sceneIndex);
    if (startsScene) scene++;
    return { ...shot, sceneIndex: scene, imagePrompt: startsScene ? shot.imagePrompt : "" };
  });
}
export const sceneIndexOf = (shots: ShotPlace[], index: number): number => shots[index]?.sceneIndex ?? 0;
export function sceneShots(shots: ShotPlace[]): ShotPlace[] {
  return shots.filter((shot, i) => i === 0 || shot.sceneIndex !== undefined && sceneStartIndex(shots, shot.sceneIndex) === i);
}
export const sceneStartIndex = (shots: ShotPlace[], scene: number): number => shots.findIndex((_, i) => sceneIndexOf(shots, i) === scene);

function segundosDePlano(t: ShotPlace, factor: number) {
  const hablado = !!t.speech?.trim();
  return Math.max(1.2, (t.endS - t.startS) * (hablado ? 1.1 : factor) + (hablado ? 0.2 : 0));
}

/** Partición por sitio en el menor número de clips, equilibrando la duración por suma de cuadrados. */
export function grupoDeHistoria(shots: ShotPlace[], index: number): number[] {
  const toma = shots[index];
  if (!toma?.historia || !toma.sitio || toma.clipPropio) return [index];
  const ids = shots.flatMap((t, i) => t.historia && !t.clipPropio && t.sitio === toma.sitio ? [i] : []);
  const planes = [{ grupos: [] as number[][], coste: 0 }];
  for (let fin = 1; fin <= ids.length; fin++) {
    let segundos = 0;
    for (let inicio = fin - 1; inicio >= 0; inicio--) {
      segundos += segundosDePlano(shots[ids[inicio]], 1.1);
      if (segundos > 15.000001 && inicio < fin - 1) break;
      const previo = planes[inicio], mejor = planes[fin];
      const coste = previo.coste + segundos ** 2;
      if (!mejor || previo.grupos.length + 1 < mejor.grupos.length ||
          (previo.grupos.length + 1 === mejor.grupos.length && coste < mejor.coste)) {
        planes[fin] = { grupos: [...previo.grupos, ids.slice(inicio, fin)], coste };
      }
    }
  }
  return planes[ids.length].grupos.find(g => g.includes(index))!;
}

export function ventanasDeHistoria(shots: ShotPlace[], index: number) {
  const ids = grupoDeHistoria(shots, index);
  const minimos = ids.map(i => segundosDePlano(shots[i], 1.1));
  const ideales = ids.map(i => segundosDePlano(shots[i], 1.5));
  const suma = (valores: number[]) => valores.reduce((a, b) => a + b, 0);
  const ideal = suma(ideales), minimo = suma(minimos);
  const total = Math.min(15, wanDurationSeconds(ideal * 1000, MUSE_VIDEO));
  const factor = ideal > total && ideal > minimo ? (total - minimo) / (ideal - minimo) : 1;
  let acumulado = 0;
  return ids.map((id, i) => {
    const startS = Math.round(acumulado * 10) / 10;
    acumulado += ideal <= total ? ideales[i] * total / ideal : minimos[i] + factor * (ideales[i] - minimos[i]);
    return { index: id, startS, endS: i === ids.length - 1 ? total : Math.round(acumulado * 10) / 10 };
  });
}
