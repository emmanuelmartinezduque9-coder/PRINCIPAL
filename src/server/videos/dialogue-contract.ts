/** Contrato guardado en el plan: el silencio de un personaje no silencia a los demás. */
export interface RequiredDialogue { speaker: string; language: string; text: string; startS: number; endS: number; gender?: "hombre" | "mujer" }

/** Risas y sonidos sin palabras: se oyen, no se leen (vídeos 298 y 314: «Lachen laut» leído en voz alta). */
const NON_VERBAL = /^(?:(?:ha|he|hi|ho|ja|je|ji|jo|hah|heh|hih)+h?|lol|mmh*|hm+|äh+m*|ähm|oh+|ah+|uh+|wow|aww*)$/i;

/**
 * Solo las palabras que se dicen: fuera las acotaciones entre paréntesis, corchetes o asteriscos («(lachen laut)»,
 * «[risas]», «*ríe*»). Si no queda ninguna palabra dicha (solo «Hahaha» o nada), devuelve "" (línea no verbal).
 */
export function spokenText(text: string | null | undefined): string {
  const clean = (text ?? "")
    .replace(/\([^)]*\)|\[[^\]]*\]|\*[^*]*\*|\{[^}]*\}/g, " ")
    .replace(/[()[\]*{}]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.;:–—-]+/, "")
    .trim();
  const words = clean.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length && words.some((word) => !NON_VERBAL.test(word)) ? clean : "";
}

const LANGUAGE_NAMES: Record<string, string> = {
  aleman: "de", german: "de", deutsch: "de", espanol: "es", castellano: "es", spanish: "es", ingles: "en", english: "en",
  frances: "fr", french: "fr", francais: "fr", italiano: "it", italian: "it", portugues: "pt", portuguese: "pt",
  neerlandes: "nl", holandes: "nl", dutch: "nl", nederlands: "nl", polaco: "pl", polish: "pl", polski: "pl",
};

/** ISO 639-1 en minúsculas («de-DE», «DE», «alemán», «German» → «de»). */
export function languageCode(language: string | null | undefined): string {
  const plain = (language ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return LANGUAGE_NAMES[plain] ?? plain.split(/[-_ ]/)[0] ?? "";
}

/** ¿Es una línea en otro idioma que el del anuncio? Solo si ambos se reconocen (un código de 2 letras). */
export function otherLanguage(language: string | null | undefined, target: string | null | undefined): boolean {
  const a = languageCode(language), b = languageCode(target);
  return /^[a-z]{2}$/.test(a) && /^[a-z]{2}$/.test(b) && a !== b;
}

/**
 * Las frases que el montaje exige. Con `productLanguage`, una línea en otro idioma no se exige ni se sintetiza (vídeo 123:
 * «1, 2, 3, vamos a ver cómo sale» en español sobre un producto alemán): el plan ya la traduce al guardarse.
 */
export function requiredDialogue(plan: unknown, productLanguage?: string): RequiredDialogue[] {
  if (!plan || typeof plan !== "object") return [];
  const segments = (plan as { segments?: unknown }).segments;
  // Lo que se dice en la referencia (vídeos 444 y 446 de EisGrinch): se exige como el diálogo de la tarjeta.
  const heard = (plan as { referenceDialogue?: unknown }).referenceDialogue;
  const fromReference: RequiredDialogue[] = Array.isArray(heard)
    // «Traducción» apagada: la voz sale en el idioma de la referencia y el montaje no la exige en el del producto.
    ? heard.filter((line: Partial<RequiredDialogue>) => !productLanguage || !otherLanguage(line.language, productLanguage)).map((line: Partial<RequiredDialogue>) => ({ speaker: line.speaker ?? "principal", text: spokenText(line.text), language: productLanguage ? languageCode(productLanguage) : line.language ?? "", startS: Number(line.startS) || 0, endS: Number(line.endS) || 0 })).filter((line) => line.text)
    : [];
  if (!Array.isArray(segments)) return fromReference;
  return [...fromReference, ...segments.flatMap((segment) => {
    if (!segment || typeof segment !== "object") return [];
    const audio = segment.audio;
    if (!audio || !Array.isArray(audio.dialogue)) return [];
    return audio.dialogue.filter((line: { silent?: boolean }) => line.silent !== true).map((line: { speaker?: string; language?: string; text?: string }) => ({
      speaker: line.speaker ?? "", text: spokenText(line.text),
      language: productLanguage && !otherLanguage(line.language, productLanguage) ? languageCode(productLanguage) : line.language ?? "",
      startS: Number(segment.startS) || 0, endS: Number(segment.endS) || 0,
    })).filter((line: RequiredDialogue) => line.text && !otherLanguage(line.language, productLanguage));
  })];
}

/**
 * «Desde cero»: la frase exigida es la MISMA que se pidió al clip de cada toma (la del desglose, ya en el idioma del
 * anuncio), a su tiempo en el montaje. El plan de la tarjeta redactaba otra (vídeo 301: el clip pedía «Schatz –» y el
 * montaje pegaba «Leute, das müsst ihr unbedingt sehen!» con ElevenLabs).
 */
export function dialogueFromShots(shots: Array<{ durationMs: number; speech?: { text: string; gender: "hombre" | "mujer" } }>, language: string): RequiredDialogue[] {
  let offsetMs = 0;
  const lines: RequiredDialogue[] = [];
  for (const shot of shots) {
    const startS = offsetMs / 1000;
    offsetMs += Math.max(0, shot.durationMs);
    const text = spokenText(shot.speech?.text);
    if (text) lines.push({ speaker: shot.speech!.gender, gender: shot.speech!.gender, language: languageCode(language) || language, text, startS, endS: offsetMs / 1000 });
  }
  return lines;
}

export function requireDialogueVerification(result: unknown): void {
  const check = result as { ok?: boolean; bien?: boolean; problemas?: string[] } | null;
  if (!check || check.ok !== true || check.bien !== true) throw new Error(`El montaje exige diálogo audible en el idioma pedido; no ha superado la comprobación de voz. ${(check?.problemas ?? []).join("; ")}`);
}
