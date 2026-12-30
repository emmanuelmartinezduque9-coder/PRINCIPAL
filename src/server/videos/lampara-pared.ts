/**
 * Lámparas de pared que proyectan una sombra (orden de Emmanuel, 30/12/2026: «Mete ese conocimiento para que sepa hacer
 * este tipo de lámparas y utilice mi producto y la sombra de mi producto y no los videos de referencia»).
 *
 * Caso real: vídeo 626 (lote 217, réplica con Muse Video 2.0). El prompt describía bien la lámpara nueva, pero el vídeo
 * fuente iba entero como referencia y en las tomas 7 y 8 salió la sombra de la lámpara del original detrás de la suya.
 * Los vídeos a mano aprobados se hicieron siempre SIN el vídeo fuente: la imagen aprobada, las fotos de la lámpara y
 * cada toma escrita con sus segundos. Aquí se hace lo mismo. Regla completa: `reglas/lamparas-de-pared.md`.
 *
 * Puro (sin base de datos): lo usan `analysis.ts`, `frame.ts`, `clip.ts` y `desde-cero.ts`.
 */
import type { ProductPhysicalFacts } from "@/lib/product-physical-facts";

const WALL_LAMP = /l[aá]mparas? (?:de|para la) pared|apliques? de pared|wall[ -]?(?:lamp|light)s?\b|wand(?:lampe|leuchte|licht)/i;
const WALL = /\b(?:pared(?:es)?|walls?|w[aä]nde?)\b/i;
const LIGHT = /l[aá]mpara|\bluz\b|encend|enciend|\blamp|\blight|leuchte|\blicht/i;
const SHADOW = /sombra|silueta|shadow|silhouette|schatten/i;
const NOT_WALL = /l[aá]mpara (?:de (?:mesa|techo|pie|escritorio)|colgante)|(?:table|desk|floor|ceiling|pendant) lamp|(?:tisch|steh|decken|h[aä]nge)(?:lampe|leuchte)/i;

export interface LampProduct { name: string; summary?: string | null; physicalFacts?: ProductPhysicalFacts | null }

/** ¿El producto es una lámpara que se cuelga en la pared? Mira su nombre, su resumen y su punto de montaje. */
export function isWallLamp(product: LampProduct): boolean {
  const own = `${product.name}. ${product.summary ?? ""}`;
  if (NOT_WALL.test(own)) return false;
  const text = `${own}. ${product.physicalFacts?.mountingPoint ?? ""}`;
  return WALL_LAMP.test(text) || (WALL.test(text) && LIGHT.test(text) && SHADOW.test(text));
}

const list = (tags: string[]) => (tags.length < 2 ? tags[0] ?? "" : `${tags.slice(0, -1).join(", ")} and ${tags.at(-1)}`);

const ON_WALL = "The wall behind the lamp is LIGHT (cream, off-white, pale grey, pale wood) and empty: no television, picture, shelf or lettering behind the shadow, and never a black or dark wall, because the lamp and its shadow are dark and would disappear.";

const SHADOW_RULE = "The shadow is copied from the product photo that shows the lamp switched on: the same motif and the same outline, complete, sharp, dark and motionless, several times larger than the lamp and centred behind it. The shadow may be a different drawing from the outline of the lamp; the photo decides. If no photo shows it lit, the shadow is the enlarged outline of the lamp itself. No other figure, animal, emblem or lettering ever appears on the wall.";

/** Párrafo que va al principio del clip. `sourceVideo`: el modelo lleva además el vídeo fuente (Genjutsu). */
export function wallLampClip(tags: string[], options: { sourceVideo?: boolean } = {}): string {
  const photos = tags.length ? `${list(tags)} ${tags.length === 1 ? "is a photo" : "are photos"} of` : "The product photos show";
  return [
    `OUR LAMP AND ITS SHADOW, highest priority. ${photos} the only wall lamp of this video. In every shot, after every cut and until the last frame, the lamp is exactly this one: same outline, openings, thickness, colours, finish and position of the light module. It is one rigid piece, a few centimetres off the wall, at its real size against the hands, and it never bends, grows or changes design.`,
    options.sourceVideo ? "The lamp and the wall shadow seen in the source video belong to another product: they are placeholders, replaced in every shot, also in the shots without people." : "",
    "SWITCHED OFF, it is a flat dark silhouette: no glow and no shadow drawing on the wall. It stays off while it is unpacked, held and hung.",
    `SWITCHED ON: one finger presses the light module once and in that same instant the warm light comes on, the wall turns golden and the huge shadow jumps up on it. ${SHADOW_RULE}`,
    "The hands leave the picture at once and the phone moves back quickly until the lamp and the whole shadow are in frame; never a close-up that cuts the shadow. Every later shot begins with the same lamp already on and the same complete shadow.",
    ON_WALL,
  ].filter(Boolean).join(" ");
}

/** Frase para la imagen inicial. */
export const WALL_LAMP_IMAGE = `The wall lamp of this ad is only the one in the product photos: if the composition image shows another lamp or another shadow on the wall, both are gone. Where our lamp is visible it keeps the exact outline, openings, colours and real size of its photos. Switched off it has no glow and no shadow drawing on the wall. Only if this moment shows it switched on: ${SHADOW_RULE} ${ON_WALL}`;

/**
 * El texto del desglose sin apoyarse en el vídeo fuente, que no se adjunta: quien manda es el guion escrito, y fuera
 * las comparaciones con el original («instead of a sage wall», «never the size of the source map lamp»), que solo le
 * recuerdan al modelo lo que no tiene que salir.
 */
export function withoutSourceMentions(prompt: string): string {
  return prompt
    .replace(/[,;]\s*(?:never|not|rather than|unlike)\b[^,.;\n]*\b(?:source|reference|original)\b[^,.;\n]*/gi, "")
    .replace(/\s+instead of\s+[^,.;:()\n]+/gi, "")
    .replace(/\b(the|this) (?:source|reference|original) video\b/gi, "$1 shot plan")
    .replace(/[ \t]{2,}/g, " ");
}

export const SHOT_PLAN_ONLY = "There is NO source video: the shot plan written below is the only authority for the shots, their order, times, camera and actions. Follow it second by second, with hard cuts at its times and real, quick phone-video speed.";
