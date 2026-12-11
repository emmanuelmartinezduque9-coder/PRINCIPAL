import type { Tramo } from "@/server/videos/tramos";

/**
 * Réplica con Happy Wan Prime (orden de Emmanuel, 11/12/2026): con el prompt largo de Wan el clip copiaba los fondos de
 * la referencia aunque llevara fotos de entorno. El método que funcionó a mano dos veces (TaschenKniff, job
 * 6f173ea2-e20d-4453-8003-1849dc7c5c34) es este:
 *
 * - `mode: "generate"`, sin `start_image`, 720p, 9:16 y la duración del vídeo fuente;
 * - `video_references` = el vídeo fuente entero; `image_references` en este orden: 1) el frame de apertura aprobado,
 *   2) la foto del producto, 3) la caja si la hay, 4…) una foto por cada entorno que ocupa varios clips (y, detrás,
 *   las personas que entran más tarde y el producto funcionando);
 * - un prompt corto en inglés, toma por toma, con los cortes medidos, que nombra en cada toma la imagen de su sitio.
 */

/** Una toma del desglose (`Analysis.shots`), con su línea ya adaptada para el clip si el desglose la escribió. */
export interface HappyShot {
  startS: number;
  endS: number;
  action: string;
  seen?: string;
  /** La acción de la toma en inglés, ya con el producto del encargo y localizada (`shots[].clip`). */
  clip?: string | null;
}

/** Una toma del prompt: sus segundos (de los cortes medidos) y lo que pasa. */
export interface HappyWanShot {
  startMs: number;
  endMs: number;
  action: string;
}

/** Un sitio con la imagen que lo representa en el clip (`null` en las tomas cortas, que no llevan foto). */
export interface HappyWanPlace {
  startMs: number;
  endMs: number;
  place: string;
  keepObjects: string[];
  /** Número de la imagen del sitio (1 = el frame de apertura, que es el sitio del principio). */
  image: number | null;
  /** La foto es la que eligió o subió el dueño: manda, con todo lo que tiene dentro. */
  owner?: boolean;
}

export interface HappyWanPromptInput {
  /** Duración del clip en ms (la del vídeo fuente o del prefijo pedido). */
  durationMs: number;
  shots: HappyWanShot[];
  places: HappyWanPlace[];
  /** Números de imagen del producto (≥ 1) y de la caja (puede faltar). */
  productImages: number[];
  boxImages: number[];
  /** Cómo es el producto del encargo, en inglés (`Analysis.productLook`), si el desglose lo escribió. */
  productLook?: string | null;
  /** El dueño eligió una variante: sale en todo el vídeo. */
  variant: boolean;
  /** Frases de papel de las imágenes que van detrás de los entornos (personas que entran después, efecto…). */
  extraImages?: string[];
  /** «Adapt» si la tarjeta pide adaptar; «Replicate» por defecto. */
  verb?: "Replicate" | "Adapt";
}

const secs = (ms: number) => `${Math.round(ms / 10) / 100}`;
const list = (n: number[]) => (n.length === 1 ? `Image ${n[0]}` : `Images ${n.slice(0, -1).join(", ")} and ${n.at(-1)}`);
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const count = (n: number) => NUMBERS[n] ?? String(n);

/**
 * Las tomas del prompt con los cortes medidos de la referencia (`video.cutsMs`); cada una con la acción del plano del
 * desglose que más la cubre. Sin cortes medidos, los planos del desglose tal cual. Todo dentro de `durationMs`.
 */
export function happyWanShots(cutsMs: number[] | null | undefined, durationMs: number, shots: HappyShot[]): HappyWanShot[] {
  const valid = shots.filter((s) => Number.isFinite(s.startS) && Number.isFinite(s.endS) && s.startS * 1000 < durationMs).toSorted((a, b) => a.startS - b.startS);
  const text = (s: HappyShot) => (s.clip?.trim() || s.action.trim() || s.seen?.trim() || "").replace(/\s+/g, " ").replace(/\.$/, "");
  const cuts = [...new Set((cutsMs ?? []).map((c) => Math.round(c)))].filter((c) => c > 0 && c < durationMs).toSorted((a, b) => a - b);
  const bounds = cuts.length
    ? [0, ...cuts, durationMs]
    : [0, ...valid.slice(1).map((s) => Math.round(s.startS * 1000)).filter((c) => c > 0 && c < durationMs), durationMs];
  const out: HappyWanShot[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const [startMs, endMs] = [bounds[i], bounds[i + 1]];
    if (endMs <= startMs) continue;
    const overlap = (s: HappyShot) => Math.min(endMs, s.endS * 1000) - Math.max(startMs, s.startS * 1000);
    const best = valid.reduce<HappyShot | null>((a, s) => (a === null || overlap(s) > overlap(a) ? s : a), null);
    out.push({ startMs, endMs, action: best ? text(best) : "" });
  }
  return out;
}

/**
 * Los sitios del clip con su imagen: el primero es el del frame de apertura (Image 1); los de varios clips, su foto de
 * entorno (`images`: índice del sitio → número de imagen); las tomas cortas, sin foto. Sin sitios, todo es Image 1.
 */
export function happyWanPlaces(places: Tramo[] | null, durationMs: number, images: Map<number, { image: number; owner: boolean }>): HappyWanPlace[] {
  if (!places?.length) return [{ startMs: 0, endMs: durationMs, place: "place", keepObjects: [], image: 1 }];
  return places.map((p) => {
    const found = images.get(p.index);
    return {
      startMs: p.startMs,
      endMs: p.endMs,
      place: placeType(p.place),
      keepObjects: p.keepObjects,
      image: p.index === 0 ? 1 : (found?.image ?? null),
      owner: p.index === 0 ? p.ownerEnvironment : found?.owner,
    };
  });
}

/**
 * Solo el tipo de sitio («Parked car interior in Germany»), sin la descripción del de la referencia («, black leather
 * passenger seat», «with … a quilted satin bedspread»): esa descripción hacía copiar el coche y la colcha del original.
 */
export function placeType(place: string): string {
  return place.split(/,|;|\s+with\s+|\s+-\s+/)[0].trim() || place;
}

/** El sitio de una toma: el que contiene su inicio (o el último que empezó antes). */
function placeOf(shot: HappyWanShot, places: HappyWanPlace[]): HappyWanPlace {
  return places.find((p) => shot.startMs >= p.startMs && shot.startMs < p.endMs)
    ?? places.filter((p) => p.startMs <= shot.startMs).at(-1)
    ?? places[0];
}

/** Dónde pasa la toma, nombrando la imagen de su sitio. */
function whereOf(shot: HappyWanShot, index: number, places: HappyWanPlace[], previous: HappyWanPlace | null): string {
  const place = placeOf(shot, places);
  const name = place.place === "place" ? "place" : place.place;
  if (index === 0) return `starts exactly on Image 1${name === "place" ? "" : `, in the ${name} of Image 1`}`;
  if (place.image === null) {
    const keep = place.keepObjects.length ? ` It keeps only the ${place.keepObjects.join(", ")} the action needs, redesigned too.` : "";
    return `a different ${name} from the one in Video 1 (same type of place, same action and framing, but a new design localized to the target country: another model, layout, materials, colours and light; never the identical place of Video 1 nor another shot's setting).${keep} There`;
  }
  if (previous === place) return `same ${name} of Image ${place.image}${place.image > 1 ? ` (also in close-ups: its surfaces, bedding and textiles come from Image ${place.image})` : ""}`;
  return `the ${name} of Image ${place.image}`;
}

/**
 * La caja y el producto de cada toma nombran su imagen (como en el prompt que funcionó a mano: «the Image 3 box rests on
 * her lap»). Sin eso, tras un corte volvía la caja de la referencia (prueba del 11/12/2026, copia del vídeo 370: la caja
 * COACH × McDonald's en el coche).
 */
function objectsOf(action: string, input: HappyWanPromptInput): string {
  const parts: string[] = [];
  if (input.boxImages.length && /\b(box|boxes|carton|packaging|package)\b/i.test(action)) parts.push(`every box is the one of ${list(input.boxImages)}`);
  if (/\b(product|bag|item)\b/i.test(action) || !action) parts.push(`the product is the one of ${list(input.productImages)}`);
  return parts.length && !/\bImages? \d/.test(action) ? `; ${parts.join(", ")}` : "";
}

/** El prompt corto de la réplica con Happy Wan Prime (ver arriba). */
export function happyWanReplicaPrompt(input: HappyWanPromptInput): string {
  const { shots, places } = input;
  const cuts = shots.slice(1).map((s) => `${secs(s.startMs)} s`);
  // Happy Wan, como Wan (orden del 06/12/2026, PR #111): fondos y personas siempre distintos a la referencia.
  const header = `${input.verb ?? "Replicate"} Video 1 shot by shot: same ${count(shots.length)} shot${shots.length === 1 ? "" : "s"}${cuts.length ? `, same cuts (${cuts.join(", ")})` : ""}, same camera angles, framing and pacing. Change only what is listed; take nothing else from Video 1's places, people or products. Every place and every person is different from Video 1 (other design, furniture, colours, materials and light; other faces and clothes); only the actions, framing, camera and timing come from Video 1.`;
  const product = [
    `Product: ${list(input.productImages)} ${input.productImages.length === 1 ? "is" : "are"} the exact ${input.variant ? "chosen variant of the " : ""}product${input.productLook?.trim() ? `, ${input.productLook.trim().replace(/\.$/, "")}` : ""}: keep its exact shape, colours, pattern, finish and size in the hand.`,
    input.boxImages.length ? `${list(input.boxImages)} ${input.boxImages.length === 1 ? "is" : "are"} its exact box.` : "",
    `Every ${input.boxImages.length ? "box and " : ""}product in the video is this one, in every shot until the last frame; the product${input.boxImages.length ? ", box" : ""} and colours of Video 1 never appear.`,
  ].filter(Boolean).join(" ");
  const owned = places.filter((p) => p.owner && p.image !== null && p.image > 1);
  const environments = [
    ...new Map(places.filter((p) => p.image !== null && p.image > 1).map((p) => [p.image, p])).values(),
  ].map((p) => `Image ${p.image} is the new ${p.place}: use its room, furniture, walls, light and everything inside it as the background of its shots; never Video 1's ${p.place}.`);
  if (owned.length) environments.push(`${list(owned.map((p) => p.image!))} ${owned.length === 1 ? "was" : "were"} chosen by the owner: the background must visibly be that image, keeping everything inside it.`);
  let previous: HappyWanPlace | null = null;
  const lines = shots.map((shot, i) => {
    const where = whereOf(shot, i, places, previous);
    previous = placeOf(shot, places);
    return `Shot ${i + 1} (${secs(shot.startMs)}-${secs(shot.endMs)} s): ${where}: ${shot.action || "same action as in Video 1, with the product of Image 2"}${objectsOf(shot.action, input)}.`;
  });
  return [
    header,
    product,
    ...(environments.length ? [environments.join(" ")] : []),
    ...(input.extraImages?.length ? [input.extraImages.join(" ")] : []),
    lines.join("\n"),
    "No text on screen: none of Video 1's captions, subtitles, stickers, usernames or watermarks; physical signs and the product's printed packaging stay.",
  ].join("\n\n");
}

/** Antes de gastar: cada imagen adjunta se cita con su papel y no hay direcciones ni etiquetas de otro modelo. */
export function happyWanPromptProblems(prompt: string, images: number): string[] {
  const problems: string[] = [];
  for (let n = 1; n <= images; n++) {
    if (!new RegExp(`\\bImages?\\b[^.\\n]*?\\b${n}\\b`).test(prompt)) problems.push(`Falta decir para qué sirve Image ${n}.`);
  }
  const cited = [...prompt.matchAll(/\bImages? ((?:\d+(?:, | and )?)+)/g)].flatMap((m) => m[1].split(/, | and /).map(Number)).filter(Boolean);
  for (const n of new Set(cited)) if (n > images) problems.push(`Image ${n} no existe: este clip lleva ${images} imágenes.`);
  if (/https?:\/\/|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(prompt)) problems.push("El prompt lleva una dirección o un identificador.");
  if (/@Image\d|image\s*\[\d+\]/i.test(prompt)) problems.push("El prompt de Happy Wan cita imágenes con etiquetas de otro modelo.");
  return problems;
}
