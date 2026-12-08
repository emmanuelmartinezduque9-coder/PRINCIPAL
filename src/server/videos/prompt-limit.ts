/**
 * Límite de longitud del prompt de un clip (Wan 3.0 Prime admite 20 000 caracteres; con más, Higgsfield
 * rechaza con 422 «string_too_long»). Caso real, 08/12/2026: MuffelGrün vídeo 18 (lote 65), 30 713
 * caracteres por el plan de la tarjeta repetido dos veces y las mismas frases del reparto en cada
 * persona; el lote lo repitió 552 veces en 9 horas.
 *
 * Solo quita lo que no aporta nada nuevo, en este orden, y para en cuanto cabe:
 * 1) líneas idénticas a otra anterior; 2) frases largas idénticas a otra anterior;
 * 3) las líneas «Comprobar: …» del plan (son para la revisión, no para el modelo);
 * 4) las preferencias aprendidas de lotes anteriores (genéricas: la tarjeta y el desglose mandan).
 * Como último recurso corta por el final en un límite de frase (lo primero, la corrección del dueño y
 * el cambio de fondos y personas, se conserva).
 */
export const WAN_PROMPT_LIMIT = 20_000;

const MIN_LINE = 40;
const MIN_SENTENCE = 80;

const tidy = (text: string) => text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

function withoutRepeatedLines(text: string): string {
  const seen = new Set<string>();
  return text.split("\n").filter((line) => {
    const key = line.trim();
    if (key.length < MIN_LINE) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join("\n");
}

function withoutRepeatedSentences(text: string): string {
  const seen = new Set<string>();
  return text.split("\n").map((line) => line.split(/(?<=[.!?])\s+/).filter((sentence) => {
    const key = sentence.trim();
    if (key.length < MIN_SENTENCE) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join(" ")).join("\n");
}

const withoutChecks = (text: string) => text.split("\n").filter((line) => !/^Comprobar:/.test(line.trim())).join("\n").replace(/ Comprobar: [^\n]*?(?=(?: \d+\. | Segment s\d)|$)/gm, "");

function withoutPreferences(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let skipping = false;
  for (const line of lines) {
    if (/^(Owner preferences learned from previous batches|Preferencias aprendidas del dueño)/.test(line.trim())) { skipping = true; continue; }
    if (skipping && line.trim().startsWith("- ")) continue;
    skipping = false;
    out.push(line);
  }
  return out.join("\n");
}

function cut(text: string, max: number): string {
  const head = text.slice(0, max);
  const end = Math.max(head.lastIndexOf(". "), head.lastIndexOf(".\n"), head.lastIndexOf("\n\n"));
  return (end > max * 0.8 ? head.slice(0, end + 1) : head).trim();
}

export function fitPrompt(prompt: string, max = WAN_PROMPT_LIMIT): string {
  if (prompt.length <= max) return prompt;
  let text = prompt;
  for (const step of [withoutRepeatedLines, withoutRepeatedSentences, withoutChecks, withoutPreferences]) {
    text = tidy(step(text));
    if (text.length <= max) return text;
  }
  console.warn(`[clip] Prompt de ${prompt.length} caracteres: sin repeticiones sigue en ${text.length}; se corta a ${max}.`);
  return cut(text, max);
}
