import { frameSlots, incompatiblePhrases, SLOT_ROLE_NAMES, type FrameSlot, type FrameSlotRole } from "@/server/videos/frame-manifest";
import { isSourceVideoManifest, type ManifestItem } from "@/server/videos/manifest";
import { citedClipImages, clipIncompatiblePhrases, clipSlots, CLIP_SLOT_ROLE_NAMES, expandImageLists, type ClipSlotRole } from "@/server/videos/clip-manifest";
import type { ReferencePerson } from "@/lib/video-people";

/**
 * Comprobación de los prompts antes de gastar: lo que las reglas de imagen y de vídeo dicen que
 * no debe llevar un prompt y que se puede ver leyendo el texto. Un `error` es algo que hay que
 * quitar; un `aviso` es una recomendación. No sustituye a mirar el resultado.
 */

export const PROMPT_BLACKLIST = [
  "cinematic",
  "studio lighting",
  "softbox",
  "golden hour",
  "color grading",
  "moody",
  "dramatic lighting",
  "professional photograph",
  "editorial",
  "hyperrealistic",
  "8K",
  "masterpiece",
  "octane render",
  "subsurface scattering",
  "bokeh",
  "shallow depth of field",
  "flawless skin",
  "dewy",
  "airbrushed",
  "glowing skin",
] as const;

/** Sustituto neutro de cada palabra vetada (vacío: se quita). */
const BLACKLIST_REPLACEMENT: Record<(typeof PROMPT_BLACKLIST)[number], string> = {
  "cinematic": "", "studio lighting": "natural light", "softbox": "", "golden hour": "soft natural daylight",
  "color grading": "", "moody": "calm", "dramatic lighting": "natural light", "professional photograph": "phone photo",
  "editorial": "", "hyperrealistic": "realistic", "8K": "", "masterpiece": "", "octane render": "", "subsurface scattering": "",
  "bokeh": "slightly soft background", "shallow depth of field": "slightly soft background", "flawless skin": "natural skin",
  "dewy": "natural", "airbrushed": "natural", "glowing skin": "natural skin",
};

/**
 * Cambia cada palabra vetada por su equivalente permitido antes de comprobar y enviar. Rehacer el desglose no sirve
 * cuando la palabra viene de un texto literal que se conserva (plantillas de la biblioteca de conceptos: ReifenGlanz 22
 * y PlusterMaler 12 rehicieron el desglose 40 veces por «golden hour» y «shallow depth of field», 05/12/2026).
 */
export function withoutBlacklist(text: string): string {
  let out = text;
  for (const term of PROMPT_BLACKLIST) {
    const pattern = wholeWord(term);
    out = out.replace(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g"), BLACKLIST_REPLACEMENT[term]);
  }
  return out.replace(/[ \t]{2,}/g, " ").replace(/ ([,.;:])/g, "$1").replace(/,\s*,/g, ",");
}

/** Código del 400 de un prompt con errores (`HttpError.code`): lo arregla el propio flujo, nunca se le pregunta al dueño. */
export const PROMPT_ERROR = "prompt";

/**
 * ¿Es una pausa de lote antigua por un error de prompt (algo interno, que el flujo corrige solo)?
 * Por el texto de los mensajes de esta comprobación.
 */
export function isPromptProblem(message: string): boolean {
  return /Falta el punto de montaje real|conserva el montaje de la referencia|Falta decir para qué sirve|no existe: este clip lleva|no existe: esta imagen lleva|se usa como|tiene dos papeles|Frase incompatible con las referencias|cita las imágenes como|Escribe las referencias exactamente|es una palabra vetada|Escribe el prompt en párrafos|No pongas direcciones|El prompt está vacío|Dos fotos distintas como todo el producto|no estaba en las referencias del desglose/.test(message);
}

export interface PromptIssue {
  level: "error" | "aviso";
  message: string;
}

const IMAGE_TARGET_CHARS = 4_900;
const IMAGE_MIN_CHARS = 4_000;
const IMAGE_MAX_CHARS = 5_500;
const VIDEO_MAX_CHARS = 4_000;
/** Una línea de al menos estos caracteres sin minúsculas es un título en mayúsculas. */
const HEADING_MIN_CHARS = 6;
/** Con tantos títulos en mayúsculas, el prompt está escrito en bloques. */
const HEADINGS_FOR_ERROR = 3;

const EMPTY = "El prompt está vacío.";
const HEADINGS = "Escribe el prompt en párrafos corridos, sin bloques con títulos en mayúsculas.";
const BAD_TAG = "Escribe las referencias exactamente como @Video1 y @Image1 (mayúscula inicial, sin espacio).";
const ADDRESS = "No pongas direcciones ni identificadores en el prompt.";
const VIDEO_TOO_LONG = "El prompt del clip es muy largo (más de 4.000 caracteres).";

/**
 * El texto del dueño sin enlaces ni identificadores: a veces pega el enlace del reel al principio de la corrección y
 * el control de abajo rechazaba el prompt entero, en silencio y sin fin (Vídeo 75 del lote 62, 08/12/2026).
 */
export function withoutAddresses(text: string): string {
  return text
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, " ")
    .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** La palabra o expresión entera, sin distinguir mayúsculas, con cualquier espacio entre palabras. */
function wholeWord(term: string): RegExp {
  const body = term.split(/\s+/).map(escape).join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`, "iu");
}

const BLACKLIST_PATTERNS = PROMPT_BLACKLIST.map((term) => ({ term, pattern: wholeWord(term) }));

/** Miles con punto, como se escriben en español (1.200). */
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

function commonIssues(prompt: string): PromptIssue[] {
  const issues: PromptIssue[] = [];
  for (const { term, pattern } of BLACKLIST_PATTERNS) {
    if (pattern.test(prompt)) issues.push({ level: "error", message: `Quita «${term}»: es una palabra vetada.` });
  }
  const headings = prompt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= HEADING_MIN_CHARS && /\p{Lu}/u.test(line) && !/\p{Ll}/u.test(line));
  if (headings.length >= HEADINGS_FOR_ERROR) issues.push({ level: "error", message: HEADINGS });
  return issues;
}

export function checkImagePrompt(prompt: string, manifest: ManifestItem[]): PromptIssue[] {
  const text = prompt.trim();
  if (!text) return [{ level: "error", message: EMPTY }];
  const issues = commonIssues(text);
  if (text.length < IMAGE_MIN_CHARS || text.length > IMAGE_MAX_CHARS) {
    issues.push({
      level: "aviso",
      message: `El prompt de imagen suele ir mejor con unos ${thousands(IMAGE_TARGET_CHARS)} caracteres (ahora tiene ${thousands(text.length)}).`,
    });
  }
  for (const item of manifest) {
    if (!new RegExp(`(?<![\\p{L}\\p{N}_])image\\s+${item.index}(?!\\d)`, "iu").test(text)) {
      issues.push({ level: "aviso", message: `No dices para qué sirve la imagen ${item.index}.` });
    }
  }
  return issues;
}

// ───────────────────────── Imagen inicial contra su manifiesto ─────────────────────────

type ClaimRole = "producto" | "funcionamiento" | "caja" | "persona" | "entorno" | "textura";

const CLAIM_NAMES: Record<ClaimRole, string> = {
  producto: "el producto",
  funcionamiento: "el producto funcionando",
  caja: "la caja",
  persona: "la identidad de una persona",
  entorno: "el entorno principal",
  textura: "solo textura/realismo",
};

/** Qué papeles del manifiesto admite cada papel que el prompt le da a un número. */
const ALLOWED: Record<ClaimRole, FrameSlotRole[]> = {
  producto: ["producto"],
  funcionamiento: ["funcionamiento"],
  caja: ["caja"],
  persona: ["avatar"],
  entorno: ["entorno"],
  textura: ["textura", "entorno"],
};

const N = String.raw`image\s*\[?\s*(\d+)\s*\]?`;
/** «image 2 and image 5», «image 2, image 3 and image 4». */
const MORE = String.raw`((?:\s*(?:,|and)\s*image\s*\[?\s*\d+\s*\]?)*)`;

/** Las formas en que un prompt le da un papel a «image N» (las de los generadores y las de los prompts fallidos). */
const CLAIMS: Array<{ role: ClaimRole; pattern: RegExp }> = [
  { role: "funcionamiento", pattern: new RegExp(`${N}\\s*shows\\s+the\\s+exact\\s+selected\\s+product\\s+working`, "giu") },
  { role: "producto", pattern: new RegExp(`${N}\\s*(?:is|shows)\\s+the\\s+(?:exact\\s+)?selected\\s+product(?!\\s+working)`, "giu") },
  { role: "producto", pattern: new RegExp(`\\b(?:exact|selected)\\s+product\\s+(?:of|in|from)\\s+${N}`, "giu") },
  { role: "caja", pattern: new RegExp(`${N}\\s*is\\s+its\\s+exact\\s+retail\\s+(?:packaging|box)`, "giu") },
  { role: "caja", pattern: new RegExp(`\\bretail\\s+(?:packaging|box)\\s+(?:of|in|from)\\s+${N}`, "giu") },
  { role: "persona", pattern: new RegExp(`\\b(?:man|woman|person|boy|girl|child|driver|lady|guy|avatar)\\s+(?:in|of|from)\\s+${N}`, "giu") },
  { role: "persona", pattern: new RegExp(`\\b(?:identity|face)\\b[^.;]{0,40}?\\bfrom\\s+(?:the\\s+(?:avatar|portrait)\\s+(?:in\\s+)?)?${N}`, "giu") },
  { role: "persona", pattern: new RegExp(`${N}\\s*is\\s+(?:only\\s+)?the\\s+identity`, "giu") },
  { role: "entorno", pattern: new RegExp(`\\b(?:place|background|environment|room|setting|scenery)\\s+(?:is\\s+)?(?:the\\s+place\\s+)?(?:in|of|from)\\s+${N}${MORE}`, "giu") },
  { role: "entorno", pattern: new RegExp(`\\bbackground\\s+is\\s+${N}`, "giu") },
  { role: "entorno", pattern: new RegExp(`${N}\\s*is\\s+the\\s+(?:main\\s+environment|exact\\s+requested\\s+background)`, "giu") },
  { role: "textura", pattern: new RegExp(`${N}\\s*is\\s+(?:a\\s+)?realism\\s+reference`, "giu") },
];

const NEGATION = /(?<![\p{L}])(?:no|not|never|without|nor|don't)(?![\p{L}])/iu;

/** Lo que va de la última frase o cláusula hasta `at`: si niega («never from image 1»), no es un papel. */
function negated(text: string, at: number): boolean {
  const before = text.slice(0, at);
  const start = Math.max(before.lastIndexOf("."), before.lastIndexOf(";"), before.lastIndexOf(":"), before.lastIndexOf("!"), before.lastIndexOf("?"));
  return NEGATION.test(before.slice(start + 1));
}

/** Cada papel que el prompt le da a un número de imagen. */
export function imageRoleClaims(text: string): Array<{ n: number; role: ClaimRole; quote: string }> {
  const claims: Array<{ n: number; role: ClaimRole; quote: string }> = [];
  for (const { role, pattern } of CLAIMS) {
    for (const match of text.matchAll(pattern)) {
      if (negated(text, match.index!)) continue;
      const numbers = [Number(match[1]), ...[...(match[2] ?? "").matchAll(/\d+/g)].map((m) => Number(m[0]))];
      for (const n of numbers) claims.push({ n, role, quote: match[0].trim() });
    }
  }
  return claims;
}

const CITED = /(?<![\p{L}\p{N}_])image\s*\[?\s*(\d+)\s*\]?/giu;

/**
 * Validador de la imagen inicial ANTES de gastar (auditoría del 29/11/2026): comprueba el prompt contra
 * el manifiesto final de lo que se adjunta de verdad, no solo el vocabulario. Errores:
 * - un número que no existe en los adjuntos, o un adjunto sin papel en el prompt;
 * - un número al que el prompt le da un papel que no es el suyo (o un papel sin su adjunto);
 * - un número con dos papeles distintos;
 * - frases incompatibles con el manifiesto («replicate image 1 exactly», «keep the original clothing»
 *   con avatares, «keep the same aisle» con entorno nuevo, «overrides any earlier instruction»).
 * Con `phrases: false` no mira las frases (para el texto que añaden las órdenes del dueño, que mandan).
 */
export function checkFramePrompt(prompt: string, manifest: ManifestItem[], options: { phrases?: boolean } = {}): PromptIssue[] {
  const text = prompt.trim();
  if (!text) return [{ level: "error", message: EMPTY }];
  const slots: FrameSlot[] = frameSlots(manifest);
  const byIndex = new Map(slots.map((slot) => [slot.index, slot]));
  const issues: PromptIssue[] = [];
  const error = (message: string) => {
    if (!issues.some((issue) => issue.message === message)) issues.push({ level: "error", message });
  };
  const cited = new Set<number>();
  for (const match of text.matchAll(CITED)) {
    const n = Number(match[1]);
    cited.add(n);
    if (!byIndex.has(n)) error(`image ${n} no existe: esta imagen lleva ${slots.length} ${slots.length === 1 ? "referencia" : "referencias"}.`);
  }
  for (const slot of slots) if (!cited.has(slot.index)) error(`Falta decir para qué sirve la image ${slot.index} (${SLOT_ROLE_NAMES[slot.role]}).`);
  const hasAvatar = slots.some((slot) => slot.role === "avatar");
  const hasEnvironment = slots.some((slot) => slot.role === "entorno");
  const rolesOf = new Map<number, Set<ClaimRole>>();
  for (const claim of imageRoleClaims(text)) {
    const slot = byIndex.get(claim.n);
    if (!slot) continue; // ya avisado: no existe
    rolesOf.set(claim.n, (rolesOf.get(claim.n) ?? new Set()).add(claim.role));
    // Sin avatares, las personas son las de image 1 («sin sustitución»); sin entorno nuevo, su sitio también.
    if (slot.role === "composicion" && ((claim.role === "persona" && !hasAvatar) || (claim.role === "entorno" && !hasEnvironment))) continue;
    // «the woman of/in/from image 1» (PlusterMaler 14, lote 47, 05/12/2026: «in» paraba la corrección del dueño),
    // «the room of image 1»: describe a la persona o el sitio del fotograma original (lo que
    // se sustituye), no le da otro papel a image 1. Vídeo 50 de HaarZauber (lote 41, 04/12/2026): esto paraba el
    // vídeo con una pregunta absurda al dueño.
    if (slot.role === "composicion" && (claim.role === "persona" || claim.role === "entorno" || claim.role === "textura") && /\b(?:of|in|from)\s+image\s+1\b/i.test(claim.quote)) continue;
    if (ALLOWED[claim.role].includes(slot.role)) continue;
    const missing = !slots.some((s) => ALLOWED[claim.role].includes(s.role));
    error(`image ${claim.n} se usa como ${CLAIM_NAMES[claim.role]} («${claim.quote}»), pero lo que se adjunta como image ${claim.n} es ${SLOT_ROLE_NAMES[slot.role]}.${missing ? ` No se adjunta ${CLAIM_NAMES[claim.role]}.` : ""}`);
  }
  for (const [n, roles] of rolesOf) {
    // image 1 sin avatares ni entorno nuevo aporta a la vez personas y sitio («sin sustitución»).
    if (byIndex.get(n)?.role !== "composicion" && roles.size > 1) error(`image ${n} tiene dos papeles en el prompt: ${[...roles].map((role) => CLAIM_NAMES[role]).join(" y ")}.`);
  }
  if (options.phrases !== false) {
    for (const phrase of incompatiblePhrases(text, slots)) error(`Frase incompatible con las referencias: «${phrase}».`);
  }
  return issues;
}

// ───────────────────────── Clip de Genjutsu y Wan contra su manifiesto ─────────────────────────

/** Qué papeles del manifiesto del clip admite cada papel que el prompt le da a un número. */
const CLIP_ALLOWED: Record<ClaimRole, ClipSlotRole[]> = {
  producto: ["producto"],
  funcionamiento: ["funcionamiento"],
  caja: ["caja"],
  // La apertura aprobada ya lleva las caras de los avatares de la apertura y su sitio.
  persona: ["avatar", "apertura"],
  entorno: ["entorno", "apertura"],
  textura: ["entorno", "apertura"],
};

/** Las formas del clip (frases de Codex y de los desgloses) además de las de la imagen. */
const CLIP_CLAIMS: Array<{ role: ClaimRole; pattern: RegExp }> = [
  { role: "producto", pattern: new RegExp(`${N}${MORE}\\s*(?:is|are)\\s+(?:the\\s+|its\\s+)?(?:exact\\s+)?selected\\s+product(?!\\s+working)`, "giu") },
  { role: "producto", pattern: new RegExp(`\\b(?:exact|selected)\\s+product\\s+(?:shown\\s+)?(?:of|in|from)\\s+${N}${MORE}`, "giu") },
  { role: "producto", pattern: new RegExp(`\\bunboxed\\s+physical\\s+product\\s+with\\s+${N}`, "giu") },
  { role: "caja", pattern: new RegExp(`${N}${MORE}\\s*(?:is|are)\\s+(?:its\\s+|the\\s+)?exact\\s+retail\\s+(?:packaging|box)`, "giu") },
  { role: "caja", pattern: new RegExp(`\\bclosed\\s+retail\\s+packaging\\s+with\\s+(?:the\\s+box\\s+shown\\s+in\\s+)?${N}${MORE}`, "giu") },
  { role: "persona", pattern: new RegExp(`${N}\\s*only\\s+as\\s+the\\s+identity`, "giu") },
  { role: "persona", pattern: new RegExp(`${N}\\s*(?:is|gives)\\s+(?:the\\s+|only\\s+the\\s+)?(?:avatar|identity)`, "giu") },
  { role: "entorno", pattern: new RegExp(`\\brebuild\\s+that\\s+setting\\s+from\\s+${N}${MORE}`, "giu") },
];

/** Cada papel que el prompt del clip le da a un número (con las listas ya en singular). */
function clipRoleClaims(text: string): Array<{ n: number; role: ClaimRole; quote: string }> {
  const claims = imageRoleClaims(text);
  for (const { role, pattern } of CLIP_CLAIMS) {
    for (const match of text.matchAll(pattern)) {
      if (negated(text, match.index!)) continue;
      const numbers = [Number(match[1]), ...[...(match[2] ?? "").matchAll(/\d+/g)].map((m) => Number(m[0]))];
      for (const n of numbers) if (!claims.some((c) => c.n === n && c.role === role)) claims.push({ n, role, quote: match[0].trim() });
    }
  }
  return claims;
}

/** «Replace every visible instance of the unboxed physical product with image [N]»: cada número dice que es TODO el producto. */
const EVERY_INSTANCE = new RegExp(`\\bevery\\s+visible\\s+instance\\s+of\\s+the\\s+unboxed\\s+physical\\s+product\\s+with\\s+${N}`, "giu");

export interface ClipCheckOptions {
  /** `false`: no mira las frases (el texto de las órdenes del dueño, que mandan). */
  phrases?: boolean;
  people?: ReferencePerson[];
  importedOpening?: boolean;
}

/**
 * Validador del clip de Genjutsu y Wan ANTES de gastar (29/11/2026, peticiones reales de los vídeos 111, 116, 131 y
 * 132): el prompt contra el manifiesto final de lo que se adjunta de verdad. Errores:
 * - un número que no existe en los adjuntos, o un adjunto sin papel en el prompt (también en listas «Images [4], [5]»);
 * - un número con un papel que no es el suyo, o con dos papeles;
 * - dos fotos distintas como «todo el producto» («every visible instance … with image [4]» y «… with image [5]»);
 * - frases incompatibles con el manifiesto: «other variants» (solo se adjunta la del vídeo), «overrides any earlier
 *   instruction» y, con un avatar para cada persona, «a different woman», «not the avatar», «her own identity».
 * Además, lo de siempre del clip: palabras vetadas, títulos, `@`, direcciones y largo.
 */
export function checkClipPrompt(prompt: string, manifest: ManifestItem[], options: ClipCheckOptions = {}): PromptIssue[] {
  const raw = prompt.trim();
  if (!raw) return [{ level: "error", message: EMPTY }];
  const text = expandImageLists(raw);
  const slots = clipSlots(manifest);
  const byIndex = new Map(slots.map((slot) => [slot.index, slot]));
  const issues = commonIssues(raw);
  const error = (message: string) => {
    if (!issues.some((issue) => issue.message === message)) issues.push({ level: "error", message });
  };
  const cited = new Set(citedClipImages(text));
  for (const n of cited) if (!byIndex.has(n)) error(`image [${n}] no existe: este clip lleva ${slots.length} ${slots.length === 1 ? "imagen" : "imágenes"}.`);
  for (const slot of slots) if (!cited.has(slot.index)) error(`Falta decir para qué sirve ${slot.tag} (${CLIP_SLOT_ROLE_NAMES[slot.role]}).`);
  const rolesOf = new Map<number, Set<ClaimRole>>();
  for (const claim of clipRoleClaims(text)) {
    const slot = byIndex.get(claim.n);
    if (!slot || slot.role === "referencia") continue;
    rolesOf.set(claim.n, (rolesOf.get(claim.n) ?? new Set()).add(claim.role));
    if (CLIP_ALLOWED[claim.role].includes(slot.role)) continue;
    const missing = !slots.some((s) => CLIP_ALLOWED[claim.role].includes(s.role));
    error(`image [${claim.n}] se usa como ${CLAIM_NAMES[claim.role]} («${claim.quote}»), pero lo que se adjunta como image [${claim.n}] es ${CLIP_SLOT_ROLE_NAMES[slot.role]}.${missing ? ` No se adjunta ${CLAIM_NAMES[claim.role]}.` : ""}`);
  }
  for (const [n, roles] of rolesOf) {
    if (byIndex.get(n)?.role !== "apertura" && roles.size > 1) error(`image [${n}] tiene dos papeles en el prompt: ${[...roles].map((role) => CLAIM_NAMES[role]).join(" y ")}.`);
  }
  const whole = new Set([...text.matchAll(EVERY_INSTANCE)].map((match) => Number(match[1])));
  if (whole.size > 1) error(`Dos fotos distintas como todo el producto: ${[...whole].map((n) => `image [${n}]`).join(", ")}.`);
  if (options.phrases !== false) {
    for (const phrase of clipIncompatiblePhrases(text, slots, options.people, options.importedOpening)) error(`Frase incompatible con las referencias: «${phrase}».`);
  }
  if (GENJUTSU_TAG.test(raw)) error(GENJUTSU_BAD_TAG);
  if (URL.test(raw) || UUID.test(raw)) error(ADDRESS);
  if (raw.length > VIDEO_MAX_CHARS) issues.push({ level: "aviso", message: VIDEO_TOO_LONG });
  return issues;
}

/** Una `@` que empieza etiqueta (no la de una dirección de correo) y lo que la sigue, con espacios. */
const TAG = /(?<![\p{L}\p{N}_])@\s*[\p{L}\p{N}_]*/gu;
/**
 * Genjutsu y Wan: solo cuenta una `@` que cita algo (`@Image1`, `@ image2`). Una `@` suelta, como la de
 * «(sin @)» que el desglose copia de sus propias reglas, no es una cita (vídeo 323 del lote 70: el desglose
 * se rehízo y el lote se paró por eso).
 */
const GENJUTSU_TAG = /(?<![\p{L}\p{N}_])@\s*[\p{L}\p{N}_]+/u;
const CANONICAL = /^@(Video|Image)([1-9]\d*)$/;
const URL = /https?:\/\//i;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

export function checkVideoPrompt(prompt: string, manifest: ManifestItem[]): PromptIssue[] {
  const text = prompt.trim();
  if (!text) return [{ level: "error", message: EMPTY }];
  if (isSourceVideoManifest(manifest)) return checkSourceVideoPrompt(text, manifest);
  const issues = commonIssues(text);

  const known = new Set(manifest.map((item) => item.tag));
  const images = manifest.filter((item) => item.tag.startsWith("@Image")).length;
  const used = new Set<string>();
  let malformed = false;
  const missingReported = new Set<string>();
  for (const [tag] of text.matchAll(TAG)) {
    const match = CANONICAL.exec(tag);
    if (!match) {
      malformed = true;
      continue;
    }
    used.add(tag);
    if (known.has(tag) || missingReported.has(tag)) continue;
    missingReported.add(tag);
    issues.push({
      level: "error",
      message:
        match[1] === "Video"
          ? `${tag} no existe: este clip lleva un solo vídeo.`
          : `${tag} no existe: este clip lleva ${images} ${images === 1 ? "imagen" : "imágenes"}.`,
    });
  }
  if (malformed) issues.push({ level: "error", message: BAD_TAG });
  // Solo se citan las etiquetas con `@` (la imagen aprobada sin numerar no se cita).
  for (const item of manifest) {
    if (item.tag.startsWith("@") && !used.has(item.tag)) issues.push({ level: "error", message: `Falta decir para qué sirve ${item.tag}.` });
  }
  if (URL.test(text) || UUID.test(text)) issues.push({ level: "error", message: ADDRESS });
  if (text.length > VIDEO_MAX_CHARS) issues.push({ level: "aviso", message: VIDEO_TOO_LONG });
  return issues;
}

const GENJUTSU_BAD_TAG = "Con Genjutsu y Wan, cita las imágenes como image [1], image [2]… (sin @).";
/** «image [3]», «image 3», «Image [3]». */
const IMAGE_CITE = /(?<![\p{L}\p{N}_])image\s*\[?\s*(\d+)\s*\]?/giu;

/**
 * Genjutsu y Wan 3.0 Prime (manifiesto con el vídeo fuente): las imágenes se citan como en Codex,
 * `image [N]`, con el número que les da la aplicación. Cada imagen tiene que tener su papel en el
 * prompt, salvo la del entorno nuevo, cuyo papel añade la aplicación (`clipPromptFor`).
 */
function checkSourceVideoPrompt(text: string, manifest: ManifestItem[]): PromptIssue[] {
  const issues = commonIssues(text);
  const images = manifest.filter((item) => item.tag.startsWith("image ["));
  const cited = new Set<number>();
  const missingReported = new Set<number>();
  for (const match of text.matchAll(IMAGE_CITE)) {
    const n = Number(match[1]);
    cited.add(n);
    if (images.some((item) => item.index === n) || missingReported.has(n)) continue;
    missingReported.add(n);
    issues.push({ level: "error", message: `image [${n}] no existe: este clip lleva ${images.length} ${images.length === 1 ? "imagen" : "imágenes"}.` });
  }
  if (GENJUTSU_TAG.test(text)) issues.push({ level: "error", message: GENJUTSU_BAD_TAG });
  for (const item of images) {
    if (item.role === "pinterest" || item.role === "entorno") continue;
    if (!cited.has(item.index)) issues.push({ level: "error", message: `Falta decir para qué sirve ${item.tag}.` });
  }
  if (URL.test(text) || UUID.test(text)) issues.push({ level: "error", message: ADDRESS });
  if (text.length > VIDEO_MAX_CHARS) issues.push({ level: "aviso", message: VIDEO_TOO_LONG });
  return issues;
}

export interface AdaptationCheckOptions {
  phase?: "frame" | "clip";
  people?: ReferencePerson[];
  /** Concrete photo ids resolved for the target article, packaging and mechanism. */
  productPhotoIds?: number[];
  forbiddenSourceTerms?: string[];
  forbiddenSourceIds?: number[];
}

/** Blocking checks against the FINAL attachments; pure so previews and tests use exactly the same rules. */
export function checkAdaptationPrompt(prompt: string, manifest: ManifestItem[], options: AdaptationCheckOptions = {}): PromptIssue[] {
  const issues: PromptIssue[] = [];
  const error = (message: string) => {
    if (!issues.some((issue) => issue.message === message)) issues.push({ level: "error", message });
  };
  const text = expandImageLists(prompt.replace(/@Image(\d+)/g, "image [$1]"));
  const images = manifest.filter((item) => item.role !== "video_referencia");
  const byIndex = new Map(images.map((item) => [item.index, item]));
  for (const match of text.matchAll(IMAGE_CITE)) {
    if (!byIndex.has(Number(match[1]))) error(`Adaptación: image [${match[1]}] no existe en el manifiesto final.`);
  }
  if (/<<<|>>>|\{\{|\}\}|[\[{](?:IDIOMA|ELEMENTO|PRODUCTO|VARIANTE|AVATAR|EMBALAJE|FONDO|LANGUAGE|PRODUCT|PACKAGING)[\]}]|\[\[(?:[^\]]*)\]\]|\b(?:IMAGE|AVATAR|PRODUCT|PACKAGING|BACKGROUND)_(?:ID|INDEX|REF)\b|image\s*\[?\s*\?/i.test(text)) error("Adaptación: quedan marcadores sin resolver.");
  for (const term of options.forbiddenSourceTerms ?? []) {
    if (term.trim() && wholeWord(term.trim()).test(text)) error(`Adaptación: queda el nombre o identificador del origen «${term}».`);
  }
  if (UUID.test(text)) error("Adaptación: queda un identificador de archivo o producto sin resolver.");
  for (const id of options.forbiddenSourceIds ?? []) {
    if (new RegExp(`\\b(?:product|account|producto|cuenta)(?:[_\\s-]*id)?\\s*[:#=]?\\s*${id}\\b`, "i").test(text)) error(`Adaptación: queda el identificador comercial del origen ${id}.`);
  }
  const allowedRoles: Record<ClaimRole, ManifestItem["role"][]> = {
    producto: ["articulo"], funcionamiento: ["funcionamiento"], caja: ["embalaje"],
    persona: options.phase === "clip" ? ["avatar", "imagen_aprobada"] : ["avatar"],
    entorno: options.phase === "clip" ? ["entorno", "pinterest", "imagen_aprobada"] : ["entorno", "pinterest"],
    textura: ["entorno", "pinterest"],
  };
  for (const claim of clipRoleClaims(text)) {
    const attachment = byIndex.get(claim.n);
    if (attachment && !allowedRoles[claim.role].includes(attachment.role)) error(`Adaptación: image [${claim.n}] se usa como ${CLAIM_NAMES[claim.role]}, pero su papel adjunto es ${attachment.role}.`);
  }
  for (const item of images) {
    if (["articulo", "embalaje", "funcionamiento"].includes(item.role) && options.productPhotoIds &&
      (item.source.kind !== "photo" || !options.productPhotoIds.includes(item.source.photoId))) error(`Adaptación: ${item.tag} no es una foto del artículo/embalaje de destino resuelto.`);
  }
  const people = (options.people ?? []).filter((person) => options.phase === "clip" || person.opening);
  const avatars = images.filter((item) => item.role === "avatar" && (item.source.kind === "avatar" || item.source.kind === "photo"));
  for (const person of people) {
    if (manifest.some(item => item.backgroundExtras?.some(extra => extra.id === person.id))) continue;
    // Opening identities of a clip are carried by its newly approved TARGET frame.
    if (options.phase === "clip" && person.opening && images.some((item) => item.role === "imagen_aprobada")) continue;
    if (!avatars.some((item) => item.person?.id === person.id) && !(people.length === 1 && avatars.length === 1 && !avatars[0].person)) error(`Adaptación: la persona «${person.id}» no tiene referencia de identidad de destino.`);
  }
  const contradictions = options.phase === "clip"
    ? clipIncompatiblePhrases(text, clipSlots(manifest), options.people)
    : incompatiblePhrases(text, frameSlots(manifest));
  for (const phrase of contradictions) error(`Adaptación: conservar y sustituir resulta incompatible («${phrase}»).`);
  for (const subject of ["person", "people", "face", "identity", "background", "environment", "room"]) {
    const keep = new RegExp(`\\b(?:keep|preserve|retain)\\b[^.;]{0,35}\\b(?:original|source|same)\\s+${subject}\\b`, "i");
    const replace = new RegExp(`\\b(?:replace|change|substitute|rebuild)\\b[^.;]{0,35}\\b${subject}\\b`, "i");
    if (keep.test(text) && replace.test(text)) error(`Adaptación: se pide conservar y sustituir ${subject} a la vez.`);
  }
  return issues;
}
