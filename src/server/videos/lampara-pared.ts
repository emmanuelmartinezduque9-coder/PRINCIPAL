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
import type { ManifestItem } from "@/server/videos/manifest";

const WALL_LAMP = /l[aá]mparas? (?:de|para la) pared|apliques? de pared|wall[ -]?(?:lamp|light)s?\b|wand(?:lampe|leuchte|licht)/i;
const WALL = /\b(?:pared(?:es)?|walls?|w[aä]nde?)\b/i;
const LIGHT = /l[aá]mpara|\bluz\b|encend|enciend|\blamp|\blight|leuchte|\blicht/i;
const SHADOW = /sombra|silueta|shadow|silhouette|schatten/i;
const NOT_WALL = /l[aá]mpara (?:de (?:mesa|techo|pie|escritorio)|colgante)|(?:table|desk|floor|ceiling|pendant) lamp|(?:tisch|steh|decken|h[aä]nge)(?:lampe|leuchte)/i;

export interface LampProduct { name: string; summary?: string | null; physicalFacts?: ProductPhysicalFacts | null }

/** ¿El producto es una lámpara que se cuelga en la pared? Mira su nombre, su resumen y su punto de montaje. */
export function isWallLamp(product: LampProduct): boolean {
  // Lo elegido en la ficha manda sobre lo que digan los textos.
  const chosen = product.physicalFacts?.workMode;
  if (chosen) return chosen === "lampara_pared";
  const own = `${product.name}. ${product.summary ?? ""}`;
  if (NOT_WALL.test(own)) return false;
  const text = `${own}. ${product.physicalFacts?.mountingPoint ?? ""}`;
  return WALL_LAMP.test(text) || (WALL.test(text) && LIGHT.test(text) && SHADOW.test(text));
}

const list = (tags: string[]) => (tags.length < 2 ? tags[0] ?? "" : `${tags.slice(0, -1).join(", ")} and ${tags.at(-1)}`);

/**
 * Orden de Emmanuel (02/01/2027): «paredes donde se pueda ver la sombra completa y que la sombra sea más fuerte». En los
 * lotes 217–221 la lámpara salía en columnas, junto a marcos de puerta y en esquinas, con la sombra gris y transparente.
 */
const ON_WALL = "THE WALL: one wide, flat, uninterrupted LIGHT wall (cream, off-white, pale grey, pale wood), seen frontally, empty around the whole shadow with free wall on all four sides of it: no television, picture, shelf or lettering behind the shadow. The lamp never hangs on a pillar, a narrow strip of wall, a chimney breast, a curved or sloping surface, across a corner, or beside a door, door frame, window or curtain; those stay out of the picture or far from the shadow. Never a black or dark wall, because the lamp and its shadow are dark and would disappear.";

/** Cómo se ve encendida en los vídeos aprobados: sombra casi negra y maciza, y la habitación en penumbra. */
const STRONG = "The shadow is STRONG: solid, opaque, almost black-brown against the bright golden wall, the same darkness from its centre to its outermost tips, with knife-sharp edges; never pale, grey, washed out, transparent or blurred, and even darker than in the photo. The lamp is the strongest light: the room is in evening dusk, no ceiling light and no daylight on that wall, so the contrast is spectacular. The complete shadow fills about three quarters of the picture width.";

/** Último párrafo del clip: con prompts de casi 20.000 caracteres, lo del principio se diluía y mandaba el sitio del guion. */
/**
 * Lote 222 (Emmanuel, 02/01/2027): la sombra salió encogida para que cupiera junto a un marco de puerta y, en el
 * dormitorio, la sombra sola, sin la lámpara. Cuando la sombra tiene el mismo dibujo que la lámpara, el modelo las confunde.
 */
const LAMP_AND_SHADOW = "TWO THINGS ARE ALWAYS ON THE WALL TOGETHER in every shot with the light on: the real lamp, a small black metal object mounted on the wall, and around it its shadow, at least four times as wide as the lamp, with the lamp in its exact centre. The warm light comes out from behind the lamp. A shadow without the lamp in its centre is impossible, also when the phone tilts or pans towards it, and so is a shadow with the lamp drawn into it or a lamp as big as its shadow. Never shrink the shadow to make it fit: the phone stands further back or the wall is wider.";

export const LAMP_FINAL_CHECK = `FINAL CHECK FOR EVERY SHOT WITH THE LAMP ON, above any setting or camera note written before: ${LAMP_AND_SHADOW} ${STRONG} ${ON_WALL} If the plan puts the lamp next to a door frame, on a column or in a corner, keep the same kind of room and hang it in the middle of its widest free wall. Nobody stands in front of the shadow, and it is complete in the picture when the shot ends.`;

const SHADOW_FROM = "the product photo that shows the lamp switched on";
const shadowRule = (on: string[]) => `The shadow is copied from ${on.length ? list(on) : SHADOW_FROM}: the same motif and the same outline, complete and motionless, several times larger than the lamp and centred behind it. ${LAMP_AND_SHADOW} ${STRONG} The shadow may be a different drawing from the outline of the lamp; the photo decides. If no photo shows it lit, the shadow is the enlarged outline of the lamp itself. No other figure, animal, emblem or lettering ever appears on the wall.`;

/** Qué foto enseña cada estado: la app las distingue por su papel (`articulo` = apagado, `funcionamiento` = encendido). */
const twoStates = (tags: string[], on: string[], what: string) => {
  const off = tags.filter((tag) => !on.includes(tag));
  // Solo hay una foto (casi siempre la encendida): la apagada sale de ella, quitando la luz y la sombra.
  if (!on.length || !off.length) return `If ${list(tags) || "the only product photo"} shows ${what} already SWITCHED ON, take the object from it and leave out the light and the shadow until the moment it is switched on: switched off it is the same object, same size and same outline, unlit, on a plain wall. The big shadow on the wall is its effect, never a second object nor its real size.`;
  return `${list(off)} ${off.length === 1 ? "shows" : "show"} ${what} SWITCHED OFF and ${list(on)} ${on.length === 1 ? "shows" : "show"} the same ${what.replace(/^the /, "")} SWITCHED ON: one single object in two states, never two objects. Before the moment it is switched on it looks only like ${list(off)}, with nothing of the light or effect of ${list(on)}; from that moment it looks like ${list(on)}. Only the object and its effect are taken from ${list(on)}, not its room or furniture.`;
};

/** Párrafo que va al principio del clip. `sourceVideo`: el modelo lleva además el vídeo fuente (Genjutsu). */
export function wallLampClip(tags: string[], options: { sourceVideo?: boolean; on?: string[] } = {}): string {
  const photos = tags.length ? `${list(tags)} ${tags.length === 1 ? "is a photo" : "are photos"} of` : "The product photos show";
  return [
    `OUR LAMP AND ITS SHADOW, highest priority. ${photos} the only wall lamp of this video. In every shot, after every cut and until the last frame, the lamp is exactly this one: same outline, openings, thickness, colours, finish and position of the light module. It is one rigid piece, a few centimetres off the wall, at its real size against the hands, and it never bends, grows or changes design.`,
    twoStates(tags, options.on ?? [], "the lamp"),
    options.sourceVideo ? "The lamp and the wall shadow seen in the source video belong to another product: they are placeholders, replaced in every shot, also in the shots without people." : "",
    "SWITCHED OFF, it is a flat dark silhouette: no glow and no shadow drawing on the wall. It stays off while it is unpacked, held and hung.",
    `SWITCHED ON: one finger presses the light module once and in that same instant the warm light comes on, the wall turns golden and the huge shadow jumps up on it. ${shadowRule(options.on ?? [])}`,
    "The hands leave the picture at once and the phone moves back quickly until the lamp and the whole shadow are in frame; never a close-up that cuts the shadow. Every later shot begins with the same lamp already on and the same complete shadow.",
    ON_WALL,
  ].filter(Boolean).join(" ");
}

/** Frase para la imagen inicial. */
export const wallLampImage = (tags: string[] = [], on: string[] = []) => [`The wall lamp of this ad is only the one in the product photos: if the composition image shows another lamp or another shadow on the wall, both are gone. Where our lamp is visible it keeps the exact outline, openings, colours and real size of its photos.`, twoStates(tags, on, "the lamp"), `Switched off it has no glow and no shadow drawing on the wall. Only if this moment shows it switched on: ${shadowRule(on)} ${ON_WALL}`].filter(Boolean).join(" ");

/** Cualquier otro producto que se ve distinto en reposo y funcionando («dos modos» en su ficha). */
export function twoModesParagraph(product: LampProduct, tags: string[], on: string[]): string {
  return product.physicalFacts?.workMode === "dos_modos" ? twoStates(tags, on, "the product") : "";
}

/** Las etiquetas de las fotos del producto que van adjuntas: todas y, aparte, las que lo enseñan encendido. */
export function modeTags(manifest: ManifestItem[]): { tags: string[]; on: string[] } {
  const photos = manifest.filter((item) => item.source.kind === "photo" && (item.role === "articulo" || item.role === "funcionamiento"));
  return { tags: photos.map((item) => item.tag), on: photos.filter((item) => item.role === "funcionamiento").map((item) => item.tag) };
}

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


/** Lo que el guion escribía junto a la lámpara y le quitaba pared; solo se busca en las listas de decorado. */
const TIGHT_WALL = /\b(?:door ?-?frames?|doorways?|door jambs?|pillars?|columns?|chimney breasts?|narrow walls?)\b/i;

/** Los guiones de antes del 02/01/2027 (y las copias de sus lotes) aún dicen «oak door frame at the left edge». */
export function withoutTightWalls(plan: string): string {
  return plan.replace(/New design: ([^.]*)\./g, (whole, list: string) => {
    const kept = list.split(/,\s*/).filter((item) => !TIGHT_WALL.test(item));
    return kept.length === list.split(/,\s*/).length ? whole : kept.length ? `New design: ${kept.join(", ")}.` : "";
  });
}

/**
 * El encargo de un clip de lámpara sin vídeo fuente, corto como los de los vídeos aprobados (unos 3.000 caracteres). En
 * el lote 222 medía 19.984: las tomas iban escritas tres veces y la orden de la sombra, en medio, no se cumplió. Queda el
 * guion toma a toma, lo que pidió la persona con sus palabras, el reparto y, lo último de todo, cómo se ve encendida.
 * Solo se acorta si el guion trae sus tomas con segundos; si no, los tramos son el único guion y se quedan.
 */
export function compactLampPrompt(prompt: string): string {
  const numbered = /\bShot 1\b/i.test(prompt);
  let text = prompt.replace(LAMP_FINAL_CHECK, "");
  if (numbered) {
    const literal = [...new Set([...text.matchAll(/Requirements \(literal\): ([^\n]*?)(?= Visible result:|\n|$)/g)].flatMap((m) => m[1].split(/\.\s/)[0].split(/;\s*/)).map((x) => x.trim()).filter(Boolean))];
    // Cada tramo va en su línea, pero el primero empieza pegado al final de las órdenes de la tarjeta.
    text = text.replace(/[ \t]*\bSegment s\d+, [\d.]+–[\d.]+s?:[^\n]*?(?= Use (?:image|@Image) ?\[?\d|\n|$)/g, "");
    text = text.replace(/^(?:Audio|Music|Ambience): [^\n]*$/gm, "").replace(/^From [\d.]+s to [\d.]+s the shot cuts to [^\n]*$/gm, "");
    if (literal.length) text += `\n\nThe person's own words for this video: ${literal.join("; ")}.`;
  }
  text = text.replace(/^(?:Owner preferences learned from previous batches|Preferencias aprendidas del dueño)[^\n]*\n(?:- [^\n]*(?:\n|$))*/gm, "")
    .replace(/ From [\d.]+s to [\d.]+s, install the target product at: [^.]*\./g, "")
    .replace(/^\d+\.[ \t]*$/gm, "");
  const seen = new Set<string>();
  text = text.split("\n").filter((line) => line.trim().length < 20 || (!seen.has(line.trim()) && seen.add(line.trim()))).join("\n");
  return `${withoutTightWalls(text).replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()}\n\n${LAMP_FINAL_CHECK}`;
}
