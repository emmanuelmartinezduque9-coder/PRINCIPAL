import { countryTraits, fold, type AvatarGroup } from "@/lib/avatar-groups";

/** Automatic selection: demographic validity first, then recent product/global usage.
 * Number only breaks ties between equally unused, equally suitable portraits.
 * The server reserves choices across concurrent videos and expands the library with real photos.
 */

export type Gender = "mujer" | "hombre";

/** La persona principal de la referencia, según Claude. */
export interface PersonaRef {
  present: boolean;
  gender: "mujer" | "hombre" | "otro" | "desconocido";
  approxAge: number | null;
  notes: string;
  style?: string;
}

/** El público o ángulo que pide el encargo, según Claude (`null` si no pide ninguno). */
export interface AngleAudience {
  gender: "mujer" | "hombre" | null;
  approxAge: number | null;
  label: string;
}

export interface AvatarTarget {
  hardRequirements?: string[];
  style?: string;
  group: AvatarGroup;
  age: number | null;
  /** De dónde sale: las indicaciones (palabra clave), el ángulo que vio Claude o la referencia. */
  source: "indicaciones" | "angulo" | "referencia";
  /** La palabra o el público que lo decidió («abuela»), si lo hay. */
  label: string | null;
  /** Papel y sitio de la persona en la referencia (recepcionista en una oficina…): la ropa de su foto tiene que encajar. */
  role?: string;
}

export interface ChoosableAvatar {
  id: number;
  name: string;
  group: AvatarGroup;
  number: number | null;
  ageYears: number | null;
  tags: string[];
  description?: string | null;
}

/**
 * Ropa o equipo de una actividad concreta en la foto de un avatar. Orden del dueño (07/12/2026, MuffelGrün vídeo 7 del
 * lote 53): «tiene que tener sentido los avatares»; dos recepcionistas de oficina salieron con casco y maillot porque
 * sus fotos se buscaron para un producto de bicis y la biblioteca las reutilizó.
 */
const GEAR: Array<{ name: string; pattern: RegExp }> = [
  { name: "ciclismo", pattern: /\b(casco|cascos|helmets?|maillots?|ciclis\w*|cycling|cyclists?|bicicletas?|bikes?|biker|mtb)\b/ },
  { name: "deporte", pattern: /\b(ropa tecnica|ropa deportiva|chandal|sportswear|gym|gimnasio|running|runner|equipacion|dorsal|esqui|ski|snowboard|neopreno|wetsuit)\b/ },
  { name: "uniforme", pattern: /\b(uniformes?|uniforms?|policias?|police|bomberos?|firefighters?|bata medica|scrubs|militar|soldiers?|chaleco reflectante|hi-?vis)\b/ },
  { name: "disfraz", pattern: /\b(disfraz|disfraces|costumes?|cosplay)\b/ },
  { name: "playa", pattern: /\b(bikini|banador|swimsuit|swimwear)\b/ },
];

/** Las actividades cuya ropa o equipo nombra un texto (sin tildes ni mayúsculas). */
export function gearOf(text: string): string[] {
  const folded = fold(text);
  return GEAR.filter((g) => g.pattern.test(folded)).map((g) => g.name);
}

/** Equipo de la foto del avatar que no pide el papel de la persona (casco de bici para una oficinista). Vacío si encaja. */
export function clashingGear(avatar: Pick<ChoosableAvatar, "description">, role: string): string[] {
  const wanted = gearOf(role);
  return gearOf(avatar.description ?? "").filter((g) => !wanted.includes(g));
}

export const AGE_TOLERANCE = 12;
const ADULT_MIN = 18;
const ADULT_MAX = 55;
const CHILD_MAX = 12;

/** Palabras que nombran un público o un ángulo (sin tildes ni mayúsculas), en orden de prioridad. */
const AUDIENCES: Array<{ pattern: RegExp; gender: Gender; age: number; label: string }> = [
  { pattern: /\b(abuelas?|abuelitas?|omas?|grossmutter|grossmutti)\b/, gender: "mujer", age: 70, label: "abuela" },
  { pattern: /\b(abuelos?|abuelitos?|opas?|grossvater|grosspapa)\b/, gender: "hombre", age: 70, label: "abuelo" },
  { pattern: /\b(mujer(es)? mayor(es)?|senoras? mayor(es)?|jubiladas?)\b/, gender: "mujer", age: 65, label: "mujer mayor" },
  { pattern: /\b(hombres? mayor(es)?|senor(es)? mayor(es)?|jubilados?)\b/, gender: "hombre", age: 65, label: "hombre mayor" },
  { pattern: /\b(ninas?|nenas?|madchen)\b/, gender: "mujer", age: 8, label: "niña" },
  { pattern: /\b(ninos?|nenes?)\b/, gender: "hombre", age: 8, label: "niño" },
  { pattern: /\b(mamas?|mamis?|madres?|mutter)\b/, gender: "mujer", age: 35, label: "mamá" },
  { pattern: /\b(papas?|papis?|padre|vater)\b/, gender: "hombre", age: 38, label: "papá" },
];

/** El primer público que nombra alguno de los textos (en orden: el vídeo antes que el lote), o `null`. */
export function audienceFromText(texts: Array<string | null | undefined>): { gender: Gender; age: number; label: string } | null {
  for (const text of texts) {
    if (!text) continue;
    const folded = fold(text);
    for (const audience of AUDIENCES) {
      if (audience.pattern.test(folded)) return { gender: audience.gender, age: audience.age, label: audience.label };
    }
  }
  return null;
}

function groupOf(gender: Gender, age: number | null): AvatarGroup {
  if (age !== null && age <= CHILD_MAX) return gender === "mujer" ? "nina" : "nino";
  return gender;
}

const cleanAge = (age: number | null | undefined) => (typeof age === "number" && Number.isFinite(age) && age >= 0 && age <= 120 ? Math.round(age) : null);

/** A quién se busca, o `null` si no se sabe (ni indicaciones, ni ángulo, ni persona en la referencia). */
export function avatarTarget(input: {
  texts: Array<string | null | undefined>;
  audienceStyle?: string;
  personaRef: PersonaRef | null | undefined;
  angleAudience: AngleAudience | null | undefined;
}): AvatarTarget | null {
  const style = [input.texts.find((text) => text?.trim()), input.audienceStyle, input.personaRef?.style].filter(Boolean).join("; ");
  const styled = input.audienceStyle || input.personaRef?.style ? { style } : {};
  const keyword = audienceFromText(input.texts);
  if (keyword) return { ...styled, group: groupOf(keyword.gender, keyword.age), age: keyword.age, source: "indicaciones", label: keyword.label };

  const ref = input.personaRef?.present ? input.personaRef : null;
  const refGender = ref && (ref.gender === "mujer" || ref.gender === "hombre") ? ref.gender : null;
  const angle = input.angleAudience;
  const angleAge = cleanAge(angle?.approxAge);
  if (angle && (angle.gender !== null || angleAge !== null)) {
    const gender = angle.gender ?? refGender;
    if (gender === null) return null;
    const age = angleAge ?? cleanAge(ref?.approxAge);
    return { ...styled, group: groupOf(gender, age), age, source: "angulo", label: angle.label.trim() || null };
  }
  if (!refGender) return null;
  const age = cleanAge(ref!.approxAge);
  return { ...styled, group: groupOf(refGender, age), age, source: "referencia", label: null };
}

/** Shared style vocabulary for tagged portraits and multilingual Pinterest queries. */
export function styleTerms(text: string): string[] {
  const value = fold(text);
  const words: string[] = value.match(/[a-z0-9]{4,}/g) ?? [];
  return [...new Set([...words, ...styleCategories(text)])];
}

/** Solo categorías de estilo cerradas: las palabras sueltas de una nota no deben fijar siempre el mismo avatar. */
export function styleCategories(text: string): string[] {
  const value = fold(text);
  return /ciclis|cycl|radfahr|rennrad|maillot|trikot|deport|atlet|athlet|sport|fitness|gimnas|gym|running|runner/.test(value) ? ["deportista"] : [];
}

const byNumber = (a: ChoosableAvatar, b: ChoosableAvatar) => (a.number ?? Infinity) - (b.number ?? Infinity) || a.id - b.id;

/**
 * El avatar más parecido de `avatars` (ya sin los retirados) para `target` y los países del
 * producto, o `null` si ninguno encaja.
 */
export interface AvatarUsage {
  avatarId: number;
  productId: number;
  batchId: number | null;
  usedAt: number;
}

export function pickAvatar(target: AvatarTarget | null, avatars: ChoosableAvatar[], countries: readonly string[], options: {
  usage?: AvatarUsage[]; productId?: number; batchId?: number | null; exclude?: number[];
} = {}): ChoosableAvatar | null {
  if (!target) return null;
  const traits = countryTraits(countries);
  let valid = avatars.filter((a) => a.group === target.group && !options.exclude?.includes(a.id) &&
    (target.role === undefined || !clashingGear(a, target.role).length) &&
    (target.age === null || (a.ageYears === null ? target.age >= ADULT_MIN && target.age <= ADULT_MAX : Math.abs(a.ageYears - target.age) <= AGE_TOLERANCE)));
  // Orden del dueño (04/12/2026, KlangVonDir vídeo 223: el nieto salió con «hombre 2», un retrato antiguo sin país):
  // con un país que tiene rasgos (Alemania…), solo valen avatares marcados con ese país, nunca uno sin etiquetar.
  valid = valid.filter((a) => !traits.length || a.tags.some((t) => traits.includes(t)));
  valid = valid.filter((a) => meetsAvatarRequirements(a, target.hardRequirements ?? []));
  const wanted = styleCategories(target.style ?? "");
  const fit = (a: ChoosableAvatar) => styleCategories([...a.tags, a.description ?? ""].join(" ")).filter((term) => wanted.includes(term)).length;
  const bestFit = Math.max(0, ...valid.map(fit));
  if (bestFit > 0) valid = valid.filter((a) => fit(a) === bestFit);
  const usage = options.usage ?? [];
  const local = usage.filter((u) => u.productId === options.productId).sort((a, b) => b.usedAt - a.usedAt);
  const last = local[0]?.avatarId;
  const alternatives = valid.filter((a) => a.id !== last && !(options.batchId != null && usage.some((u) => u.batchId === options.batchId && u.avatarId === a.id)));
  if (alternatives.length) valid = alternatives;
  const count = (id: number, rows: AvatarUsage[]) => rows.filter((u) => u.avatarId === id).length;
  const tagged = (a: ChoosableAvatar) => a.tags.some((t) => traits.includes(t)) ? 0 : 1;
  const gap = (a: ChoosableAvatar) => target.age === null ? 0 : a.ageYears === null ? AGE_TOLERANCE : Math.abs(a.ageYears - target.age);
  return valid.sort((a, b) => count(a.id, local) - count(b.id, local) || count(a.id, usage) - count(b.id, usage) ||
    tagged(a) - tagged(b) || gap(a) - gap(b) || byNumber(a, b))[0] ?? null;
}

/**
 * Opciones para la pregunta cuando no encaja ninguno: hasta `limit` avatares, primero los del grupo
 * buscado y después por cercanía de edad (los de edad sin poner, al final).
 */
export function closestAvatarNames(target: AvatarTarget | null, avatars: ChoosableAvatar[], limit = 6): string[] {
  const sameGroup = (avatar: ChoosableAvatar) => (target && avatar.group === target.group ? 0 : 1);
  const age = target?.age ?? null;
  const gap = (avatar: ChoosableAvatar) => (age === null ? 0 : avatar.ageYears === null ? 1000 : Math.abs(avatar.ageYears - age));
  return [...avatars]
    .sort((a, b) => sameGroup(a) - sameGroup(b) || gap(a) - gap(b) || byNumber(a, b))
    .slice(0, limit)
    .map((avatar) => avatar.name);
}

/** Exact, versioned evidence tags: absence is never treated as compliance. */
export function requirementTag(requirement: string, matches = true): string {
  let hash = 2166136261;
  for (const ch of fold(requirement).trim()) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return `visible_v1_${(hash >>> 0).toString(16)}_${matches ? "yes" : "no"}`;
}
export function meetsAvatarRequirements(avatar: Pick<ChoosableAvatar, "tags">, requirements: string[]): boolean {
  return requirements.every((requirement) => avatar.tags.includes(requirementTag(requirement)));
}
