import type { ReferencePerson } from "@/lib/video-people";
import type { ClipModel } from "@/lib/clip-models";
import { filterSentences } from "@/server/videos/frame-manifest";
import { clipManifest, ROLE_CLOTHES, SOURCE_VIDEO_TAG, type ManifestItem, type ManifestRefs } from "@/server/videos/manifest";
import type { Video } from "@/server/videos/videos";

/**
 * Manifiesto final ÚNICO del clip de Genjutsu y Wan (29/11/2026, como `frame-manifest.ts` para la imagen inicial).
 *
 * Peticiones reales de producción (vídeos 111, 116, 131 y 132) salieron con papeles contradictorios porque el
 * prompt se ensamblaba por capas: el texto del desglose (escrito contra un manifiesto con UN solo hueco de avatar
 * y, antes del 29/11, con todas las variantes) y después una frase de Codex por cada adjunto «sin citar»:
 * - «Images [4], [5], [6] and [8] are other variants and must not appear» y, debajo, «Replace every visible instance
 *   of the unboxed physical product with image [4]» (y con image [5], y con image [6]): la forma plural no contaba
 *   como cita ni se renumeraba;
 * - «the woman … is a different adult woman …, not the avatar» y, debajo, «Use image [3] only as the identity of
 *   person mujer» (131, 132; igual en 115, 133 y 134 si se pidieran hoy).
 *
 * Ahora el prompt se resuelve UNA vez contra el manifiesto final: las citas del desglose (también «Images [3], [4]
 * and [5]» e «images [9]..[10]») pasan del manifiesto del desglose al final por papel y orden; lo que el reparto
 * contradice se quita; y se añade un solo bloque de adjuntos, un papel por número. `checkClipPrompt`
 * (`prompt-check.ts`) lo valida antes de gastar.
 *
 * Puro (sin base de datos): lo usan `clip.ts`, `prompt-check.ts` y las pruebas.
 */

export type ClipSlotRole = "apertura" | "avatar" | "producto" | "funcionamiento" | "caja" | "entorno" | "referencia";

export interface ClipSlot {
  id: string;
  index: number;
  tag: string;
  role: ClipSlotRole;
  person?: ReferencePerson;
  owner: boolean;
}

export const CLIP_SLOT_ROLE_NAMES: Record<ClipSlotRole, string> = {
  apertura: "la imagen de apertura aprobada",
  avatar: "el avatar de una persona",
  producto: "el producto de la variante",
  funcionamiento: "el producto funcionando",
  caja: "la caja de la variante",
  entorno: "una foto del entorno",
  referencia: "una referencia subida a mano",
};

function slotRole(item: ManifestItem): ClipSlotRole {
  switch (item.role) {
    case "imagen_aprobada":
      return "apertura";
    case "avatar":
      return "avatar";
    case "articulo":
      return "producto";
    case "funcionamiento":
      return "funcionamiento";
    case "embalaje":
      return "caja";
    case "entorno":
    case "pinterest":
      return "entorno";
    default:
      return "referencia";
  }
}

/** Los adjuntos de imagen del clip (sin el vídeo fuente), cada uno con UN papel. */
export function clipSlots(manifest: ManifestItem[]): ClipSlot[] {
  const counts = new Map<string, number>();
  const slots = manifest
    .filter((item) => item.tag !== SOURCE_VIDEO_TAG)
    .map((item): ClipSlot => {
      const role = slotRole(item);
      const n = (counts.get(role) ?? 0) + 1;
      counts.set(role, n);
      const id = role === "apertura" ? "apertura" : role === "avatar" && item.person ? `avatar:${item.person.id}` : `${role}:${n}`;
      return { id, index: item.index, tag: item.tag, role, owner: Boolean(item.ownerSelected), ...(item.person ? { person: item.person } : {}) };
    });
  if (new Set(slots.map((slot) => slot.index)).size !== slots.length) throw new Error("Manifiesto del clip con números repetidos.");
  return slots;
}

// ───────────────────────── Citas ─────────────────────────

/**
 * «image [3]», «Image 3», «Images [4], [5], [6] and [8]», «images [9]..[10]». Grupo 1: la palabra; 2: el primer
 * número; 3: el final de un rango «..»; 4: el resto de la lista.
 */
const IMAGE_LIST = /(?<![\p{L}\p{N}_])(images?)\s*\[?\s*(\d+)\s*\]?(?:\s*\.\.\s*\[?\s*(\d+)\s*\]?)?((?:\s*(?:,\s*(?:and\s+)?|and\s+|&\s*)\[\s*\d+\s*\])*)/giu;

/** Cada cita en singular: «Images [3], [4] and [5]» → «Image [3], image [4] and image [5]» (rangos, enumerados). */
export function expandImageLists(text: string): string {
  return text.replace(IMAGE_LIST, (whole, word: string, first: string, last: string | undefined, rest: string) => {
    if (!last && !rest && word.length === 5) return whole; // «image 3» suelta: tal cual
    let numbers = [Number(first)];
    if (last) for (let n = Number(first) + 1; n <= Math.min(Number(last), Number(first) + 50); n++) numbers.push(n);
    numbers = [...numbers, ...[...(rest ?? "").matchAll(/\d+/g)].map((m) => Number(m[0]))];
    const head = word[0] === "I" ? "Image" : "image";
    const tags = numbers.map((n, i) => `${i === 0 ? head : "image"} [${n}]`);
    return tags.length === 1 ? tags[0] : `${tags.slice(0, -1).join(", ")} and ${tags.at(-1)}`;
  });
}

/** Una cita ya en singular. */
const CITE = /(?<![\p{L}\p{N}_])(image)\s*\[?\s*(\d+)\s*\]?(?!\d)/giu;

/** ¿El texto cita este número (también dentro de una lista)? */
export function citesClipImage(text: string, index: number): boolean {
  for (const match of expandImageLists(text).matchAll(CITE)) if (Number(match[2]) === index) return true;
  return false;
}

/** Los números citados (con listas y rangos). */
export function citedClipImages(text: string): number[] {
  return [...expandImageLists(text).matchAll(CITE)].map((match) => Number(match[2]));
}

/**
 * El manifiesto contra el que el desglose escribió su prompt del clip (`manifestRefsFor` con `forAnalysis`): sin
 * reparto (con «Automático», un solo hueco de avatar), sin las fotos de Pinterest del clip y con la variante de
 * la imagen (la misma que la del clip desde el 29/11).
 */
export function analysisClipManifest(video: Video, refs: ManifestRefs, model: ClipModel): ManifestItem[] {
  return clipManifest(video, {
    ...refs,
    people: undefined,
    autoAvatars: undefined,
    importedOpening: false,
    avatar: video.avatarMode === "automatico" ? { kind: "pending" } : refs.avatar,
    pinterest: refs.manualEnvironmentRefs ?? [],
  }, undefined, model);
}

const UNRESOLVED = "\u0000";

/**
 * Traduce en una sola pasada cada «image [N]» del prompt del desglose (numerado contra `from`) al número del mismo
 * papel en el manifiesto final (`to`), por papel y orden dentro del papel. Con la apertura importada, el avatar de
 * la apertura es la propia imagen aprobada. Una cita cuyo papel ya no se adjunta se lleva su frase. `unknown`: los
 * números que no existían en el manifiesto del desglose (prompt escrito contra otro: hay que rehacerlo).
 */
export function resolveClipCitations(prompt: string, from: ManifestItem[], to: ManifestItem[], importedOpening = false, strict = false): { text: string; unknown: number[] } {
  const before = clipSlots(from);
  const after = clipSlots(to);
  const unknown: number[] = [];
  const normalized = expandImageLists(prompt.replace(/@\s*Video\s*1\b/gi, "the source video").replace(/@\s*Image\s*(\d+)/gi, "image [$1]"));
  const marked = normalized.replace(CITE, (text, word: string, n: string) => {
    const old = before.find((slot) => slot.index === Number(n));
    if (!old) {
      if (!unknown.includes(Number(n))) unknown.push(Number(n));
      return text;
    }
    const ordinal = before.filter((slot) => slot.role === old.role).indexOf(old);
    const target = (importedOpening && old.role === "avatar" ? after.find((slot) => slot.role === "apertura") : undefined)
      ?? after.filter((slot) => slot.role === old.role)[ordinal]
      ?? (old.role === "avatar" ? after.find((slot) => slot.role === "apertura") : undefined);
    if (!target && strict) {
      if (!unknown.includes(Number(n))) unknown.push(Number(n));
      return text;
    }
    return target ? `${word} [${target.index}]` : `${word} [${UNRESOLVED}]`;
  });
  const text = marked.includes(UNRESOLVED) ? filterSentences(marked, (sentence) => sentence.includes(UNRESOLVED)) : marked;
  return { text, unknown: unknown.toSorted((a, b) => a - b) };
}

// ───────────────────────── Frases incompatibles con el manifiesto ─────────────────────────

export interface ClipIncompatiblePhrase {
  pattern: RegExp;
  /** `reparto`: solo cuando cada persona de la referencia tiene su avatar (o su cara en la apertura importada). */
  when: "siempre" | "reparto";
}

const PERSON_NOUN = "man|woman|person|boy|girl|adolescent|teen(?:ager)?|child|kid|adult|lady|guy";

export const CLIP_INCOMPATIBLE_PHRASES: ClipIncompatiblePhrase[] = [
  { pattern: /\boverrides? any (?:earlier|previous)\b[^.;:]{0,30}?\binstructions?\b/i, when: "siempre" },
  // Solo se adjunta la variante del vídeo (29/11): «image [4] is another variant» ya no cuadra con nada.
  { pattern: /\b(?:other|another|different) variants?\b/i, when: "siempre" },
  { pattern: /\b(?:has|with|gets?|without(?: an?)?) no avatar\b|\bnot the avatar\b|\bwithout (?:an? )?avatar\b/i, when: "reparto" },
  { pattern: new RegExp(`\\ba different (?:[\\p{L}-]+ ){0,2}(?:${PERSON_NOUN})\\b`, "iu"), when: "reparto" },
  { pattern: /\b(?:keeps?|with|has) (?:her|his|their) own (?:consistent |original )?identit(?:y|ies)\b/i, when: "reparto" },
];

/** ¿Cada persona del reparto tiene su avatar (o, con la apertura importada, su cara en image [1])? */
export function castCovered(slots: ClipSlot[], people: ReferencePerson[] = [], importedOpening = false): boolean {
  return people.length > 0 && people.every((person) => slots.some((slot) => slot.person?.id === person.id) || (importedOpening && person.opening));
}

function activePhrases(slots: ClipSlot[], people: ReferencePerson[] = [], importedOpening = false): ClipIncompatiblePhrase[] {
  const cast = castCovered(slots, people, importedOpening);
  return CLIP_INCOMPATIBLE_PHRASES.filter((phrase) => phrase.when === "siempre" || cast);
}

/** Las frases incompatibles que contiene el texto con este manifiesto (el trozo que coincide). */
export function clipIncompatiblePhrases(text: string, slots: ClipSlot[], people: ReferencePerson[] = [], importedOpening = false): string[] {
  return activePhrases(slots, people, importedOpening).map((phrase) => phrase.pattern.exec(text)?.[0]).filter((found): found is string => !!found);
}

/** Quita las frases que el manifiesto contradice (no se tapan con otra frase que las corrija). */
export function sanitizeClipPrompt(text: string, slots: ClipSlot[], people: ReferencePerson[] = [], importedOpening = false): string {
  const active = activePhrases(slots, people, importedOpening);
  return filterSentences(text, (sentence) => active.some((phrase) => phrase.pattern.test(sentence)));
}

// ───────────────────────── Un solo bloque de adjuntos ─────────────────────────

const list = (tags: string[]) => (tags.length === 1 ? tags[0] : `${tags.slice(0, -1).join(", ")} and ${tags.at(-1)}`);

/** La identidad de una persona en el clip: su avatar, sus tiempos, sus requisitos y la ropa de la tarjeta. */
export function clipPersonSentence(person: ReferencePerson, tag: string): string {
  const times = person.appearances.map((a) => `${a.startS}s to ${a.endS}s${a.shot ? `, shot ${a.shot}` : ""}`).join("; ");
  return `Use ${tag} only as the identity of person ${person.id} (${person.notes}) during ${times}. ${person.opening ? "This person appears in the opening." : "This person enters later; do not add them to the opening."}${person.hardRequirements?.length ? ` Mandatory visible requirements: ${person.hardRequirements.join("; ")}.` : ""}${person.wardrobe?.length ? ` Dress this person exactly as: ${person.wardrobe.join("; ")}.` : ""}${ROLE_CLOTHES} Keep every person's face distinct from every other person; preserve each source shot's action, location, camera and timing. Never apply this identity to other people.`;
}

/** Con la apertura importada, las caras de la apertura son las de image [1] (sin «esto manda sobre lo anterior»). */
export function importedOpeningSentence(people: ReferencePerson[] = []): string {
  const opening = people.filter((p) => p.opening);
  return `The approved opening image is the authority for ALL opening people's identities: preserve their exact faces, never replace them with a library avatar or a later entrant.${opening.length ? ` ${opening.map((p) => `Person ${p.id} keeps the identity from image [1] during ${p.appearances.map((a) => `${a.startS}s to ${a.endS}s`).join(", ")}.`).join(" ")}` : ""} Keep each person's source action and location in every shot.`;
}

export interface ClipAssembleOptions {
  people?: ReferencePerson[];
  importedOpening?: boolean;
  /** Con fotos del entorno por sitio (párrafos propios): la apertura solo da personas, producto, ropa y aspecto. */
  setting?: boolean;
}

/** Las frases de papel de los adjuntos, sacadas del manifiesto: un papel por número, sin repetir lo que el texto ya dice. */
function attachmentSentences(text: string, slots: ClipSlot[], options: ClipAssembleOptions): string[] {
  const out: string[] = [];
  const cited = (slot: ClipSlot) => citesClipImage(text, slot.index);
  for (const slot of slots.filter((s) => s.role === "apertura" && !cited(s))) {
    out.push(options.setting ? `Use ${slot.tag} only for the person, product, outfit and look.` : `Use ${slot.tag} as the exact human-approved clean opening frame, preserving its hand placement, camera angle, lighting and scene.`);
  }
  for (const slot of slots.filter((s) => s.role === "avatar")) {
    if (slot.person) out.push(clipPersonSentence(slot.person, slot.tag));
    else if (!cited(slot)) out.push(`Replace the main person with the person in ${slot.tag}, using that portrait only for identity; preserve the original action and camera framing.`);
  }
  const products = slots.filter((s) => s.role === "producto");
  const productsMissing = products.filter((s) => !cited(s));
  if (productsMissing.length) {
    const shown = products.find(cited);
    out.push(shown
      ? `${list(productsMissing.map((s) => s.tag))} ${productsMissing.length === 1 ? "shows" : "show"} the same exact selected product as ${shown.tag}, from another view; never a different product.`
      : `Replace every visible instance of the unboxed physical product with ${products.length > 1 ? `the exact selected product shown in ${list(products.map((s) => s.tag))} (the same product from different views)` : products[0].tag}, preserving realistic size relative to the hands and surroundings.`);
  }
  const boxes = slots.filter((s) => s.role === "caja");
  const boxesMissing = boxes.filter((s) => !cited(s));
  if (boxesMissing.length) {
    const shown = boxes.find(cited);
    out.push(shown
      ? `${list(boxesMissing.map((s) => s.tag))} ${boxesMissing.length === 1 ? "shows" : "show"} the same retail box as ${shown.tag}, from another view.`
      : `Replace every visible instance of the closed retail packaging with ${boxes.length > 1 ? `the box shown in ${list(boxes.map((s) => s.tag))}` : boxes[0].tag}, preserving realistic size relative to the hands and surroundings.`);
  }
  // Regla fija (lote 6, 24/11/2026): la caja que se ve, también al abrirla, es la impresa de la variante.
  if (boxes.length) out.push(`Every box that appears, including while it is being opened, is the exact printed retail box of ${boxes[0].tag}: its printed design is visible on all outer walls and flaps; never a plain unprinted carton.`);
  for (const slot of slots.filter((s) => s.role === "funcionamiento" && !cited(s))) {
    out.push(`${slot.tag} shows the exact selected product working: whenever the product works in the source, its effect is exactly the one in ${slot.tag}.`);
  }
  if (!options.setting) {
    for (const slot of slots.filter((s) => s.role === "entorno" && !cited(s))) {
      out.push(`Replace every original location with the real environment in ${slot.tag}. Preserve the SOURCE camera angle, subject scale and action, adapting this environment rather than copying its photographic framing.`);
    }
  }
  for (const slot of slots.filter((s) => s.role === "referencia" && !cited(s))) out.push(`${slot.tag} is an extra reference uploaded by the owner: use it for what it shows.`);
  if (options.importedOpening) out.push(importedOpeningSentence(options.people));
  return out.filter((sentence) => !text.includes(sentence));
}

/**
 * El prompt del clip resuelto contra su manifiesto: el texto (ya con los números finales) sin lo que el manifiesto
 * contradice, y los papeles de los adjuntos que faltan, antes del cierre de textos de Codex.
 */
export function assembleClipPrompt(body: string, manifest: ManifestItem[], options: ClipAssembleOptions = {}): string {
  const slots = clipSlots(manifest);
  const text = sanitizeClipPrompt(expandImageLists(body), slots, options.people, options.importedOpening).trim();
  const added = attachmentSentences(text, slots, options);
  const extras = manifest.flatMap(item => item.backgroundExtras ?? []);
  if (extras.length) added.push(`Owner-approved background extras, generated without avatar photos: ${extras.map(p => `${p.id} (${p.notes}; ${(p.wardrobe ?? []).join("; ")}; appears ${p.appearances.map(a => `${a.startS}-${a.endS}s`).join(", ")})`).join("; ")}. Keep these people as background extras without prominence, with a local appearance from the product's target country, distinct faces, hair and clothes from the source reference. Their roles never take focus from the main cast or product.${ROLE_CLOTHES}`);
  if (!added.length) return text;
  const closing = /\s*No text overlays, no captions\.?\s*$/i;
  const match = closing.exec(text);
  return match ? `${text.slice(0, match.index)} ${added.join(" ")} ${match[0].trim()}` : `${text} ${added.join(" ")}`.trim();
}

/**
 * Del prompt del desglose al prompt del clip, una sola vez: citas al manifiesto final, frases incompatibles fuera y
 * los papeles que faltan. `unknown`: números que no estaban en el manifiesto del desglose.
 */
export function clipPromptFromAnalysis(videoPrompt: string, video: Video, refs: ManifestRefs, model: ClipModel, manifest: ManifestItem[]): { prompt: string; unknown: number[] } {
  const from = analysisClipManifest(video, refs, model);
  const { text, unknown } = resolveClipCitations(videoPrompt, from, manifest, refs.importedOpening, Boolean(video.adaptedFrom));
  return { prompt: assembleClipPrompt(text, manifest, { people: refs.people, importedOpening: refs.importedOpening }), unknown };
}
