import type { ReferencePerson } from "@/lib/video-people";
import { imageManifest, openingCastTag, personSentence, type ManifestItem, type ManifestRefs } from "@/server/videos/manifest";
import type { Video } from "@/server/videos/videos";

/**
 * Manifiesto final ÚNICO de la imagen inicial (auditoría del 29/11/2026, coche b8fd7fba y supermercado
 * 2ea830a1): la lista ordenada de los archivos que de verdad se adjuntan, cada uno con un id estable,
 * UN papel y su número de imagen. Se construye una vez (`frameSlots`) y el prompt se resuelve contra él
 * una sola vez (`resolveFrameCitations` + `assembleFramePrompt`), sin párrafos que corrijan a otros:
 *
 * - de image 1 solo composición, cámara, pose y acción;
 * - la identidad de cada persona solo de su avatar; la ropa solo la de la tarjeta (`wardrobe`) o el prompt;
 * - el entorno de UNA referencia principal por toma (las demás fotos, solo textura);
 * - el producto y la caja, de la variante.
 *
 * Puro (sin base de datos): lo usan `frame.ts`, `prompt-check.ts` (que corre también en el navegador) y las pruebas.
 */

export type FrameSlotRole = "composicion" | "avatar" | "producto" | "funcionamiento" | "caja" | "entorno" | "textura" | "referencia";

export interface FrameSlot {
  /** Estable dentro del vídeo: `composicion`, `avatar:<persona>`, `producto:1`, `caja:1`, `entorno`, `textura:1`… */
  id: string;
  index: number;
  tag: string;
  role: FrameSlotRole;
  /** Entorno elegido o subido por el dueño: manda (`ownerEnvironmentParagraph`). */
  owner: boolean;
  person?: ReferencePerson;
  /** Referencia subida a mano (ropa u otra). */
  refRole?: string;
}

/** Nombre de cada papel en los mensajes (español). */
export const SLOT_ROLE_NAMES: Record<FrameSlotRole, string> = {
  composicion: "la composición (image 1)",
  avatar: "el avatar de una persona",
  producto: "el producto de la variante",
  funcionamiento: "el producto funcionando",
  caja: "la caja de la variante",
  entorno: "el entorno principal de la toma",
  textura: "una foto de solo textura/realismo",
  referencia: "una referencia subida a mano",
};

/**
 * Los papeles del manifiesto, uno por archivo. Si hay entorno del dueño (foto de entorno o fondo
 * subido a mano), ese es el principal y las demás fotos de Pinterest son solo textura; si no, la
 * primera foto de Pinterest es el entorno principal y las demás, textura.
 */
export function frameSlots(manifest: ManifestItem[]): FrameSlot[] {
  const hasOwnerEnvironment = manifest.some((item) => item.role === "entorno" || (item.role === "pinterest" && item.ownerSelected));
  const counts = new Map<string, number>();
  const next = (key: string) => {
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    return n;
  };
  let mainEnvironment = false;
  const slots = manifest.map((item): FrameSlot => {
    const base = { index: item.index, tag: item.tag, owner: false };
    switch (item.role) {
      case "composicion":
        return { ...base, id: "composicion", role: "composicion" };
      case "avatar": {
        const n = next("avatar");
        return { ...base, id: item.person ? `avatar:${item.person.id}` : `avatar:${n}`, role: "avatar", ...(item.person ? { person: item.person } : {}) };
      }
      case "articulo":
        return { ...base, id: `producto:${next("producto")}`, role: "producto" };
      case "funcionamiento":
        return { ...base, id: `funcionamiento:${next("funcionamiento")}`, role: "funcionamiento" };
      case "embalaje":
        return { ...base, id: `caja:${next("caja")}`, role: "caja" };
      case "entorno":
        mainEnvironment = true;
        return { ...base, id: `entorno:${next("entorno")}`, role: "entorno", owner: true };
      case "pinterest":
        if (item.ownerSelected) {
          mainEnvironment = true;
          return { ...base, id: `entorno:${next("entorno")}`, role: "entorno", owner: true };
        }
        if (!hasOwnerEnvironment && !mainEnvironment) {
          mainEnvironment = true;
          return { ...base, id: `entorno:${next("entorno")}`, role: "entorno" };
        }
        return { ...base, id: `textura:${next("textura")}`, role: "textura" };
      default: {
        const refRole = item.source.kind === "manual" ? item.source.refRole : undefined;
        return { ...base, id: `referencia:${next("referencia")}`, role: "referencia", ...(refRole ? { refRole } : {}) };
      }
    }
  });
  if (new Set(slots.map((slot) => slot.index)).size !== slots.length) throw new Error("Manifiesto de la imagen con números repetidos.");
  // Ids únicos aunque dos retratos lleven la misma persona (foto elegida y avatar automático).
  const seen = new Map<string, number>();
  return slots.map((slot) => {
    const n = (seen.get(slot.id) ?? 0) + 1;
    seen.set(slot.id, n);
    return n === 1 ? slot : { ...slot, id: `${slot.id}:${n}` };
  });
}

/**
 * El manifiesto contra el que el desglose numeró su prompt de imagen (`manifestRefsFor` con
 * `forAnalysis`): sin reparto, sin el método aprobado y con solo los fondos puestos a mano. Antes se
 * remapeaba desde un manifiesto reconstruido con el orden final (con Pinterest en image 2), así que
 * «image 2 = avatar, image 3 = producto» del desglose se quedaba apuntando a un fondo y a un retrato.
 */
export function analysisImageManifest(video: Video, refs: ManifestRefs): ManifestItem[] {
  const manual = refs.manualEnvironmentRefs ?? [];
  return imageManifest(video, {
    ...refs,
    people: undefined,
    autoAvatars: undefined,
    approvedMethod: false,
    pinterest: manual,
    manualEnvironmentRefs: manual,
    manualExtras: [],
  });
}

/** Marca de una cita sin adjunto: su frase se quita entera (nunca se manda «image ?»). */
const UNRESOLVED = "\u0000";

/** «image 3», «Image 3», «image [3]» (también pegado a la palabra siguiente, «image 3is»). */
const CITATION = /(?<![\p{L}\p{N}_])(image)\s*\[?\s*(\d+)\s*\]?/giu;

const SENTENCE_SPLIT = /(?<=[.!?;]["'»”)\]]?)\s+(?=["'«“(]?[A-Z\u0000])/;

/** Cada frase de cada párrafo; se quitan las que `drop` señala y los párrafos vacíos. */
export function filterSentences(text: string, drop: (sentence: string) => boolean): string {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split(SENTENCE_SPLIT)
        .filter((sentence) => !drop(sentence))
        .join(" ")
        .trim(),
    )
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Traduce, en una sola pasada, cada «image N» del prompt del desglose (numerado contra `from`) al
 * número del mismo papel en el manifiesto final (`to`), por papel y orden dentro del papel. Una cita
 * cuyo papel no se adjunta (p. ej. el producto que no se ve en esta apertura) se lleva su frase.
 */
export function resolveFrameCitations(prompt: string, from: ManifestItem[], to: ManifestItem[], strict = false): string {
  const marked = prompt.replace(CITATION, (text, word: string, n: string, offset: number, whole: string) => {
    const old = from.find((item) => item.index === Number(n));
    const ordinal = old ? from.filter((item) => item.role === old.role).indexOf(old) : -1;
    const target = old ? to.filter((item) => item.role === old.role)[ordinal] : undefined;
    const glued = /[\p{L}]/u.test(whole[offset + text.length] ?? "") ? " " : "";
    if (!target && strict) throw new Error(`Adaptación: image ${n} no tiene adjunto equivalente en el manifiesto final.`);
    if (!target) return `${word} ${UNRESOLVED}${glued}`;
    return `${word} ${target.index}${glued}`;
  });
  return marked.includes(UNRESOLVED) ? filterSentences(marked, (sentence) => sentence.includes(UNRESOLVED)) : marked;
}

// ───────────────────────── Frases incompatibles con el manifiesto ─────────────────────────

export interface IncompatiblePhrase {
  pattern: RegExp;
  /** Cuándo es incompatible: con avatares, con entorno nuevo, o siempre que algo se sustituya. */
  when: "avatar" | "entorno" | "sustitucion" | "siempre";
}

const CLOTHES = "cloth(?:es|ing)|outfits?|wardrobe|garments?|sweater|jumper|cardigan|shirt|t-shirt|blouse|jeans|trousers|pants|dress|skirt|jacket|coat|hoodie";

/** Lo que el prompt no puede decir con este manifiesto (lo que llevaba a conservar caras, ropa y pasillo del original). */
export const INCOMPATIBLE_PHRASES: IncompatiblePhrase[] = [
  { pattern: /\breplicate\b[^.;:]{0,40}?\bexactly\b/i, when: "sustitucion" },
  { pattern: /\bexact (?:copy|replica) of image\s*1\b/i, when: "sustitucion" },
  { pattern: /\boverrides? any (?:earlier|previous) instruction/i, when: "siempre" },
  { pattern: new RegExp(`\\b(?:keep|retain|preserve)\\b[^.;:]{0,50}?\\b(?:original|source)\\s+(?:people|persons?|faces?|identit(?:y|ies)|${CLOTHES})\\b`, "i"), when: "avatar" },
  { pattern: /\bsame (?:people|persons?|faces?)\b[^.;:]{0,20}?\b(?:as|from|in)\s+(?:the\s+)?(?:source|original|image\s*1)\b/i, when: "avatar" },
  { pattern: new RegExp(`\\b(?:${CLOTHES}|dress(?:ed)?|wear(?:s|ing)?)\\b[^.;:]{0,80}?\\bas in (?:the )?(?:source|original|reference|image\\s*1)\\b`, "i"), when: "avatar" },
  { pattern: new RegExp(`\\bkeep\\b[^.;:]{0,60}?\\b(?:${CLOTHES})\\b`, "i"), when: "avatar" },
  { pattern: /\bkeep (?:the )?(?:same|original|source) (?:background|room|place|aisle|hall|store|shop|setting|environment|architecture)\b/i, when: "entorno" },
];

function phraseApplies(phrase: IncompatiblePhrase, slots: FrameSlot[]): boolean {
  const avatar = slots.some((slot) => slot.role === "avatar");
  const environment = slots.some((slot) => slot.role === "entorno");
  if (phrase.when === "siempre") return true;
  if (phrase.when === "avatar") return avatar;
  if (phrase.when === "entorno") return environment;
  return avatar || environment;
}

/** Las frases incompatibles que contiene el texto con este manifiesto (el trozo que coincide). */
export function incompatiblePhrases(text: string, slots: FrameSlot[]): string[] {
  const found: string[] = [];
  for (const phrase of INCOMPATIBLE_PHRASES) {
    if (!phraseApplies(phrase, slots)) continue;
    const match = phrase.pattern.exec(text);
    if (match) found.push(match[0]);
  }
  return found;
}

/**
 * Reescritura local, antes de gastar: «use image 1 as the base and replicate it exactly» pasa a
 * «solo composición, cámara y acción»; las frases que conservan personas, ropa o sitio del original
 * cuando hay avatares o entorno nuevo se quitan (no se tapan con otra frase que las contradiga).
 */
export function sanitizeFramePrompt(prompt: string, slots: FrameSlot[]): string {
  const substitutes = slots.some((slot) => slot.role === "avatar" || slot.role === "entorno");
  // Saltos de párrafo que llegaron escritos como «\\n» (prompt real del supermercado, job 2ea830a1).
  let text = prompt.replace(/\\n/g, "\n");
  if (substitutes) {
    text = text
      .replace(/\buse (image\s*1)\s*as the base and replicate it exactly\b/gi, "Use $1 ONLY for the composition, camera and action")
      .replace(/\b(?:and\s+)?replicate (?:it|image\s*1|the (?:source|original)(?: frame| image)?) exactly\b/gi, "match only its composition, camera and action");
  }
  const active = INCOMPATIBLE_PHRASES.filter((phrase) => phraseApplies(phrase, slots));
  return filterSentences(text, (sentence) => active.some((phrase) => phrase.pattern.test(sentence)));
}

// ───────────────────────── Un solo párrafo de adjuntos ─────────────────────────

/** El sitio es el de la foto principal, no una versión inventada (orden del 29/11/2026). */
export const PLACE_IS_REFERENCE = (tags: string) =>
  `The place IS the place in ${tags}: reproduce that same space with its same style, layout, materials, colours, cleanliness and atmosphere, as attractive as in the photo; never a different, plainer, uglier or yellowed version of it.`;

/**
 * Aspecto de foto de iPhone 17 Pro Max (orden de Emmanuel, 29/11/2026, tras el vídeo 110: colores apagados, amarillentos
 * y con aspecto de IA). Va en toda imagen inicial, de todos los tipos.
 */
export const PHONE_LOOK =
  "Image look: a real photo straight from an iPhone 17 Pro Max main camera at 1x with Apple's natural processing: neutral white balance (whites stay white; no yellow, orange or artificial warm cast unless a visible light source really is that colour), vivid, saturated but true-to-life colours, clean natural HDR with detail in both highlights and shadows, crisp edge-to-edge sharpness, low noise, real skin with pores and fine texture, never plastic or waxy. No muted, washed-out, sepia, hazy or filtered colours and no render or AI look.";

/** Párrafo fijo: la foto elegida manda aunque el escritor omita algún objeto. */
export function ownerEnvironmentParagraph(tag: string): string {
  return `The background IS ${tag}: preserve the same room, its furniture, decoration and ALL objects it contains, visible and recognizable in their original positions. Name every visible object individually when describing this room. Place the action, hands and product from image 1 inside this exact room; reframe only as much as required for the source shot angle. Do not remove, replace, rearrange or tidy any object from ${tag}. Keep every screen showing exactly what it shows in ${tag}, and every plush toy, figurine and decoration exactly as in ${tag}, characters included: the owner chose this room, so never neutralize, swap or remove them.`;
}

function compositionSentence(slots: FrameSlot[]): string {
  const avatar = slots.some((slot) => slot.role === "avatar");
  const environment = slots.some((slot) => slot.role === "entorno");
  const notCopied = [
    ...(avatar ? ["no face, hair, body or clothing of any person"] : []),
    ...(environment ? ["no walls, architecture, shelving, furniture, signage or text of its place"] : []),
  ];
  return `Image 1 is the source frame, used ONLY for composition: camera position, height and angle, crop and distance, poses, hand positions, the objects the action needs and the moment of the action.${notCopied.length ? ` Nothing else comes from it: ${notCopied.join(", and ")}.` : ""}`;
}

function slotSentence(slot: FrameSlot, slots: FrameSlot[]): string | null {
  const { tag } = slot;
  switch (slot.role) {
    case "composicion":
      return compositionSentence(slots);
    case "avatar":
      if (slot.person) return null; // va en el reparto
      return `${tag} is only the identity of the person (face, hair, skin tone and age), never their clothing, and never from image 1.`;
    case "producto":
      return slots.filter((s) => s.role === "producto")[0] === slot
        ? `${tag} is the exact selected product of the chosen variant: retain its geometry, colours, markings, materials and realistic scale.`
        : `${tag} shows the same exact selected product from another view.`;
    case "funcionamiento":
      return `${tag} shows the exact selected product working: its exact effect.`;
    case "caja":
      return `${tag} is its exact retail packaging, the printed box of the same variant.`;
    case "entorno":
      return slot.owner
        ? ownerEnvironmentParagraph(tag)
        : `${tag} is the main environment reference of this shot: the place, its architecture, fixtures, materials, colours and light come from it, adapted to the source camera angle, never the place of image 1. Do not copy any person, face, text, logo, watermark or screen content from it.`;
    case "textura":
      return `${tag} is realism reference only for photographic texture: never the place, people, products or objects.`;
    case "referencia":
      return slot.refRole === "ropa"
        ? `${tag} is the user-selected outfit reference: the clothing comes from it.`
        : `${tag} is an extra reference uploaded by the owner: use it for what it shows.`;
  }
}

/** ¿El texto cita este número de imagen? */
export const citesImage = (text: string, index: number) => new RegExp(`(?<![\\p{L}\\p{N}_])image\\s*\\[?\\s*${index}\\s*\\]?(?!\\d)`, "iu").test(text);

export interface AssembleOptions {
  /** Prompt reescrito con el método aprobado: ya da su papel a lo que cita; solo se añade lo que falta y el reparto. */
  approved: boolean;
  people?: ReferencePerson[];
}

/**
 * El prompt de la imagen resuelto contra el manifiesto final: el texto (ya con los números finales)
 * sin frases incompatibles y UN párrafo de adjuntos generado del manifiesto, con un papel por número.
 * Sin «this overrides any earlier instruction»: lo que contradecía se quitó antes.
 */
export function assembleFramePrompt(body: string, manifest: ManifestItem[], options: AssembleOptions): string {
  const slots = frameSlots(manifest);
  const text = sanitizeFramePrompt(body, slots).trim();
  const opening = (options.people ?? []).filter((person) => person.opening);
  const castSentences = opening.map((person) => personSentence(person, openingCastTag(manifest, person)));
  const roles = slots
    .filter((slot) => !options.approved || slot.owner || !citesImage(text, slot.index))
    .map((slot) => slotSentence(slot, slots))
    .filter((sentence): sentence is string => sentence !== null && !text.includes(sentence));
  const main = slots.find((slot) => slot.role === "entorno" && !slot.owner);
  const place = !options.approved && main ? [`${PLACE_IS_REFERENCE(main.tag)} ${PHONE_LOOK}`] : [];
  const cast = options.people?.length
    ? [`Opening cast: ${castSentences.length ? castSentences.join(" ") : "no people."} Only these people appear in the initial image; do not include later entrants. Keep their faces distinct. No face, hair or identity from the reference image 1 may appear. Never invent a face or use people from background photos.`]
    : [];
  const attachments = [...roles, ...cast].join(" ");
  if (options.approved) return [text, ...place].join("\n\n") + (attachments ? ` ${attachments}` : "");
  return [text, ...place, ...(attachments ? [`Attached images, each with one role: ${attachments}`] : [])].join("\n\n");
}
